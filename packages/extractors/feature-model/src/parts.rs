//! The parts a model joins: a project's code model, a context's tables and columns, an application's registrations.

use super::{Model, list};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

impl Model {
    /// A project's code model. Reads stay: a change that only swaps what a member reads (a
    /// field for a property) is a change of that member.
    pub(super) fn code(&mut self, part: &Value, project: &str) {
        for entity in list(&part["entities"]) {
            let mut entity = entity.clone();
            // A member is in its type's project; only the type names it.
            if !project.is_empty() && entity["data"]["stub"] != true && entity["kind"] == "type" {
                entity["data"]["project"] = json!(project);
            }
            self.entity(entity);
        }
        for relationship in list(&part["relationships"]) {
            self.relationship(relationship.clone());
        }
    }

    /// A context's tables and columns, their containment and foreign keys. A primary key's columns
    /// say so (`primaryKey`), since the key itself doesn't join.
    pub(super) fn schema(&mut self, part: &Value, context: Option<&str>) {
        let keys: BTreeSet<&str> = list(&part["entities"])
            .filter(|entity| entity["kind"] == "primary-key")
            .filter_map(|entity| entity["id"].as_str())
            .collect();
        let key_columns: BTreeSet<&str> = list(&part["relationships"])
            .filter(|relationship| {
                relationship["kind"] == "key-column" && relationship["from"].as_str().is_some_and(|from| keys.contains(from))
            })
            .filter_map(|relationship| relationship["to"].as_str())
            .collect();
        for entity in list(&part["entities"]).filter(|entity| matches!(entity["kind"].as_str(), Some("table" | "column"))) {
            let mut entity = entity.clone();
            if let Some(context) = context {
                entity["data"]["context"] = json!(context);
            }
            if entity["id"].as_str().is_some_and(|id| key_columns.contains(id)) {
                entity["data"]["primaryKey"] = json!(true);
            }
            self.entity(entity);
        }
        for relationship in
            list(&part["relationships"]).filter(|relationship| matches!(relationship["kind"].as_str(), Some("contains" | "relation")))
        {
            self.relationship(relationship.clone());
        }
    }

    /// An application's registrations: which implementation serves each service type.
    pub(super) fn services(&mut self, part: &Value, application: &str) {
        let entities: BTreeMap<&str, &Value> = list(&part["entities"])
            .filter_map(|entity| Some((entity["id"].as_str()?, entity)))
            .collect();
        let mut services = BTreeMap::new();
        let mut implementations = BTreeMap::new();
        for relationship in list(&part["relationships"]) {
            let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) else {
                continue;
            };
            match relationship["kind"].as_str() {
                Some("registration") => {
                    services.insert(to, from);
                }
                Some("implements") => {
                    implementations.insert(from, to);
                }
                _ => {}
            }
        }
        for (registration, service) in services {
            let Some(implementation) = implementations.get(registration) else {
                continue;
            };
            let type_of = |id: &str| {
                entities
                    .get(id)
                    .and_then(|entity| entity["data"]["type"].as_str())
                    .map(str::to_owned)
            };
            let (Some(service), Some(implementation)) = (type_of(service), type_of(implementation)) else {
                continue;
            };
            let lifetime = entities
                .get(registration)
                .and_then(|entity| entity["data"]["lifetime"].as_str())
                .unwrap_or_default()
                .to_owned();
            self.registrations
                .insert((service, implementation, lifetime, application.to_owned()));
        }
    }
}
