//! Upstream extractions: the built-in extractions a custom extractor's
//! `extractor.upstream` asks for, extracted from the same revision first and
//! passed in its request.

use anyhow::{Context, Result, ensure};
use serde_json::{Map, Value, json};

use super::{Runner, revision::Revision};

impl Runner {
    /// The normalized extractions `definition`'s `extractor.upstream` names, of
    /// `examined`, keyed by their names; `None` when it names none. Each is an
    /// ordinary built-in extraction (`<id>.<name>`), so it is trust-gated,
    /// supervised and cached like any other.
    pub(super) fn upstream(&self, examined: &Revision, definition: &Value, program: &Revision) -> Result<Option<Value>> {
        Ok(self.upstream_runs(examined, definition, program)?.0)
    }

    /// [`Runner::upstream`], and each upstream extraction's
    /// `provenance.execution`, which says whether it went stale and which build
    /// outputs it read.
    pub(super) fn upstream_runs(&self, examined: &Revision, definition: &Value, program: &Revision) -> Result<(Option<Value>, Vec<Value>)> {
        // A command names its upstream built-ins; a built-in that composes others names
        // them from its inputs, and they get the toolchain variables it is granted.
        let composed = definition["extractor"]
            .as_str()
            .and_then(|id| projections_extractor_catalog::upstream(id, &definition["inputs"]));
        let granted = composed.is_some();
        let entries: Map<String, Value> = match (definition["extractor"]["upstream"].as_object(), composed) {
            (Some(entries), _) => entries.clone(),
            (None, Some(parts)) => parts.into_iter().collect(),
            (None, None) => return Ok((None, Vec::new())),
        };
        ensure!(
            self.isolation.is_none(),
            "Container mode runs repository-owned executables only, so extractor.upstream, which names built-in extractors, isn't available in it"
        );
        let mut extractions = Map::new();
        let mut runs = Vec::new();
        for (name, entry) in &entries {
            let upstream = upstream_definition(definition, name, entry, granted)?;
            let document = self.extract(examined, &upstream, program).with_context(|| {
                format!(
                    "The upstream extraction {name} ({}) failed",
                    upstream["extractor"].as_str().unwrap_or_default()
                )
            })?;
            runs.push(document["provenance"]["execution"].clone());
            extractions.insert(name.clone(), document["extraction"].clone());
        }
        // The nested extractions set the current revision to the same one.
        *self.current.lock().expect("revision lock") = examined.repository.clone();
        Ok((Some(Value::Object(extractions)), runs))
    }
}

/// The definition an upstream built-in runs with: its extractor and inputs, and
/// the downstream definition's scope and timeout, so it reads no more than the
/// command may and fails within the same time, and the prepare steps it names
/// (`execution.prepare`), so an upstream that reads a checkout runs no others. With
/// `granted`, a composing built-in's parts also get the environment variables it is
/// granted, since they run the toolchain it doesn't.
fn upstream_definition(definition: &Value, name: &str, entry: &Value, granted: bool) -> Result<Value> {
    let extractor = entry["extractor"]
        .as_str()
        .context("extractor.upstream entries name a built-in extractor")?;
    let renderer = projections_extractor_catalog::renderer(extractor)
        .with_context(|| format!("No built-in extractor is registered for {extractor}"))?;
    let mut upstream = json!({
        "id": format!("{}.{name}", definition["id"].as_str().unwrap_or_default()),
        "extractor": extractor,
        "renderer": renderer,
    });
    if let Some(inputs) = entry.get("inputs") {
        upstream["inputs"] = inputs.clone();
    }
    let mut execution = Map::new();
    // The downstream definition's size limits, and the prepare steps it selects, hold its upstream extractions too.
    let shared = ["scope", "buildOutputs", "timeoutMs", "maxOutputBytes", "maxEntities", "prepare"];
    for key in shared.iter().chain(granted.then_some(&"environment")) {
        if let Some(value) = definition["execution"].get(*key) {
            execution.insert((*key).to_owned(), value.clone());
        }
    }
    if !execution.is_empty() {
        upstream["execution"] = Value::Object(execution);
    }
    Ok(upstream)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_upstream_built_in_runs_with_its_own_inputs_and_the_downstream_scope_timeout_limits_and_prepare_steps() {
        let definition = json!({
            "id": "topology", "renderer": "graph",
            "extractor": {"command": ["node", "x.mjs"]},
            "execution": {"scope": ["crates"], "timeoutMs": 60000, "network": true, "environment": ["HOME"],
                "maxOutputBytes": 100_000_000, "maxEntities": 120_000, "prepare": ["install"]},
        });
        let upstream = upstream_definition(
            &definition,
            "crates",
            &json!({"extractor": "cargo-dependencies", "inputs": {"a": 1}}),
            false,
        )
        .unwrap();
        assert_eq!(
            upstream,
            json!({
                "id": "topology.crates", "extractor": "cargo-dependencies", "renderer": "dependencies",
                "inputs": {"a": 1},
                "execution": {"scope": ["crates"], "timeoutMs": 60000, "maxOutputBytes": 100_000_000, "maxEntities": 120_000,
                    "prepare": ["install"]},
            })
        );
        let bare = upstream_definition(&json!({"id": "t"}), "npm", &json!({"extractor": "workspace-dependencies"}), false).unwrap();
        assert!(bare.get("execution").is_none() && bare.get("inputs").is_none());
    }

    #[test]
    fn a_composing_built_ins_parts_also_get_its_granted_variables() {
        let definition = json!({
            "id": "features", "renderer": "architecture", "extractor": "dotnet-feature-model",
            "execution": {"timeoutMs": 300000, "environment": ["HOME", "NUGET_PACKAGES"]},
        });
        let part = upstream_definition(
            &definition,
            "code-1",
            &json!({"extractor": "dotnet-code-model", "inputs": {"project": "Web/Web.csproj"}}),
            true,
        )
        .unwrap();
        assert_eq!(part["id"], "features.code-1");
        assert_eq!(part["execution"], json!({"timeoutMs": 300000, "environment": ["HOME", "NUGET_PACKAGES"]}));
    }
}
