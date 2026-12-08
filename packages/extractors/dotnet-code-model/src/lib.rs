//! A C# project's own types and members and how they use each other, read from the
//! compilation the project's own build replays.
//!
//! Shares the .NET helper in `../dotnet-support`.

use anyhow::{Result, ensure};
use projections_extractor_dotnet_support::Contract;
use projections_extractor_sdk::{Context, Descriptor, Trust, array};
use serde_json::{Value, json};

pub const ID: &str = "dotnet-code-model";

const CONTRACT: Contract = Contract {
    id: ID,
    schema: "architecture/v0",
    composition: false,
    validate,
};

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: ".NET code model",
        description: "A C# project's types, members, calls, reads, writes and assignments",
        schema: "architecture/v0",
        renderer: "architecture",
        trust: Trust::WhenExecutingTools,
        access: projections_extractor_sdk::Access::Checkout,
        determinism: projections_extractor_sdk::Determinism::Environmental,
        inputs: json!({
            "project": "Project path to compile",
            "dotnet": "The dotnet executable path, not a shell command; default dotnet on PATH",
            "snapshot": "Pre-exported code model",
            "framework": "Target framework",
            "configuration": "Build configuration; default Release",
            "runtime": "Runtime identifier to build with; default the project's own",
        }),
        template_inputs: Some(json!({"project":"src/App/App.csproj"})),
        template_execution: Some(json!({"environment": ["HOME", "USERPROFILE", "DOTNET_ROOT", "NUGET_PACKAGES"]})),
        detects: &["**/*.csproj"],
    }
}

/// The files whose changes may change what it shows, given `inputs`: the project's C# sources and project files
/// ([`projections_extractor_sdk::relevance`]). Soft: they never limit what it reads.
pub fn relevance(inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    let directory = path(inputs, "project").map_or_else(|| ".".to_owned(), |project| parent(&project));
    let mut hints = under(&directory, &["**/*.cs", "**/*.csproj"]);
    hints.extend(under(".", &["**/Directory.Build.props", "**/Directory.Packages.props"]));
    hints
}

pub fn requires_trust(inputs: &Value) -> bool {
    projections_extractor_dotnet_support::requires_trust(inputs)
}

/// The vocabulary every extraction declares, defined in `docs/models/code-model.md`.
pub const VOCABULARY: &str = "code-model/v0";

pub fn collect(cx: &Context) -> Result<Value> {
    let mut extraction = projections_extractor_dotnet_support::collect(cx, &CONTRACT)?;
    extraction["vocabularies"] = json!([VOCABULARY]);
    Ok(extraction)
}

fn validate(value: &Value) -> Result<()> {
    for node in array(&value["entities"], "entities")? {
        ensure!(
            matches!(node["kind"].as_str(), Some("type" | "member" | "sql" | "external")),
            "Every .NET code model entity is a type, a member, a SQL statement or an external call"
        );
    }
    Ok(())
}
