//! Built-ins that compose others (a feature model joining code models and schemas): the upstream extractions they
//! name from their inputs, which run like a command's `extractor.upstream` but with the toolchain variables the
//! composing built-in is granted, since its parts run the toolchain it doesn't.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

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

/// What a part reads: a project, a program's tsconfig, a database context or a source root, with its language when it
/// names one (`services/brain · python`); a source part that reads the whole repository is named by its language alone.
fn subject(entry: &Value) -> String {
    let inputs = &entry["inputs"];
    let read = ["context", "project", "tsconfig", "root"]
        .iter()
        .find_map(|key| inputs[*key].as_str());
    match (read, inputs["language"].as_str()) {
        (Some(read), Some(language)) => format!("{read} · {language}"),
        (Some(read), None) => read.to_owned(),
        (None, Some(language)) => language.to_owned(),
        (None, None) => String::new(),
    }
}

/// A composing built-in's parts as they are extracted, reported for a client to show while the extraction runs: which
/// part runs, `step` (from 1) of `steps`, with its extractor and what it reads, and every part with how long each
/// finished one took and whether it failed.
pub(super) struct Parts<'a> {
    progress: &'a Mutex<Option<Value>>,
    entries: &'a Map<String, Value>,
    finished: Vec<(u64, bool)>,
    started: Instant,
}

impl<'a> Parts<'a> {
    pub(super) fn new(progress: &'a Mutex<Option<Value>>, entries: &'a Map<String, Value>) -> Self {
        Self {
            progress,
            entries,
            finished: Vec::new(),
            started: Instant::now(),
        }
    }

    /// Part `index` (from 0) starts.
    pub(super) fn start(&mut self, index: usize) {
        self.started = Instant::now();
        let entry = self.entries.values().nth(index).unwrap_or(&Value::Null);
        self.publish(json!({"step": index + 1, "extractor": entry["extractor"], "subject": subject(entry)}));
    }

    /// The part started last has finished, or failed.
    pub(super) fn finish(&mut self, failed: bool) {
        let ms = u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX);
        self.finished.push((ms, failed));
    }

    /// Every part has finished: they are being joined.
    pub(super) fn joining(&self) {
        let steps = self.entries.len();
        self.publish(json!({"step": steps, "extractor": "", "subject": "", "joining": true}));
    }

    fn publish(&self, mut report: Value) {
        report["steps"] = json!(self.entries.len());
        report["parts"] = self
            .entries
            .values()
            .enumerate()
            .map(|(index, entry)| {
                let mut part = json!({"extractor": entry["extractor"], "subject": subject(entry)});
                if let Some((ms, failed)) = self.finished.get(index) {
                    part["ms"] = json!(ms);
                    part["failed"] = json!(failed);
                }
                part
            })
            .collect();
        *self.progress.lock().unwrap_or_else(|error| error.into_inner()) = Some(report);
    }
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
    fn parts_report_how_long_each_finished_one_took() {
        let progress = Mutex::new(None);
        let entries: Map<String, Value> = serde_json::from_value(json!({
            "a": {"extractor": "dotnet-code-model", "inputs": {"project": "src/Web/Web.csproj"}},
            "b": {"extractor": "efcore-schema", "inputs": {"context": "ShopDb"}},
            "c": {"extractor": "source-code-model", "inputs": {"language": "python", "root": "services/brain"}},
            "d": {"extractor": "source-code-model", "inputs": {"language": "go"}}
        }))
        .unwrap();
        let mut parts = Parts::new(&progress, &entries);
        parts.start(0);
        parts.finish(false);
        parts.start(1);
        let running = progress.lock().unwrap().clone().unwrap();
        assert_eq!((running["step"].clone(), running["steps"].clone()), (json!(2), json!(4)));
        assert_eq!(running["subject"], "ShopDb");
        assert_eq!(running["parts"][0]["failed"], false);
        assert!(running["parts"][0]["ms"].is_u64());
        assert!(running["parts"][1].get("ms").is_none(), "the running part has no time yet");
        parts.finish(true);
        parts.joining();
        let joining = progress.lock().unwrap().clone().unwrap();
        assert_eq!(joining["joining"], true);
        assert_eq!(joining["parts"][1]["failed"], true);
        assert_eq!(joining["parts"][2]["subject"], "services/brain · python");
        assert_eq!(joining["parts"][3]["subject"], "go");
    }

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
    fn a_failed_part_is_its_failure() {
        let error = anyhow::anyhow!("dotnet exited in /work/repo/src").context("The upstream extraction di (dotnet-di) failed");
        assert_eq!(
            failed(&error, &[PathBuf::from("/work/repo")]),
            json!({"failed": "The upstream extraction di (dotnet-di) failed: dotnet exited in ./src"})
        );
    }
}
