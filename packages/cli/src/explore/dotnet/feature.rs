//! The one `dotnet-feature-model` proposal: a model joining the repository's C# projects, contexts and applications.

use super::{harness, project_above, project_beside};
use serde_json::{Value, json};
use std::path::Path;

/// One `dotnet-feature-model` candidate joining the whole repository: every C# project but tests, harnesses,
/// benchmarks and those under a dot directory (`.claude`, `.github`: tooling, not the application), every `DbContext`
/// file with the project `dotnet ef` would extract it from, and every application (a `Program.cs` or `Startup.cs` beside
/// exactly one `.csproj`).
pub(super) fn candidates(root: &Path, descriptor: &Value, files: &[String], authored: &[&Value]) -> Vec<Value> {
    let files: Vec<String> = files.iter().filter(|file| !tooling(file)).cloned().collect();
    let files = files.as_slice();
    let projects: Vec<&String> = files.iter().filter(|file| file.ends_with(".csproj") && !harness(file)).collect();
    if projects.is_empty() {
        return Vec::new();
    }
    let declared: Vec<(&str, &str)> = files
        .iter()
        .filter(|file| file.ends_with("DbContext.cs"))
        .filter_map(|file| {
            let library = project_above(file, files).filter(|project| !harness(project))?;
            let name = file.rsplit('/').next().unwrap_or(file);
            Some((library.as_str(), name.strip_suffix(".cs").unwrap_or(name)))
        })
        .collect();
    let contexts: Vec<Value> = super::contexts::projects_for(root, files, &declared)
        .into_iter()
        .zip(&declared)
        .map(|(project, (_, name))| json!({"project": project, "context": name}))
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

/// Whether `file` is under a directory whose name starts with a dot, where tools keep their own code.
fn tooling(file: &str) -> bool {
    file.split('/').rev().skip(1).any(|part| part.starts_with('.'))
}

#[cfg(test)]
mod tests {
    use super::super::tests::descriptor;
    use super::*;

    #[test]
    fn the_feature_model_joins_every_project_but_tests_and_tools_each_context_and_each_application() {
        let web = r#"<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup><ProjectReference Include="../Db/Db.csproj" /></ItemGroup></Project>"#;
        let library = r#"<Project Sdk="Microsoft.NET.Sdk"></Project>"#;
        let tool = r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType></PropertyGroup></Project>"#;
        let (root, files) = super::super::tests::repository(&[
            ("src/Web/Web.csproj", web),
            ("src/Web/Program.cs", ""),
            ("src/Db/Db.csproj", library),
            ("src/Db/ShopDbContext.cs", ""),
            ("test/Web.Tests/Web.Tests.csproj", tool),
            ("test/Web.Tests/Program.cs", ""),
            (".claude/skills/redo/Redo/Redo.csproj", tool),
            (".claude/skills/redo/Redo/Program.cs", ""),
        ]);
        let feature = candidates(root.path(), &descriptor("dotnet-feature-model"), &files, &[]);
        assert_eq!(
            feature[0]["definition"]["inputs"],
            serde_json::json!({
                "projects": ["src/Web/Web.csproj", "src/Db/Db.csproj"],
                // Built through the application that registers it, as `dotnet ef` would.
                "contexts": [{"project": "src/Web/Web.csproj", "context": "ShopDbContext"}],
                "applications": ["src/Web/Web.csproj"],
            })
        );
        assert!(tooling(".claude/skills/redo/Redo/Redo.csproj"));
        assert!(!tooling("src/.Web.csproj"));
    }
}
