//! The extraction being built: entities and relationships by ID, written in ID order, in the shape the other code
//! models write (`docs/models/code-model.md`).

use std::collections::BTreeMap;

use serde_json::{Value, json};
use tree_sitter::Node;

use crate::syntax::Span;

/// The vocabulary every extraction declares.
pub const VOCABULARY: &str = "code-model/v0";

/// The HTTP methods a route can answer, in upper case.
pub const ROUTE_METHODS: &[&str] = &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"];

/// The HTTP client methods named for the request they send (`get`, `post`, …), in lower case.
pub const REQUEST_METHODS: &[&str] = &["get", "post", "put", "patch", "delete", "head", "options"];

/// Where a flow starts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryKind {
    /// A web action, answering a route.
    Http,
    /// Code a framework runs outside a request: a scheduled or queued task, a message listener, a startup hook.
    Background,
}

impl EntryKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Http => "http",
            Self::Background => "background",
        }
    }
}

/// A member a flow starts from, with the route and HTTP method of a web action.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub kind: EntryKind,
    pub route: Option<String>,
    pub method: Option<String>,
}

impl Entry {
    pub fn http(route: String, method: Option<String>) -> Self {
        Self {
            kind: EntryKind::Http,
            route: Some(route),
            method,
        }
    }

    pub fn background() -> Self {
        Self {
            kind: EntryKind::Background,
            route: None,
            method: None,
        }
    }

    /// Writes the entry into a member's `data`: `entry`, and `route` and `httpMethod` when it has them.
    pub fn mark(&self, data: &mut serde_json::Map<String, Value>) {
        data.insert("entry".to_owned(), json!(self.kind.as_str()));
        if let Some(route) = &self.route {
            data.insert("route".to_owned(), json!(route));
        }
        if let Some(method) = &self.method {
            data.insert("httpMethod".to_owned(), json!(method));
        }
    }
}

#[derive(Default)]
pub struct Builder {
    entities: BTreeMap<String, Value>,
    relationships: BTreeMap<String, Value>,
    /// How many requests or statements of each label a member has recorded, so each gets its own ID.
    counts: BTreeMap<String, usize>,
}

impl Builder {
    /// Records an entity, unless one with its ID is already recorded.
    pub fn entity(&mut self, id: &str, kind: &str, label: &str, data: Value, evidence: Vec<Value>) {
        if self.entities.contains_key(id) {
            return;
        }
        let mut entity = json!({"id": id, "kind": kind, "label": label, "data": data, "confidence": "authoritative"});
        if !evidence.is_empty() {
            entity["evidence"] = Value::Array(evidence);
        }
        self.entities.insert(id.to_owned(), entity);
    }

    /// An entity's `data`, to add to it once it is recorded.
    pub fn data_mut(&mut self, id: &str) -> Option<&mut serde_json::Map<String, Value>> {
        self.entities.get_mut(id).and_then(|entity| entity["data"].as_object_mut())
    }

    /// Records a relationship once per kind, ends and `discriminator`; a member calling or a type holding itself is
    /// left out.
    pub fn link(&mut self, kind: &str, from: &str, to: &str, discriminator: &str, data: Value) {
        if from == to && matches!(kind, "calls" | "holds" | "uses") {
            return;
        }
        let key = serde_json::to_string(&json!([from, to, discriminator])).unwrap_or_default();
        let id = format!("edge:{kind}:{key}");
        self.relationships
            .entry(id.clone())
            .or_insert_with(|| json!({"id": id, "kind": kind, "from": from, "to": to, "data": data, "confidence": "authoritative"}));
    }

    /// Records a request `member` sends out of the process: `method` (`GET`, …; unknown as `REQUEST`) to `target`, the
    /// address as far as it is known, through the package `assembly`.
    pub fn contact(&mut self, member: &str, method: Option<&str>, target: &str, assembly: &str) {
        let verb = method.unwrap_or("REQUEST");
        let label = format!("{verb} {target}");
        let nth = self.count(&format!("{member}|http|{label}"));
        let id = format!("{member}:external:http:{label}:{nth}");
        self.entity(
            &id,
            "external",
            &label,
            json!({"category": "http", "method": verb, "target": target, "assembly": assembly}),
            vec![],
        );
        self.link("contacts", member, &id, "", json!({}));
    }

    /// Records a SQL statement `member` runs through `api`, its text when it is known before the program runs.
    pub fn statement(&mut self, member: &str, api: &str, statement: Option<&str>) {
        let nth = self.count(&format!("{member}|sql")) + 1;
        let id = format!("{member}:sql:{nth}");
        let label = statement.map_or_else(|| "SQL".to_owned(), summary);
        // JPQL names entities, not tables.
        let found = statement.filter(|_| api != "jpa").map(tables).unwrap_or_default();
        self.entity(&id, "sql", &label, json!({"api": api, "text": statement, "tables": found}), vec![]);
        self.link("runs", member, &id, "sql", json!({}));
    }

    /// Records a statement an ORM builds, known by its operation and the tables it reaches rather than its text.
    pub fn query(&mut self, member: &str, api: &str, label: &str, tables: Vec<String>) {
        let nth = self.count(&format!("{member}|sql")) + 1;
        let id = format!("{member}:sql:{nth}");
        self.entity(&id, "sql", label, json!({"api": api, "text": null, "tables": tables}), vec![]);
        self.link("runs", member, &id, "sql", json!({}));
    }

    fn count(&mut self, key: &str) -> usize {
        let count = self.counts.entry(key.to_owned()).or_insert(0);
        *count += 1;
        *count - 1
    }

    /// The extraction, in ID order. A relationship whose end isn't recorded is left out and counted in
    /// `metadata.danglingRelationships`, so one the model got wrong costs that line, not the whole extraction.
    pub fn finish(self, ecosystem: &str) -> Value {
        let (relationships, dangling): (Vec<Value>, Vec<Value>) = self.relationships.into_values().partition(|r| {
            [&r["from"], &r["to"]]
                .iter()
                .all(|end| end.as_str().is_some_and(|id| self.entities.contains_key(id)))
        });
        let mut metadata = json!({"ecosystem": ecosystem});
        if !dangling.is_empty() {
            metadata["danglingRelationships"] = json!(dangling.len());
        }
        let mut extraction = projections_extractor_sdk::extraction(
            "architecture/v0",
            self.entities.into_values().collect(),
            relationships,
            Some(metadata),
        );
        extraction["vocabularies"] = json!([VOCABULARY]);
        extraction
    }
}

/// A digest of a member's text, so a change to it is a change of the member.
pub fn digest(text: &str) -> String {
    let hash = projections_extractor_sdk::sha256(text);
    let hex = hash.strip_prefix("sha256:").unwrap_or(&hash);
    hex.chars().take(16).collect()
}

/// A declaration's text with its lines after the first dedented by the first line's indentation, so moving it in or
/// out a level leaves its digest alone.
pub fn dedented(node: Node<'_>, source: &str) -> String {
    let indent = node.start_position().column;
    let text = source[node.byte_range()].replace("\r\n", "\n");
    text.split('\n')
        .enumerate()
        .map(|(index, line)| if index == 0 { line } else { strip_indent(line, indent) })
        .collect::<Vec<_>>()
        .join("\n")
}

fn strip_indent(line: &str, indent: usize) -> &str {
    let spaces = line.bytes().take(indent).take_while(|byte| *byte == b' ' || *byte == b'\t').count();
    &line[spaces..]
}

/// The tables a SQL statement names after `FROM`, `JOIN`, `INTO`, `UPDATE` and `MERGE INTO`: a reading of the text,
/// not a check against the database.
pub fn tables(statement: &str) -> Vec<String> {
    let words: Vec<&str> = statement
        .split(|c: char| c.is_whitespace() || c == ',' || c == '(' || c == ')')
        .filter(|w| !w.is_empty())
        .collect();
    let mut found: Vec<String> = Vec::new();
    for (index, word) in words.iter().enumerate() {
        let keyword = word.to_ascii_uppercase();
        if !matches!(keyword.as_str(), "FROM" | "JOIN" | "INTO" | "UPDATE") {
            continue;
        }
        let Some(name) = words.get(index + 1) else { continue };
        let name = name.trim_matches(|c| matches!(c, '[' | ']' | '"' | '`' | ';'));
        let named = name.chars().next().is_some_and(|c| c.is_alphabetic() || c == '_');
        if named && !name.starts_with('{') && !found.iter().any(|seen| seen.eq_ignore_ascii_case(name)) {
            found.push(name.replace(['[', ']', '"', '`'], ""));
        }
    }
    found.sort();
    found
}

/// A statement's text on one line, at most 60 characters, for its label.
pub fn summary(statement: &str) -> String {
    let line = statement.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= 60 {
        line
    } else {
        format!("{}...", line.chars().take(57).collect::<String>())
    }
}

/// Where a declaration starts and, for a member with code, ends: a renderer reads its text there.
pub fn evidence(file: &str, span: Span, with_end: bool) -> Vec<Value> {
    let mut found = vec![json!({
        "kind": "declaration",
        "source": file,
        "location": {"line": span.start.0 + 1, "column": span.start.1 + 1},
    })];
    if with_end {
        found.push(json!({
            "kind": "declaration-end",
            "source": file,
            "location": {"line": span.end.0 + 1, "column": span.end.1 + 1},
        }));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tables_are_read_after_the_keywords_that_name_them() {
        assert_eq!(
            tables("select * from orders o join order_lines l on o.id = l.order_id"),
            ["order_lines", "orders"]
        );
        assert_eq!(tables("INSERT INTO [dbo].[Users] (Name) VALUES (?)"), ["dbo.Users"]);
        assert_eq!(tables("update {table} set x = 1"), Vec::<String>::new());
    }

    #[test]
    fn a_long_statement_is_summarized_on_one_line() {
        assert_eq!(summary("select *\n  from orders"), "select * from orders");
        assert_eq!(summary(&"x".repeat(80)).chars().count(), 60);
    }
}
