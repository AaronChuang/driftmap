//! A repository's first open: when it defines no projections, Driftmap writes its own two to `.projections/` (the
//! architecture diagrams and the feature slices of one feature model) and keeps them out of Git through the
//! repository's `info/exclude`, so the repository's files and history stay as they were.

use std::path::Path;
use std::process::Command;

use serde_json::{Value, json};
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

use crate::environment;
use crate::language::{self, text};

/// Where the CLI reads definitions from, relative to the repository's root.
const DEFINITION_DIRECTORIES: [&str; 2] = [".github/projections", ".projections"];

/// Writes Driftmap's projections when the repository at `root` defines none, telling `status` what it is doing.
pub async fn ensure_definitions(app: &AppHandle, root: &Path, status: impl Fn(&str)) -> Result<(), String> {
    if DEFINITION_DIRECTORIES.iter().any(|directory| root.join(directory).is_dir()) {
        return Ok(());
    }
    status(text("正在尋找 C#、TypeScript、Java、Python 與 Go 專案…", "Looking for C#, TypeScript, Java, Python and Go projects…"));
    let dotnet = dotnet_parts(app, root).await?;
    let files = repository_files(root)?;
    let typescript = typescript_projects(&files);
    let java = roots(&files, JAVA_BUILDS);
    let python = roots(&files, PYTHON_BUILDS);
    let go = roots(&files, GO_BUILDS);
    let mut inputs = json!({});
    if let Some(dotnet) = dotnet {
        inputs["dotnet"] = dotnet;
    }
    if !typescript.is_empty() {
        inputs["typescript"] = json!({"projects": typescript});
    }
    if !java.is_empty() {
        inputs["java"] = json!({"roots": java});
    }
    if !python.is_empty() {
        inputs["python"] = json!({"roots": python});
    }
    if !go.is_empty() {
        inputs["go"] = json!({"roots": go});
    }
    if inputs.as_object().is_some_and(serde_json::Map::is_empty) {
        return Err(text(
            "這個 repository 裡找不到 C# 專案（.csproj）、TypeScript 程式（tsconfig.json）、Java 專案（pom.xml、build.gradle）、Python 專案（pyproject.toml、setup.py）或 Go 模組（go.mod）。",
            "Driftmap found no C# project (.csproj), TypeScript program (tsconfig.json), Java project (pom.xml, build.gradle), Python project (pyproject.toml, setup.py) or Go module (go.mod) in this repository.",
        )
        .into());
    }
    status(text("正在寫入專案的 projections…", "Writing the repository's projections…"));
    let directory = root.join(".projections");
    std::fs::create_dir_all(&directory).map_err(|error| format!("{} could not be created: {error}", directory.display()))?;
    for (id, title, renderer) in [
        ("architecture", text("架構", "Architecture"), "archify"),
        ("feature-slices", text("功能切片", "Feature slices"), "feature-slice"),
    ] {
        let path = directory.join(format!("{id}.json"));
        let content = serde_json::to_string_pretty(&definition(id, title, renderer, &inputs)).expect("a definition is JSON");
        std::fs::write(&path, content + "\n").map_err(|error| format!("{} could not be written: {error}", path.display()))?;
    }
    exclude(root, ".projections/")
}

/// The projection to show first: the first one the repository defines that draws architecture diagrams (Driftmap's
/// own, when it wrote them). `None` leaves the choice to the viewer, which shows nothing until one is chosen when the
/// repository defines several.
pub fn review_projection(root: &Path) -> Option<String> {
    let mut files: Vec<_> = DEFINITION_DIRECTORIES
        .iter()
        .filter_map(|directory| std::fs::read_dir(root.join(directory)).ok())
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "json"))
        .collect();
    files.sort();
    files.iter().find_map(|path| {
        let definition: Value = serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
        (definition["renderer"] == "archify").then(|| definition["id"].as_str().map(str::to_owned))?
    })
}

/// One feature-model definition drawn by `renderer`.
fn definition(id: &str, title: &str, renderer: &str, inputs: &Value) -> Value {
    json!({
        "id": id,
        "title": title,
        "extractor": "feature-model",
        "renderer": renderer,
        "execution": {
            "environment": ["HOME", "USERPROFILE", "DOTNET_ROOT", "NUGET_PACKAGES"],
            "timeoutMs": 300000,
        },
        "inputs": inputs,
    })
}

/// The .NET part of the feature model, as the CLI's own `dotnet-feature-model` candidate names it: the repository's
/// projects, `DbContext`s and applications; `None` when the repository has no .NET project.
async fn dotnet_parts(app: &AppHandle, root: &Path) -> Result<Option<Value>, String> {
    let output = app
        .shell()
        .sidecar("projections")
        .map_err(|error| error.to_string())?
        .args(["explore", "--list", "--json"])
        .current_dir(root)
        .envs(environment::login())
        .output()
        .await
        .map_err(|error| {
            if language::chinese() {
                format!("projections CLI 無法執行：{error}")
            } else {
                format!("The projections CLI could not run: {error}")
            }
        })?;
    if !output.status.success() {
        let reason = String::from_utf8_lossy(&output.stderr);
        return Err(if language::chinese() {
            format!("projections CLI 無法列出這個專案可畫的內容：\n{}", reason.trim())
        } else {
            format!("The projections CLI could not list this repository's candidates:\n{}", reason.trim())
        });
    }
    let listed: Value = serde_json::from_slice(&output.stdout).map_err(|error| format!("The candidates are not JSON: {error}"))?;
    Ok(listed["candidates"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|candidate| candidate["extractor"] == "dotnet-feature-model")
        .map(|candidate| candidate["definition"]["inputs"].clone()))
}

/// The files Git tracks or would track in the repository (not those it ignores), relative to its root.
fn repository_files(root: &Path) -> Result<Vec<String>, String> {
    let output = Command::new("git")
        .args(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
        .current_dir(root)
        .envs(environment::login())
        .output()
        .map_err(|error| format!("Git could not list the repository's files: {error}"))?;
    if !output.status.success() {
        return Err(format!("Git could not list the repository's files: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .split('\0')
        .filter(|file| !file.is_empty())
        .map(str::to_owned)
        .collect())
}

/// The TypeScript programs to model: each application's `tsconfig.app.json` (an Angular application's, say), else
/// the `tsconfig.json` beside each `package.json`. Dependencies' and build output's are left out.
fn typescript_projects(files: &[String]) -> Vec<String> {
    let kept = |file: &&String| !file.split('/').any(|part| matches!(part, "node_modules" | "dist" | "build"));
    let applications: Vec<String> = files.iter().filter(kept).filter(|file| name(file) == "tsconfig.app.json").cloned().collect();
    if !applications.is_empty() {
        return applications;
    }
    files
        .iter()
        .filter(kept)
        .filter(|file| name(file) == "tsconfig.json")
        .filter(|file| files.contains(&format!("{}package.json", directory(file))))
        .cloned()
        .collect()
}

/// The build files that mark a Java or Kotlin project: Maven's and Gradle's.
const JAVA_BUILDS: &[&str] = &["pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"];

/// The file that marks a Go module.
const GO_BUILDS: &[&str] = &["go.mod"];

/// The files that mark a Python project.
const PYTHON_BUILDS: &[&str] = &["pyproject.toml", "setup.py", "setup.cfg"];

/// The outermost projects: each directory with one of `builds` that no other such directory holds, `.` for the
/// repository's root. A project's modules are read with it.
fn roots(files: &[String], builds: &[&str]) -> Vec<String> {
    let builds: Vec<&str> = files
        .iter()
        .filter(|file| builds.contains(&name(file)))
        .map(|file| directory(file))
        .collect();
    let mut roots: Vec<String> = builds
        .iter()
        .filter(|dir| !builds.iter().any(|other| other != *dir && dir.starts_with(other)))
        .map(|dir| if dir.is_empty() { ".".to_owned() } else { dir.trim_end_matches('/').to_owned() })
        .collect();
    roots.sort();
    roots.dedup();
    roots
}

fn name(file: &str) -> &str {
    file.rsplit('/').next().unwrap_or(file)
}

/// The directory of a repository path, with its trailing `/`; empty at the root.
fn directory(file: &str) -> &str {
    file.rfind('/').map_or("", |at| &file[..=at])
}

/// Adds `pattern` to the repository's `info/exclude`, unless a line there already is it.
fn exclude(root: &Path, pattern: &str) -> Result<(), String> {
    let output = Command::new("git")
        .args(["rev-parse", "--git-path", "info/exclude"])
        .current_dir(root)
        .envs(environment::login())
        .output()
        .map_err(|error| format!("Git could not run: {error}"))?;
    let path = root.join(String::from_utf8_lossy(&output.stdout).trim());
    let text = std::fs::read_to_string(&path).unwrap_or_default();
    if text.lines().any(|line| line.trim() == pattern) {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("{} could not be created: {error}", parent.display()))?;
    }
    let separator = if text.is_empty() || text.ends_with('\n') { "" } else { "\n" };
    std::fs::write(&path, format!("{text}{separator}{pattern}\n")).map_err(|error| format!("{} could not be written: {error}", path.display()))
}

#[cfg(test)]
mod tests {

    use super::*;

    fn files(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|path| (*path).to_owned()).collect()
    }

    #[test]
    fn applications_are_modeled_before_packages() {
        let listed = files(&["web/tsconfig.app.json", "web/tsconfig.json", "web/package.json", "node_modules/x/tsconfig.app.json"]);
        assert_eq!(typescript_projects(&listed), ["web/tsconfig.app.json"]);
    }

    #[test]
    fn without_applications_each_packages_tsconfig_is_modeled() {
        let listed = files(&["package.json", "tsconfig.json", "tools/tsconfig.json", "api/package.json", "api/tsconfig.json"]);
        assert_eq!(typescript_projects(&listed), ["tsconfig.json", "api/tsconfig.json"]);
    }

    #[test]
    fn projects_are_read_from_their_outermost_build_files() {
        assert_eq!(roots(&files(&["pom.xml", "orders/pom.xml", "billing/build.gradle.kts"]), JAVA_BUILDS), ["."]);
        assert_eq!(roots(&files(&["orders/pom.xml", "orders/api/pom.xml", "billing/build.gradle"]), JAVA_BUILDS), ["billing", "orders"]);
        assert!(roots(&files(&["web/package.json"]), JAVA_BUILDS).is_empty());
        assert_eq!(roots(&files(&["backend/pyproject.toml", "backend/app/main.py"]), PYTHON_BUILDS), ["backend"]);
        assert_eq!(roots(&files(&["go.mod", "tools/go.mod"]), GO_BUILDS), ["."]);
    }
}
