//! One revision's features joined into a single model, across languages: each language's
//! code models, database schemas and DI containers, so a flow can be followed from an entry
//! point, through the implementations a container picks, to the columns it writes or the
//! services it calls. The vocabulary is `code-model/v0` (`docs/models/code-model.md`).
//!
//! The parts are ordinary built-in extractions the runner runs first, each with its own
//! timeout and cache (see [`upstream`]); this extractor only joins them. Each language's
//! inputs are a group (`dotnet`, …) that its module expands into parts. The services the repository deploys (Compose
//! files, Kubernetes manifests) are read from the checkout itself.

mod compact;
mod deployment;
mod dotnet;
mod finish;
mod grpc;
mod java;
mod migrations;
mod parts;
mod requests;
mod typescript;

use anyhow::{Context as _, Result};
use projections_extractor_sdk::{Access, Context, Descriptor, Determinism, Trust};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const ID: &str = "feature-model";

/// How many entities a joined model may have before it drops its own members no flow passes through, to stay within
/// the extraction limit of 10,000 entities with room for the rest.
const KEEP_EVERY_MEMBER_UP_TO: usize = 8_000;

/// The vocabulary every extraction declares.
pub const VOCABULARY: &str = "code-model/v0";

/// The input groups this extractor reads, one per language.
const LANGUAGES: [&str; 5] = ["dotnet", "typescript", "java", "python", "go"];

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: "Feature model",
        description: "Code models, database columns and DI implementations of each language joined, to follow a flow from entry point to column",
        schema: "architecture/v0",
        renderer: "archify",
        trust: Trust::WhenExecutingTools,
        access: Access::Checkout,
        determinism: Determinism::Environmental,
        inputs: json!({
            "dotnet": "The .NET parts: {projects, contexts, applications, dotnet, configuration, runtime, framework}, as dotnet-feature-model takes them",
            "typescript": "The TypeScript parts: {projects}, the tsconfig of each program modeled, such as an Angular application's tsconfig.app.json",
            "java": "The Java and Kotlin parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
            "python": "The Python parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
            "go": "The Go parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
        }),
        template_inputs: Some(json!({"dotnet": {"projects": ["src/App/App.csproj"]}})),
        template_execution: Some(json!({"timeoutMs": 300000, "environment": ["HOME", "USERPROFILE", "DOTNET_ROOT", "NUGET_PACKAGES"]})),
        detects: &[],
    }
}

/// Joining runs nothing itself, but every part it joins runs the projects' builds.
/// The files whose changes may change what it shows: the sources its parts read, in any of the languages it joins
/// ([`projections_extractor_sdk::relevance`]). Soft: they never limit what it reads.
pub fn relevance(_inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    under(
        ".",
        &[
            "**/*.cs",
            "**/*.csproj",
            "**/*.ts",
            "**/*.tsx",
            "**/*.vue",
            "**/*.html",
            "**/tsconfig*.json",
            "**/*.java",
            "**/*.kt",
            "**/*.py",
            "**/*.go",
            "**/*.yml",
            "**/*.yaml",
            "**/Dockerfile*",
            "**/*.proto",
            "**/*.sql",
        ],
    )
}

pub fn requires_trust(_inputs: &Value) -> bool {
    true
}

/// The built-in extractions this one joins, named for the request's `upstream`: each
/// language group's parts, prefixed with the language (`dotnet-code-1`).
pub fn upstream(inputs: &Value) -> Vec<(String, Value)> {
    let mut parts = Vec::new();
    for language in LANGUAGES {
        let group = &inputs[language];
        if group.is_null() {
            continue;
        }
        let expanded = match language {
            "dotnet" => dotnet::parts(group),
            "typescript" => typescript::parts(group),
            "java" | "python" | "go" => java::parts(group, language),
            _ => Vec::new(),
        };
        parts.extend(expanded.into_iter().map(|(name, part)| (format!("{language}-{name}"), part)));
    }
    parts
}

pub(crate) fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

pub fn collect(cx: &Context) -> Result<Value> {
    join(cx, &cx.definition()["inputs"])
}

/// Joins the upstream extractions `inputs` names; a language's shortcut passes its own
/// inputs wrapped in its group.
pub fn join(cx: &Context, inputs: &Value) -> Result<Value> {
    let mut model = Model::default();
    let mut parts = Vec::new();
    let mut failed = Vec::new();
    for (name, entry) in upstream(inputs) {
        let part = cx
            .upstream(&name)
            .with_context(|| format!("The runner supplied no `{name}` extraction; {ID} joins its parts as upstream extractions"))?;
        // A part the runner couldn't extract is left out, and said so, so the others still show.
        if let Some(error) = part["failed"].as_str() {
            failed.push(json!({"name": name, "extractor": entry["extractor"], "inputs": entry["inputs"], "error": error}));
            continue;
        }
        match entry["extractor"].as_str() {
            Some("dotnet-code-model") => model.code(part, entry["inputs"]["project"].as_str().unwrap_or_default()),
            Some("typescript-code-model") => model.code(part, entry["inputs"]["tsconfig"].as_str().unwrap_or_default()),
            // Its types name their own project (the build file of the project holding them).
            Some("source-code-model") => model.code(part, ""),
            Some("efcore-schema") => model.schema(part, entry["inputs"]["context"].as_str()),
            Some("dotnet-di") => model.services(part, entry["inputs"]["project"].as_str().unwrap_or_default()),
            _ => {}
        }
        parts.push(json!({"name": name, "extractor": entry["extractor"], "inputs": entry["inputs"]}));
    }
    let services = deployment::add(cx, &mut model);
    let rpc_calls = grpc::add(cx, &mut model);
    let migrated = migrations::add(cx, &mut model);
    let mut extraction = model.finish(parts);
    if services > 0 {
        extraction["metadata"]["services"] = json!(services);
    }
    if migrated > 0 {
        extraction["metadata"]["migratedTables"] = json!(migrated);
    }
    if rpc_calls > 0 {
        extraction["metadata"]["rpcCalls"] = json!(rpc_calls);
    }
    // The repository's features, whichever parts it has: present even where it has none yet.
    extraction["presence"] = json!("present");
    if !failed.is_empty() {
        extraction["metadata"]["failedParts"] = json!(failed);
    }
    Ok(extraction)
}

#[derive(Default)]
pub(crate) struct Model {
    entities: BTreeMap<String, Value>,
    relationships: BTreeMap<String, Value>,
    /// (service type, implementation type, lifetime, application) as DI type IDs.
    registrations: BTreeSet<(String, String, String, String)>,
}

impl Model {
    /// Adds an entity; a full entity replaces a referencing project's stub of it.
    fn entity(&mut self, entity: Value) {
        let Some(id) = entity["id"].as_str().map(str::to_owned) else {
            return;
        };
        let replace = match self.entities.get(&id) {
            None => true,
            Some(existing) => existing["data"]["stub"] == true && entity["data"]["stub"] != true,
        };
        if replace {
            self.entities.insert(id, entity);
        }
    }

    fn relationship(&mut self, relationship: Value) {
        if let Some(id) = relationship["id"].as_str() {
            self.relationships.entry(id.to_owned()).or_insert(relationship);
        }
    }

    fn link(&mut self, kind: &str, from: &str, to: &str, data: Value) {
        self.relationship(json!({
            "id": format!("{kind}:{from}->{to}"), "kind": kind, "from": from, "to": to,
            "data": data, "confidence": "authoritative",
        }));
    }
}

#[cfg(test)]
mod tests;
