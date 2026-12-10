//! Joining the parts: columns to the properties they map, interfaces to the implementations the containers pick, calls
//! to an interface member on to each implementation's, then pruning what no flow passes through.

use super::{KEEP_EVERY_MEMBER_UP_TO, Model, dotnet, list};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

impl Model {
    pub(super) fn finish(mut self, parts: Vec<Value>) -> Value {
        // A column's CLR properties, under their code model IDs.
        let columns: Vec<(String, Vec<String>)> = self
            .entities
            .values()
            .filter(|entity| entity["kind"] == "column")
            .map(|entity| {
                let properties = list(&entity["data"]["properties"])
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect();
                (entity["id"].as_str().unwrap_or_default().to_owned(), properties)
            })
            .collect();
        for (column, properties) in columns {
            let known: Vec<String> = properties
                .into_iter()
                .filter(|property| self.entities.contains_key(property))
                .collect();
            for property in known {
                self.link("maps", &property, &column, json!({}));
            }
        }

        // Interface types to the implementations the containers pick.
        let mut implementations: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (service, implementation, lifetime, application) in std::mem::take(&mut self.registrations) {
            let (Some(service), Some(implementation)) = (dotnet::code_type(&service), dotnet::code_type(&implementation)) else {
                continue;
            };
            if service == implementation || !self.entities.contains_key(&service) || !self.entities.contains_key(&implementation) {
                continue;
            }
            self.link(
                "resolves",
                &service,
                &implementation,
                json!({"lifetime": lifetime, "application": application}),
            );
            implementations.entry(service).or_default().insert(implementation);
        }

        // A call to an interface member, on to the same member of each implementation.
        let owners: BTreeMap<String, String> = self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "contains")
            .filter_map(|relationship| {
                let (from, to) = (relationship["from"].as_str()?, relationship["to"].as_str()?);
                (from.starts_with("code:T:") && !to.starts_with("code:T:")).then(|| (to.to_owned(), from.to_owned()))
            })
            .collect();
        let called: BTreeSet<String> = self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "calls")
            .filter_map(|relationship| relationship["to"].as_str().map(str::to_owned))
            .collect();
        for member in called {
            let Some(owner) = owners.get(&member) else {
                continue;
            };
            for implementation in implementations.get(owner).into_iter().flatten() {
                if let Some(target) = counterpart(&member, owner, implementation)
                    && self.entities.contains_key(&target)
                {
                    self.link("dispatches", &member, &target, json!({}));
                }
            }
        }

        self.mark_dotnet_entries(&owners);
        self.link_requests();
        let pruned = self.prune();
        let metadata = json!({"model": "feature-model", "languages": languages(&parts), "parts": parts, "pruned": pruned});
        self.compact(metadata)
    }

    /// Drops the members no flow can pass through (no relationship but their declaration, and not an entry): a stub's
    /// always, an own member's only when the model would otherwise pass [`KEEP_EVERY_MEMBER_UP_TO`] entities, so class
    /// diagrams show every member and what nothing uses can be found. Returns how many were dropped.
    fn prune(&mut self) -> usize {
        let crowded = self.entities.len() > KEEP_EVERY_MEMBER_UP_TO;
        let mut connected: BTreeSet<String> = BTreeSet::new();
        for relationship in self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] != "contains")
        {
            for end in ["from", "to"] {
                if let Some(id) = relationship[end].as_str() {
                    connected.insert(id.to_owned());
                }
            }
        }
        let dropped: BTreeSet<String> = self
            .entities
            .iter()
            .filter(|(id, entity)| entity["kind"] == "member" && entity["data"]["entry"].is_null() && !connected.contains(*id))
            .filter(|(_, entity)| crowded || entity["data"]["stub"] == true)
            .map(|(id, _)| id.clone())
            .collect();
        self.entities.retain(|id, _| !dropped.contains(id));
        let entities = &self.entities;
        self.relationships.retain(|_, relationship| {
            [&relationship["from"], &relationship["to"]]
                .iter()
                .all(|end| end.as_str().is_some_and(|id| entities.contains_key(id)))
        });
        dropped.len()
    }
}

/// The languages the joined parts come from: the prefixes of their names.
pub(super) fn languages(parts: &[Value]) -> Vec<String> {
    let languages: BTreeSet<String> = parts
        .iter()
        .filter_map(|part| part["name"].as_str()?.split_once('-').map(|(language, _)| language.to_owned()))
        .collect();
    languages.into_iter().collect()
}

/// `member` of interface `owner`, as the same member of `implementation`.
pub(super) fn counterpart(member: &str, owner: &str, implementation: &str) -> Option<String> {
    let owner = owner.strip_prefix("code:T:")?;
    let implementation = implementation.strip_prefix("code:T:")?;
    let (kind, rest) = member.strip_prefix("code:")?.split_once(':')?;
    let suffix = rest.strip_prefix(owner)?.strip_prefix('.')?;
    Some(format!("code:{kind}:{implementation}.{suffix}"))
}
