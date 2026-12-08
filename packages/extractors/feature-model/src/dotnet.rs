//! The .NET parts of a feature model: which built-in extractions a `dotnet` input group
//! expands to, how a DI type ID becomes a code model ID, and where .NET flows start.

use super::{Model, list};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// The `dotnet` inputs every .NET part shares.
const SHARED: [&str; 4] = ["dotnet", "configuration", "runtime", "framework"];

/// The .NET parts of a feature model, named within the language: a code model per
/// project, a schema per context and a container per application.
pub fn parts(inputs: &Value) -> Vec<(String, Value)> {
    let part = |extractor: &str, own: &[(&str, &Value)]| {
        let mut values = Map::new();
        for name in SHARED {
            if let Some(value) = inputs.get(name).filter(|value| value.is_string()) {
                values.insert(name.to_owned(), value.clone());
            }
        }
        for (name, value) in own {
            if value.is_string() {
                values.insert((*name).to_owned(), (*value).clone());
            }
        }
        json!({"extractor": extractor, "inputs": values})
    };
    let mut parts = Vec::new();
    for (n, project) in list(&inputs["projects"]).enumerate() {
        parts.push((format!("code-{}", n + 1), part("dotnet-code-model", &[("project", project)])));
    }
    for (n, context) in list(&inputs["contexts"]).enumerate() {
        parts.push((
            format!("schema-{}", n + 1),
            part(
                "efcore-schema",
                &[("project", &context["project"]), ("context", &context["context"])],
            ),
        ));
    }
    for (n, application) in list(&inputs["applications"]).enumerate() {
        parts.push((format!("services-{}", n + 1), part("dotnet-di", &[("project", application)])));
    }
    parts
}

impl Model {
    /// Marks the members a flow starts from: the actions a route reaches (`http`, the code model's
    /// `data.route`) and a hosted service's `ExecuteAsync` or `StartAsync` (`background`).
    pub(crate) fn mark_dotnet_entries(&mut self, owners: &BTreeMap<String, String>) {
        let bases: BTreeMap<String, String> = self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "inherits")
            .filter_map(|relationship| Some((relationship["from"].as_str()?.to_owned(), relationship["to"].as_str()?.to_owned())))
            .collect();
        let external = |entities: &BTreeMap<String, Value>, id: &str, field: &str, word: &str| {
            let mut current = Some(id.to_owned());
            let mut seen = BTreeSet::new();
            while let Some(type_id) = current.filter(|type_id| seen.insert(type_id.clone())) {
                let data = &entities.get(&type_id).map(|entity| entity["data"].clone()).unwrap_or_default();
                let named = match &data[field] {
                    Value::String(text) => text.contains(word),
                    Value::Array(items) => items.iter().filter_map(Value::as_str).any(|text| text.contains(word)),
                    _ => false,
                };
                if named {
                    return true;
                }
                current = bases.get(&type_id).cloned();
            }
            false
        };
        let mut entries = Vec::new();
        for (member, owner) in owners {
            let Some(entity) = self.entities.get(member) else {
                continue;
            };
            let data = &entity["data"];
            if data["stub"] == true || data["memberKind"] != "method" {
                continue;
            }
            let hosted = external(&self.entities, owner, "base", "BackgroundService")
                || external(&self.entities, owner, "interfaces", "Microsoft.Extensions.Hosting.IHostedService");
            if data["route"].is_string() {
                entries.push((member.clone(), "http"));
            } else if hosted && matches!(entity["label"].as_str(), Some("ExecuteAsync" | "StartAsync")) {
                entries.push((member.clone(), "background"));
            }
        }
        for (member, kind) in entries {
            if let Some(entity) = self.entities.get_mut(&member) {
                entity["data"]["entry"] = json!(kind);
            }
        }
    }
}

/// The code model ID of a DI type ID (`Assembly:Namespace.Type+Nested`1[...]`), or `None`
/// for a generic parameter.
pub(crate) fn code_type(type_id: &str) -> Option<String> {
    let (_, name) = type_id.split_once(':')?;
    if name.starts_with('!') {
        return None;
    }
    let name = name.split_once('[').map_or(name, |(name, _)| name);
    Some(format!("code:T:{}", name.replace('+', ".")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn di_type_ids_become_code_model_ids() {
        assert_eq!(
            code_type("App:App.Services.Notifier").as_deref(),
            Some("code:T:App.Services.Notifier")
        );
        assert_eq!(code_type("App:App.Outer+Inner").as_deref(), Some("code:T:App.Outer.Inner"));
        assert_eq!(
            code_type("App:App.IRepo`1[App:App.Customer]").as_deref(),
            Some("code:T:App.IRepo`1")
        );
        assert_eq!(code_type("!0"), None);
    }

    #[test]
    fn parts_follow_the_inputs_and_share_the_toolchain_inputs() {
        let parts = parts(&json!({
            "projects": ["Web/Web.csproj", "Lib/Lib.csproj"],
            "contexts": [{"project": "Web/Web.csproj", "context": "WebDbContext"}],
            "applications": ["Web/Web.csproj"],
            "runtime": "osx-arm64",
        }));
        let names: Vec<_> = parts.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(names, ["code-1", "code-2", "schema-1", "services-1"]);
        assert_eq!(
            parts[2].1,
            json!({"extractor": "efcore-schema", "inputs": {"project": "Web/Web.csproj", "context": "WebDbContext", "runtime": "osx-arm64"}})
        );
    }
}
