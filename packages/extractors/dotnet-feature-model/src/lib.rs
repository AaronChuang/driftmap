//! One revision's .NET features joined into a single model: every C# project's code
//! model, its EF Core columns and its DI container, so a flow can be followed from an
//! entry point, through the implementations the container picks, to the columns it
//! writes.
//!
//! A shortcut for [`feature-model`](../feature-model/README.md) with only a `dotnet`
//! group: its inputs are that group's, and the joining is the same.

use anyhow::Result;
use projections_extractor_feature_model as feature_model;
use projections_extractor_sdk::{Access, Context, Descriptor, Determinism, Trust};
use serde_json::{Value, json};

pub const ID: &str = "dotnet-feature-model";

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: ".NET feature model",
        description: "C# code models, EF Core columns and DI implementations joined, to follow a flow from entry point to column",
        schema: "architecture/v0",
        renderer: "feature-slice",
        trust: Trust::WhenExecutingTools,
        access: Access::Checkout,
        determinism: Determinism::Environmental,
        inputs: json!({
            "projects": "C# projects whose code models are joined",
            "contexts": "EF Core contexts, each {project, context}, whose columns are joined",
            "applications": "Application projects whose DI containers resolve interface calls",
            "dotnet": "The dotnet executable path, not a shell command; default dotnet on PATH",
            "configuration": "Build configuration; default Release",
            "runtime": "Runtime identifier to build with",
            "framework": "Target framework",
        }),
        template_inputs: Some(json!({"projects": ["src/App/App.csproj"]})),
        template_execution: Some(json!({"timeoutMs": 300000, "environment": ["HOME", "USERPROFILE", "DOTNET_ROOT", "NUGET_PACKAGES"]})),
        detects: &["**/*.csproj"],
    }
}

/// Joining runs nothing itself, but every part it joins runs the projects' builds.
/// The files whose changes may change what it shows: the C# sources and project files of the projects it joins
/// ([`projections_extractor_sdk::relevance`]). Soft: they never limit what it reads.
pub fn relevance(inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    let projects: Vec<String> = inputs["projects"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(parent)
        .collect();
    let mut hints: Vec<String> = if projects.is_empty() {
        under(".", &["**/*.cs", "**/*.csproj"])
    } else {
        projects
            .iter()
            .flat_map(|directory| under(directory, &["**/*.cs", "**/*.csproj"]))
            .collect()
    };
    hints.extend(under(".", &["**/Directory.Build.props", "**/Directory.Packages.props"]));
    hints
}

pub fn requires_trust(_inputs: &Value) -> bool {
    true
}

/// The built-in extractions this one joins, named as `feature-model` names a `dotnet`
/// group's parts (`dotnet-code-1`, …).
pub fn upstream(inputs: &Value) -> Vec<(String, Value)> {
    feature_model::upstream(&group(inputs))
}

pub fn collect(cx: &Context) -> Result<Value> {
    feature_model::join(cx, &group(&cx.definition()["inputs"]))
}

fn group(inputs: &Value) -> Value {
    json!({"dotnet": inputs})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn its_inputs_are_the_dotnet_group_of_a_feature_model() {
        let inputs = json!({"projects": ["Web/Web.csproj"], "contexts": [{"project": "Web/Web.csproj", "context": "WebDbContext"}]});
        let names: Vec<_> = upstream(&inputs).into_iter().map(|(name, _)| name).collect();
        assert_eq!(names, ["dotnet-code-1", "dotnet-schema-1"]);
    }
}
