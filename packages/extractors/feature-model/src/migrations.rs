//! The database a repository's SQL migrations build, where no ORM's model describes it: Flyway's versioned scripts
//! (`V1__init.sql`), golang-migrate's and others' `*.up.sql`, the `.sql` files of a `migration` or `migrations`
//! folder, and `schema.sql`. Each folder's scripts are applied in their order (Flyway's by version) into tables,
//! columns, primary keys and foreign keys, joined as a database schema whose context is the folder.

mod changes;
mod cursor;
mod definitions;
mod schema;
mod sql;

use super::Model;
use projections_extractor_sdk::Context;
use schema::Schema;
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// The largest script read.
const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;

/// Folders whose scripts are not the repository's own migrations: installed packages, build output and tests.
const SKIPPED: [&str; 8] = ["node_modules/", "vendor/", "dist/", "build/", "target/", ".git/", "test/", "tests/"];

/// Adds the database each folder of migrations builds to `model`; returns how many tables they hold.
pub(crate) fn add(cx: &Context, model: &mut Model) -> usize {
    let Ok(files) = cx.files() else {
        return 0;
    };
    let mut folders: BTreeMap<String, Vec<&String>> = BTreeMap::new();
    for file in files.iter().filter(|file| is_migration(file)) {
        let folder = file.rsplit_once('/').map_or("", |(folder, _)| folder);
        folders.entry(folder.to_owned()).or_default().push(file);
    }
    let mut tables = 0;
    for (folder, mut scripts) in folders {
        scripts.sort_by_key(|file| order(file));
        let mut schema = Schema::default();
        for script in scripts {
            let Ok(bytes) = cx.read_bytes(script, MAX_FILE_BYTES) else {
                continue;
            };
            for statement in sql::statements(&String::from_utf8_lossy(&bytes)) {
                schema.apply(&statement);
            }
        }
        if !schema.tables.is_empty() {
            tables += schema.tables.len();
            model.schema(&part(&schema), Some(folder.as_str()));
        }
    }
    tables
}

/// Whether a file is a migration script this model applies.
pub(crate) fn is_migration(file: &str) -> bool {
    let lower = file.to_ascii_lowercase();
    if !lower.ends_with(".sql") || lower.ends_with(".down.sql") {
        return false;
    }
    if SKIPPED
        .iter()
        .any(|skipped| lower.starts_with(skipped) || lower.contains(&format!("/{skipped}")))
    {
        return false;
    }
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    // Flyway's undo scripts (`U2__…`) take back what a versioned one did.
    if name.starts_with('u') && flyway(&name[1..]).is_some() {
        return false;
    }
    version(name).is_some()
        || lower.ends_with(".up.sql")
        || lower.contains("/migration/")
        || lower.contains("/migrations/")
        || lower.starts_with("migration/")
        || lower.starts_with("migrations/")
        || name == "schema.sql"
}

/// A Flyway script's version, `V1_2__add.sql` → `[1, 2]`.
fn version(name: &str) -> Option<Vec<u64>> {
    flyway(name.strip_prefix('v')?)
}

/// The numbers of a Flyway version, before its `__`.
fn flyway(rest: &str) -> Option<Vec<u64>> {
    let (version, _) = rest.split_once("__")?;
    let numbers: Option<Vec<u64>> = version.split(['_', '.']).map(|part| part.parse().ok()).collect();
    numbers.filter(|numbers| !numbers.is_empty())
}

/// Where a script comes in its folder: Flyway's by version first, the rest by name.
fn order(file: &str) -> (Option<Vec<u64>>, String) {
    let name = file.rsplit('/').next().unwrap_or(file).to_ascii_lowercase();
    let version = version(&name);
    (version.or(Some(vec![u64::MAX])), name)
}

/// The schema as a database schema part, the shape `efcore-schema` writes.
fn part(schema: &Schema) -> Value {
    let mut entities = Vec::new();
    let mut relationships = Vec::new();
    let id = |name: &cursor::Name| format!("table:{}", json!([name.schema, name.name]));
    for table in &schema.tables {
        let table_id = id(&table.name);
        entities.push(json!({
            "id": table_id, "kind": "table", "label": table.name.to_string(),
            "data": {"name": table.name.name, "schema": table.name.schema},
        }));
        for column in &table.columns {
            let column_id = format!("{table_id}:column:{}", json!(column.name));
            let mut data = json!({"type": column.type_text, "nullable": column.nullable});
            if column.primary {
                data["primaryKey"] = json!(true);
            }
            entities.push(json!({"id": column_id, "kind": "column", "label": column.name, "data": data}));
            relationships.push(json!({"id": format!("{column_id}:contained"), "kind": "contains", "from": table_id, "to": column_id}));
        }
        for foreign in &table.foreign {
            let Some(principal) = schema.table(&foreign.table) else {
                continue;
            };
            let principal_columns = if foreign.principal.is_empty() {
                principal
                    .columns
                    .iter()
                    .filter(|column| column.primary)
                    .map(|column| column.name.clone())
                    .collect()
            } else {
                foreign.principal.clone()
            };
            relationships.push(json!({
                "id": format!("{table_id}:foreign-key:{}", json!(foreign.name)),
                "kind": "relation", "from": table_id, "to": id(&principal.name),
                "data": {"columns": foreign.columns, "principalColumns": principal_columns, "name": foreign.name},
            }));
        }
    }
    json!({"entities": entities, "relationships": relationships})
}

#[cfg(test)]
mod tests;
