//! The changes `ALTER TABLE` makes to a table: columns added, dropped, renamed or retyped, nullability, and
//! constraints added or dropped.

use super::cursor::{Cursor, written};
use super::definitions::{constrain, define};
use super::schema::Table;
use super::sql::Token;

/// One `ALTER TABLE` action, on `table`.
pub(crate) fn change(table: &mut Table, action: &[Token]) {
    let mut cursor = Cursor::new(action);
    if cursor.eat(&["add"]) {
        if ["constraint", "primary", "foreign", "unique", "check", "exclude"]
            .iter()
            .any(|word| cursor.sees(word))
        {
            constrain(table, cursor.rest());
            return;
        }
        cursor.eat(&["column"]);
        cursor.eat(&["if", "not", "exists"]);
        define(table, cursor.rest());
    } else if cursor.eat(&["drop", "constraint"]) {
        cursor.eat(&["if", "exists"]);
        if let Some(name) = cursor.ident() {
            table.foreign.retain(|foreign| foreign.name != name);
        }
    } else if cursor.eat(&["drop"]) {
        cursor.eat(&["column"]);
        cursor.eat(&["if", "exists"]);
        if let Some(name) = cursor.ident() {
            table.columns.retain(|column| column.name != name);
            table.foreign.retain(|foreign| !foreign.columns.contains(&name));
        }
    } else if cursor.eat(&["rename"]) {
        cursor.eat(&["column"]);
        if let Some(from) = cursor.ident()
            && cursor.eat(&["to"])
            && let Some(to) = cursor.ident()
            && let Some(column) = table.columns.iter_mut().find(|column| column.name == from)
        {
            column.name = to;
        }
    } else if cursor.eat(&["alter"]) {
        cursor.eat(&["column"]);
        let Some(name) = cursor.ident() else { return };
        let Some(column) = table.columns.iter_mut().find(|column| column.name == name) else {
            return;
        };
        if cursor.eat(&["set", "not", "null"]) {
            column.nullable = false;
        } else if cursor.eat(&["drop", "not", "null"]) {
            column.nullable = true;
        } else if cursor.eat(&["type"]) || cursor.eat(&["set", "data", "type"]) {
            let rest = cursor.rest();
            let ends = rest
                .iter()
                .position(|token| token.is("using") || token.is("collate"))
                .unwrap_or(rest.len());
            column.type_text = written(&rest[..ends]);
        }
    }
}
