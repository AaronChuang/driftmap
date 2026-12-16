//! A table's definitions, as `CREATE TABLE` and `ALTER TABLE … ADD` write them: a column with its type, nullability,
//! primary key and inline reference, or a table constraint naming a primary key or a foreign key.

use super::cursor::{Cursor, Name, written};
use super::schema::{Column, Foreign, Table};
use super::sql::Token;

/// What ends a column's type: the first word of a constraint or option after it.
const AFTER_TYPE: &[&str] = &[
    "constraint",
    "not",
    "null",
    "default",
    "primary",
    "references",
    "unique",
    "check",
    "generated",
    "collate",
    "auto_increment",
    "autoincrement",
    "identity",
    "comment",
    "on",
];

/// A column or a table constraint of `CREATE TABLE`, into `table`.
pub(crate) fn define(table: &mut Table, definition: &[Token]) {
    let first = definition.first();
    if ["constraint", "primary", "foreign", "unique", "check", "exclude", "like"]
        .iter()
        .any(|word| first.is_some_and(|token| token.is(word)))
    {
        constrain(table, definition);
    } else if let Some((column, reference)) = column(&table.name, definition) {
        table.columns.retain(|existing| existing.name != column.name);
        table.columns.push(column);
        table.foreign.extend(reference);
    }
}

/// A column's definition: its name, type and constraints, with the foreign key a `REFERENCES` makes.
fn column(table: &Name, definition: &[Token]) -> Option<(Column, Option<Foreign>)> {
    let mut cursor = Cursor::new(definition);
    let name = cursor.ident()?;
    let rest = cursor.rest();
    let ends = rest
        .iter()
        .position(|token| AFTER_TYPE.iter().any(|word| token.is(word)))
        .unwrap_or(rest.len());
    let mut column = Column {
        name: name.clone(),
        type_text: written(&rest[..ends]),
        nullable: true,
        primary: false,
    };
    let mut reference = None;
    let mut options = Cursor::new(&rest[ends..]);
    while !options.done() {
        if options.eat(&["not", "null"]) {
            column.nullable = false;
        } else if options.eat(&["primary", "key"]) {
            column.primary = true;
            column.nullable = false;
        } else if options.eat(&["references"]) {
            if let Some(target) = options.name() {
                reference = Some(Foreign {
                    name: format!("{}_{name}_fkey", table.name),
                    columns: vec![name.clone()],
                    table: target,
                    principal: options.names(),
                });
            }
        } else if options.group().is_none() {
            skip(&mut options);
        }
    }
    Some((column, reference))
}

/// Reads past one token whatever it is.
fn skip(cursor: &mut Cursor<'_>) {
    let rest = cursor.rest();
    if !rest.is_empty() {
        *cursor = Cursor::new(&rest[1..]);
    }
}

/// A table constraint (`[CONSTRAINT name] PRIMARY KEY (…)`, `FOREIGN KEY (…) REFERENCES t (…)`), into `table`.
pub(crate) fn constrain(table: &mut Table, definition: &[Token]) {
    let mut cursor = Cursor::new(definition);
    let named = if cursor.eat(&["constraint"]) { cursor.ident() } else { None };
    if cursor.eat(&["primary", "key"]) {
        for key in cursor.names() {
            if let Some(column) = table.columns.iter_mut().find(|column| column.name == key) {
                column.primary = true;
                column.nullable = false;
            }
        }
    } else if cursor.eat(&["foreign", "key"]) {
        let columns = cursor.names();
        if cursor.eat(&["references"])
            && let Some(target) = cursor.name()
        {
            let name = named.unwrap_or_else(|| format!("{}_{}_fkey", table.name.name, columns.join("_")));
            table.foreign.retain(|existing| existing.name != name);
            table.foreign.push(Foreign {
                name,
                columns,
                table: target,
                principal: cursor.names(),
            });
        }
    }
}
