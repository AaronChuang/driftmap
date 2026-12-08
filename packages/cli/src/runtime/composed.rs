//! Built-ins that compose others (a feature model joining code models and schemas): the upstream extractions they
//! name from their inputs, which run like a command's `extractor.upstream` but with the toolchain variables the
//! composing built-in is granted, since its parts run the toolchain it doesn't.

use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::{Map, Value, json};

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

/// Says which part is being extracted: `step` (from 1) of `steps`, its extractor and what it reads (a project, a
/// program's tsconfig or a database context), for a client to show while the extraction runs.
pub(super) fn report(progress: &Mutex<Option<Value>>, index: usize, steps: usize, entry: &Value) {
    let inputs = &entry["inputs"];
    let subject = ["context", "project", "tsconfig"]
        .iter()
        .find_map(|key| inputs[*key].as_str())
        .unwrap_or_default();
    *progress.lock().unwrap_or_else(|error| error.into_inner()) =
        Some(json!({"step": index + 1, "steps": steps, "extractor": entry["extractor"], "subject": subject}));
}

/// Says that no part is being extracted any more: the parts are being joined.
pub(super) fn report_done(progress: &Mutex<Option<Value>>) {
    *progress.lock().unwrap_or_else(|error| error.into_inner()) = None;
}

/// What a composing built-in receives for a part that failed, in the part's place: the failure, so it can join the
/// other parts and say what it left out, rather than fail whole because one project's build or startup did. The
/// host directories in `roots` are written as `.`, since an extraction may name none (see `ensure_portable`).
pub(super) fn failed(error: &anyhow::Error, roots: &[PathBuf]) -> Value {
    let mut text = format!("{error:#}");
    let mut spellings: Vec<String> = roots
        .iter()
        .flat_map(|root| [Some(root.clone()), projections_extractor_sdk::canonical(root).ok()])
        .flatten()
        .filter(|root| root.parent().is_some())
        .filter_map(|root| root.to_str().map(str::to_owned))
        .collect();
    // The longest first, so a root inside another is replaced whole.
    spellings.sort_by_key(|root| std::cmp::Reverse(root.len()));
    for root in spellings {
        text = text.replace(&root, ".");
    }
    json!({"failed": text})
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn progress_names_the_part_and_its_place() {
        let progress = Mutex::new(None);
        let entry = json!({"extractor": "dotnet-code-model", "inputs": {"project": "src/Web/Web.csproj"}});
        report(&progress, 2, 7, &entry);
        assert_eq!(
            *progress.lock().unwrap(),
            Some(json!({"step": 3, "steps": 7, "extractor": "dotnet-code-model", "subject": "src/Web/Web.csproj"}))
        );
        report_done(&progress);
        assert_eq!(*progress.lock().unwrap(), None);
    }

    #[test]
    fn a_failed_part_is_its_failure() {
        let error = anyhow::anyhow!("dotnet exited in /work/repo/src").context("The upstream extraction di (dotnet-di) failed");
        assert_eq!(
            failed(&error, &[PathBuf::from("/work/repo")]),
            json!({"failed": "The upstream extraction di (dotnet-di) failed: dotnet exited in ./src"})
        );
    }
}
