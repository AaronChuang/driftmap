//! The tables a run of migrations leaves: `CREATE TABLE`, `ALTER TABLE` and `DROP TABLE` applied in order. Other
//! statements (indexes, views, functions, data) are passed over, as are partitions of a table, which are its rows'
//! storage rather than tables of their own.

use super::changes::change;
use super::cursor::{Cursor, Name, parts};
use super::definitions::define;
use super::sql::Token;

/// The words that may stand between `CREATE` and `TABLE`.
const MODIFIERS: &[&str] = &["or", "replace", "global", "local", "temp", "temporary", "unlogged"];

#[derive(Clone, Debug)]
pub(crate) struct Column {
    pub(crate) name: String,
    pub(crate) type_text: String,
    pub(crate) nullable: bool,
    pub(crate) primary: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct Foreign {
    pub(crate) name: String,
    pub(crate) columns: Vec<String>,
    pub(crate) table: Name,
    /// The referenced columns; none when the reference names none and the principal's key is meant.
    pub(crate) principal: Vec<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct Table {
    pub(crate) name: Name,
    pub(crate) columns: Vec<Column>,
    pub(crate) foreign: Vec<Foreign>,
}

#[derive(Default)]
pub(crate) struct Schema {
    pub(crate) tables: Vec<Table>,
}

impl Schema {
    /// Applies one statement.
    pub(crate) fn apply(&mut self, statement: &[Token]) {
        let mut cursor = Cursor::new(statement);
        if cursor.eat(&["create"]) {
            while MODIFIERS.iter().any(|word| cursor.eat(&[*word])) {}
            if cursor.eat(&["table"]) {
                self.create(&mut cursor);
            }
        } else if cursor.eat(&["alter", "table"]) {
            self.alter(&mut cursor);
        } else if cursor.eat(&["drop", "table"]) {
            cursor.eat(&["if", "exists"]);
            while let Some(name) = cursor.name() {
                self.tables.retain(|table| !same(&table.name, &name));
                if !cursor.punct(',') {
                    break;
                }
            }
        }
    }

    /// The table `name` names, ignoring a schema one of them leaves out.
    pub(crate) fn table(&self, name: &Name) -> Option<&Table> {
        self.tables.iter().find(|table| same(&table.name, name))
    }

    fn table_mut(&mut self, name: &Name) -> Option<&mut Table> {
        self.tables.iter_mut().find(|table| same(&table.name, name))
    }

    fn create(&mut self, cursor: &mut Cursor<'_>) {
        cursor.eat(&["if", "not", "exists"]);
        let Some(name) = cursor.name() else { return };
        if cursor.sees("partition") || cursor.sees("as") || self.table(&name).is_some() {
            return;
        }
        let Some(definitions) = cursor.group() else { return };
        let mut table = Table {
            name,
            columns: Vec::new(),
            foreign: Vec::new(),
        };
        for definition in parts(definitions) {
            define(&mut table, definition);
        }
        self.tables.push(table);
    }

    fn alter(&mut self, cursor: &mut Cursor<'_>) {
        cursor.eat(&["if", "exists"]);
        cursor.eat(&["only"]);
        let Some(name) = cursor.name() else { return };
        if cursor.eat(&["rename", "to"]) {
            let renamed = cursor.name();
            if let (Some(table), Some(renamed)) = (self.table_mut(&name), renamed) {
                table.name = renamed;
            }
            return;
        }
        let Some(table) = self.table_mut(&name) else { return };
        for action in parts(cursor.rest()) {
            change(table, action);
        }
    }
}

/// Whether two names are the same table: a schema only one of them names is taken to be the default one.
fn same(a: &Name, b: &Name) -> bool {
    a.name == b.name && (a.schema.is_none() || b.schema.is_none() || a.schema == b.schema)
}

impl std::fmt::Display for Name {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.schema {
            Some(schema) => write!(formatter, "{schema}.{}", self.name),
            None => formatter.write_str(&self.name),
        }
    }
}
