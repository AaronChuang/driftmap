//! The joined model as an extraction, with short stable IDs in place of the full symbol IDs.

use super::{Model, VOCABULARY};
use projections_extractor_sdk::{extraction, sha256};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

impl Model {
    /// The extraction, with short stable IDs (`short_id`) in place of the full symbol IDs, which
    /// keeps a whole repository under the extraction size limits; the same symbol gets the same
    /// short ID in every revision, and data naming a member by its full ID (an assignment's `in`,
    /// a held member, a statement's `via`) names it by its short ID too. What a member
    /// reads becomes its `data.reads`, the short IDs it reads, sorted: one more relationship per
    /// read would add more items than every other kind, while a changed list still makes the
    /// member modified.
    pub(super) fn compact(self, metadata: Value) -> Value {
        let short = short_id;
        let ids: BTreeMap<String, String> = self.entities.keys().map(|id| (id.clone(), short("e", id))).collect();
        let mut reads: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for relationship in self.relationships.values().filter(|relationship| relationship["kind"] == "reads") {
            if let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) {
                reads.entry(from.to_owned()).or_default().insert(short("e", to));
            }
        }
        let entities = self
            .entities
            .into_iter()
            .map(|(id, mut entity)| {
                rename(&mut entity["data"], &["via"], &ids);
                if let Some(read) = reads.get(&id) {
                    entity["data"]["reads"] = json!(read);
                }
                strip_line(&mut entity["data"]);
                let mut compact = json!({"id": ids[&id], "kind": entity["kind"], "label": entity["label"], "data": entity["data"]});
                // Where its declaration starts and ends, which is how its text is read and where it is
                // opened; without those, where it is declared.
                if let Some(evidence) = entity["evidence"].as_array() {
                    let declared: Vec<&Value> = evidence
                        .iter()
                        .filter(|item| item["kind"].as_str().is_some_and(|kind| kind.starts_with("declaration")))
                        .collect();
                    let kept = if declared.is_empty() {
                        evidence.iter().take(1).collect()
                    } else {
                        declared
                    };
                    if !kept.is_empty() {
                        compact["evidence"] = json!(kept);
                    }
                }
                compact
            })
            .collect();
        let relationships = self
            .relationships
            .into_iter()
            .filter(|(_, relationship)| relationship["kind"] != "reads")
            .filter_map(|(id, mut relationship)| {
                strip_line(&mut relationship["data"]);
                let from = ids.get(relationship["from"].as_str()?)?;
                let to = ids.get(relationship["to"].as_str()?)?;
                let mut compact = json!({"id": short("r", &id), "kind": relationship["kind"], "from": from, "to": to});
                rename(&mut relationship["data"], &["in", "member", "external"], &ids);
                if relationship["data"].as_object().is_some_and(|data| !data.is_empty()) {
                    compact["data"] = relationship["data"].clone();
                }
                Some(compact)
            })
            .collect();
        let mut extraction = extraction("architecture/v0", entities, relationships, Some(metadata));
        extraction["vocabularies"] = json!([VOCABULARY]);
        extraction
    }
}

/// The short ID of a full one: `prefix` and the last 16 hex digits of its SHA-256.
pub(super) fn short_id(prefix: &str, id: &str) -> String {
    let digest = sha256(id);
    format!("{prefix}{}", &digest[digest.len().saturating_sub(16)..])
}

/// Replaces the full IDs in `data`'s `fields` with the short IDs `ids` gives them; others stay.
fn rename(data: &mut Value, fields: &[&str], ids: &BTreeMap<String, String>) {
    for field in fields {
        if let Some(short) = data[*field].as_str().and_then(|id| ids.get(id)) {
            data[*field] = json!(short);
        }
    }
}

/// Drops a source line number: it shifts whenever lines above it change, and a comparison
/// would report every call and statement below an edit as modified.
pub(super) fn strip_line(data: &mut Value) {
    if let Some(data) = data.as_object_mut() {
        data.remove("line");
    }
}
