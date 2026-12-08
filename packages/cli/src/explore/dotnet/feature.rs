//! The one `dotnet-feature-model` proposal: a model joining the repository's C# projects, contexts and applications.

use super::{harness, project_above, project_beside};
use serde_json::{Value, json};

/// One `dotnet-feature-model` candidate joining the whole repository: every C# project but tests, harnesses and
/// benchmarks, every `DbContext` file with its project, and every application (a `Program.cs` or `Startup.cs` beside
/// exactly one `.csproj`).
pub(super) fn candidates(descriptor: &Value, files: &[String], authored: &[&Value]) -> Vec<Value> {
    let projects: Vec<&String> = files.iter().filter(|file| file.ends_with(".csproj") && !harness(file)).collect();
    if projects.is_empty() {
        return Vec::new();
    }
    let contexts: Vec<Value> = files
        .iter()
        .filter(|file| file.ends_with("DbContext.cs"))
        .filter_map(|file| {
            let project = project_above(file, files).filter(|project| !harness(project))?;
            let name = file.rsplit('/').next().unwrap_or(file);
            Some(json!({"project": project, "context": name.strip_suffix(".cs").unwrap_or(name)}))
        })
        .collect();
    let mut applications: Vec<&String> = files
        .iter()
        .filter(|file| matches!(file.rsplit('/').next(), Some("Program.cs" | "Startup.cs")))
        .filter_map(|file| project_beside(file, files))
        .filter(|project| !harness(project))
        .collect();
    applications.dedup();
    let id = descriptor["id"].as_str().unwrap_or_default();
    let mut definition = descriptor["template"].clone();
    definition["inputs"] = json!({"projects": projects, "contexts": contexts, "applications": applications});
    let adopted = authored
        .iter()
        .find(|item| item["id"] == id || item["extractor"] == id)
        .and_then(|item| item["id"].as_str());
    let basis = json!({"pattern": "**/*.csproj", "count": projects.len(), "examples": projects.iter().take(3).collect::<Vec<_>>()});
    vec![super::super::candidate(descriptor, id, basis, adopted, definition)]
}

#[cfg(test)]
mod tests {
    use super::super::tests::descriptor;
    use super::*;

    #[test]
    fn the_feature_model_joins_every_project_but_tests_each_context_and_each_application() {
        let files: Vec<String> = [
            "src/Web/Web.csproj",
            "src/Web/Program.cs",
            "src/Web/Data/WebDbContext.cs",
            "src/Lib/Lib.csproj",
            "test/Web.Tests/Web.Tests.csproj",
            "test/Web.Tests/Program.cs",
        ]
        .map(str::to_owned)
        .to_vec();
        let feature = candidates(&descriptor("dotnet-feature-model"), &files, &[]);
        assert_eq!(
            feature[0]["definition"]["inputs"],
            serde_json::json!({
                "projects": ["src/Web/Web.csproj", "src/Lib/Lib.csproj"],
                "contexts": [{"project": "src/Web/Web.csproj", "context": "WebDbContext"}],
                "applications": ["src/Web/Web.csproj"],
            })
        );
    }
}
