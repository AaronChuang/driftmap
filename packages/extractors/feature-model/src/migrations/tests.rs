use super::schema::Schema;
use super::sql::{Token, statements};
use super::*;

fn applied(text: &str) -> Schema {
    let mut schema = Schema::default();
    for statement in statements(text) {
        schema.apply(&statement);
    }
    schema
}

#[test]
fn statements_split_at_semicolons_outside_strings_comments_and_function_bodies() {
    let found = statements(
        "-- a; comment\nCREATE TABLE \"Order\" (note TEXT DEFAULT 'a;b');\n/* x; */\nCREATE FUNCTION f() RETURNS void AS $$ BEGIN; END; $$ LANGUAGE plpgsql;\nSELECT 1",
    );
    assert_eq!(found.len(), 3);
    assert_eq!(found[0][2], Token::Quoted("Order".to_owned()));
    assert!(found[0].contains(&Token::Text("a;b".to_owned())));
    assert!(found[1].contains(&Token::Text(" BEGIN; END; ".to_owned())));
}

const SCHEMA: &str = r#"
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE TYPE status AS ENUM ('a', 'b');
CREATE TABLE users (
    id    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL UNIQUE,
    note  TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    id         UUID DEFAULT uuid_generate_v4(),
    user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
    project_id UUID,  -- FK added below
    amount     NUMERIC(10, 2) NOT NULL DEFAULT 0,
    tags       TEXT[] DEFAULT '{}',
    CONSTRAINT sessions_pk PRIMARY KEY (id),
    UNIQUE (user_id, project_id)
);
CREATE TABLE projects (id UUID PRIMARY KEY, name TEXT);
CREATE TABLE events (id BIGSERIAL, occurred_at TIMESTAMPTZ NOT NULL) PARTITION BY RANGE (occurred_at);
CREATE TABLE events_2026 PARTITION OF events FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE INDEX idx_sessions_user ON sessions(user_id);
ALTER TABLE sessions ADD CONSTRAINT fk_sessions_project FOREIGN KEY (project_id) REFERENCES projects ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS age INT, DROP COLUMN note;
ALTER TABLE users ALTER COLUMN email TYPE TEXT, ALTER COLUMN age SET NOT NULL;
CREATE TABLE old (id INT);
DROP TABLE IF EXISTS old;
INSERT INTO users (email) VALUES ('a@b');
"#;

#[test]
fn creating_altering_and_dropping_tables_leaves_their_columns_and_keys() {
    let schema = applied(SCHEMA);
    let names: Vec<String> = schema.tables.iter().map(|table| table.name.to_string()).collect();
    assert_eq!(
        names,
        ["users", "sessions", "projects", "events"],
        "a partition and a dropped table are no tables"
    );
    let users = &schema.tables[0];
    let columns: Vec<(&str, &str, bool, bool)> = users
        .columns
        .iter()
        .map(|c| (c.name.as_str(), c.type_text.as_str(), c.nullable, c.primary))
        .collect();
    assert_eq!(
        columns,
        [
            ("id", "UUID", false, true),
            ("email", "TEXT", false, false),
            ("age", "INT", false, false)
        ]
    );
    let sessions = &schema.tables[1];
    assert!(sessions.columns.iter().any(|c| c.name == "id" && c.primary && !c.nullable));
    assert!(
        sessions
            .columns
            .iter()
            .any(|c| c.name == "amount" && c.type_text == "NUMERIC(10, 2)")
    );
    assert!(sessions.columns.iter().any(|c| c.name == "tags" && c.type_text == "TEXT[]"));
    let foreign: Vec<(&str, &str)> = sessions.foreign.iter().map(|f| (f.name.as_str(), f.table.name.as_str())).collect();
    assert_eq!(foreign, [("sessions_user_id_fkey", "users"), ("fk_sessions_project", "projects")]);
}

#[test]
fn the_schema_reads_as_tables_columns_and_relations_with_a_principal_s_key_by_default() {
    let part = part(&applied(SCHEMA));
    let relation = part["relationships"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "relation" && r["data"]["name"] == "fk_sessions_project")
        .unwrap();
    assert_eq!(relation["from"], r#"table:[null,"sessions"]"#);
    assert_eq!(relation["to"], r#"table:[null,"projects"]"#);
    assert_eq!(relation["data"]["principalColumns"], json!(["id"]));
    let id = part["entities"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == r#"table:[null,"users"]:column:"id""#)
        .unwrap();
    assert_eq!(id["data"], json!({"type": "UUID", "nullable": false, "primaryKey": true}));
}

#[test]
fn migrations_are_flyway_scripts_up_scripts_migration_folders_and_schema_files() {
    assert!(is_migration("services/gateway/src/main/resources/db/migration/V1__Init_Schema.sql"));
    assert!(is_migration("db/000001_init.up.sql"));
    assert!(is_migration("migrations/2026_add_orders.sql"));
    assert!(is_migration("schema.sql"));
    assert!(!is_migration("db/000001_init.down.sql"));
    assert!(!is_migration("db/migration/U2__undo.sql"));
    assert!(!is_migration("scripts/report.sql"));
    assert!(!is_migration("node_modules/pkg/migrations/1.sql"));
    let mut files = vec!["db/migration/V10__c.sql", "db/migration/V2__b.sql", "db/migration/V1_1__a.sql"];
    files.sort_by_key(|file| order(file));
    assert_eq!(
        files,
        ["db/migration/V1_1__a.sql", "db/migration/V2__b.sql", "db/migration/V10__c.sql"]
    );
}
