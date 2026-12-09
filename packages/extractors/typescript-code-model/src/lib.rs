//! A TypeScript project's own classes and members and how they use each other
//! (`code-model/v0`, see `docs/models/code-model.md`), with Angular's template
//! events and lifecycle hooks as the members flows start from.
//!
//! Runs in the Node helper shipped with Projections (`../typescript-support`),
//! using the repository's own TypeScript compiler's checker; nothing is run.

use anyhow::Result;
use projections_extractor_sdk::{Context, Descriptor, Trust};
use serde_json::{Value, json};

pub const ID: &str = "typescript-code-model";

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: "TypeScript code model",
        description: "A TypeScript project's classes, members, calls, reads, writes, assignments and HTTP requests",
        schema: "architecture/v0",
        renderer: "architecture",
        trust: Trust::None,
        access: projections_extractor_sdk::Access::Checkout,
        determinism: projections_extractor_sdk::Determinism::Environmental,
        inputs: json!({"tsconfig": "The tsconfig whose program is modeled, such as an Angular application's tsconfig.app.json"}),
        template_inputs: Some(json!({"tsconfig": "tsconfig.app.json"})),
        template_execution: Some(json!({"timeoutMs": 180000})),
        detects: &[],
    }
}

/// The files whose changes may change what it shows, given `inputs`: the sources and templates beside its tsconfig
/// ([`projections_extractor_sdk::relevance`]). Soft: they never limit what it reads.
pub fn relevance(inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    let directory = path(inputs, "tsconfig").map_or_else(|| ".".to_owned(), |tsconfig| parent(&tsconfig));
    under(
        &directory,
        &[
            "**/*.ts",
            "**/*.tsx",
            "**/*.vue",
            "**/*.html",
            "**/tsconfig*.json",
            "**/package.json",
        ],
    )
}

pub fn requires_trust(_inputs: &Value) -> bool {
    false
}

pub fn collect(cx: &Context) -> Result<Value> {
    match projections_extractor_typescript_support::present_inputs(cx)? {
        Some(request) => projections_extractor_typescript_support::node_helper_with(cx, &request),
        // A revision without the declared configuration (before it was added) has no code.
        None => {
            let mut extraction =
                projections_extractor_sdk::extraction("architecture/v0", vec![], vec![], Some(json!({"ecosystem": "typescript"})));
            extraction["vocabularies"] = json!(["code-model/v0"]);
            Ok(extraction)
        }
    }
}
