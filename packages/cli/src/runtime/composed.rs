//! Built-ins that compose others (a feature model joining code models and schemas): the upstream extractions they
//! name from their inputs, which run like a command's `extractor.upstream` but with the toolchain variables the
//! composing built-in is granted, since its parts run the toolchain it doesn't.

use serde_json::{Map, Value};

/// The upstream entries `definition` names: a command's `extractor.upstream`, or those a composing built-in names
/// from its inputs. The flag says whether they are a composing built-in's parts.
pub(super) fn entries(definition: &Value) -> Option<(Map<String, Value>, bool)> {
    if let Some(entries) = definition["extractor"]["upstream"].as_object() {
        return Some((entries.clone(), false));
    }
    let id = definition["extractor"].as_str()?;
    let parts = projections_extractor_catalog::upstream(id, &definition["inputs"])?;
    Some((parts.into_iter().collect(), true))
}

/// Gives a composing built-in's part the environment variables the built-in is granted.
pub(super) fn grant(part: &mut Value, definition: &Value) {
    if let Some(environment) = definition["execution"].get("environment") {
        part["execution"]["environment"] = environment.clone();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_command_names_its_own_upstream_and_gets_no_variables() {
        let definition = json!({"id": "t", "extractor": {"command": ["x"], "upstream": {"npm": {"extractor": "workspace-dependencies"}}}});
        let (named, granted) = entries(&definition).unwrap();
        assert_eq!(named.keys().collect::<Vec<_>>(), ["npm"]);
        assert!(!granted);
        assert!(entries(&json!({"id": "t", "extractor": "cargo-dependencies"})).is_none());
    }

    #[test]
    fn a_composing_built_ins_parts_also_get_its_granted_variables() {
        let definition = json!({
            "id": "features", "renderer": "architecture", "extractor": "dotnet-feature-model",
            "execution": {"timeoutMs": 300000, "environment": ["HOME", "NUGET_PACKAGES"]},
        });
        let mut part = json!({"id": "features.code-1", "extractor": "dotnet-code-model", "execution": {"timeoutMs": 300000}});
        grant(&mut part, &definition);
        assert_eq!(
            part["execution"],
            json!({"timeoutMs": 300000, "environment": ["HOME", "NUGET_PACKAGES"]})
        );
        let mut bare = json!({"id": "features.code-2"});
        grant(&mut bare, &definition);
        assert_eq!(bare["execution"], json!({"environment": ["HOME", "NUGET_PACKAGES"]}));
    }
}
