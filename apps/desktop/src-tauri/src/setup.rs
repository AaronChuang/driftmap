//! A repository's first open: when it defines no projections, Driftmap writes its own to `.projections/`, in its own
//! folder (the architecture diagrams and feature slices of one feature model), and keeps it out of Git
//! through the repository's `info/exclude`, so the repository's files and history stay as they were. It notes which
//! version wrote them, and writes them again when another version opens the repository, so a fix to what they ask for
//! reaches repositories opened before it; what earlier versions wrote besides (flat files, the feature slices' own
//! projection) goes.

use std::path::Path;
use std::process::Command;

use serde_json::{Value, json};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_shell::ShellExt;

use crate::environment;
use crate::language::{self, text};
use crate::written;

/// The variables the extractors' toolchains get besides `PATH` and `SystemRoot`: the home directory, Windows' per-user
/// and machine-wide folders and temporary directory (where the .NET SDK, NuGet, Go and Gradle keep their state and
/// caches), and the toolchains' own settings.
const ENVIRONMENT: [&str; 14] = [
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramData",
    "ProgramFiles",
    "TEMP",
    "TMP",
    "DOTNET_ROOT",
    "DOTNET_CLI_HOME",
    "NUGET_PACKAGES",
    "GOPATH",
    "GOCACHE",
    "GOMODCACHE",
];

/// Where the CLI reads definitions from, relative to the repository's root.
const DEFINITION_DIRECTORIES: [&str; 2] = [".github/projections", ".projections"];

/// The directory Driftmap writes its definitions to, relative to the repository's root.
const OWN_DIRECTORY: &str = ".projections";

/// Writes Driftmap's projections when the repository at `root` defines none, or writes them again when another version
/// of Driftmap wrote them, telling `status` what it is doing. A repository's own definitions are left as they are.
pub async fn ensure_definitions(app: &AppHandle, root: &Path, status: impl Fn(&str)) -> Result<(), String> {
    if root.join(DEFINITION_DIRECTORIES[0]).is_dir() {
        return Ok(());
    }
    let directory = root.join(OWN_DIRECTORY);
    let version = app.package_info().version.to_string();
    if directory.is_dir() && !(written::by_driftmap(&directory) && written::version(&directory).as_deref() != Some(version.as_str())) {
        return Ok(());
    }
    write_definitions(app, root, &version, status).await
}

/// Writes Driftmap's projections again, for a repository whose `.projections/` Driftmap wrote; refuses one that holds
/// definitions of the repository's own.
pub async fn rewrite_definitions(app: &AppHandle, root: &Path, status: impl Fn(&str)) -> Result<(), String> {
    if root.join(DEFINITION_DIRECTORIES[0]).is_dir()
        || (root.join(OWN_DIRECTORY).is_dir() && !written::by_driftmap(&root.join(OWN_DIRECTORY)))
    {
        return Err(text(
            "這個專案有自己的 projection 定義，Driftmap 不會改動它們。",
            "This repository has projection definitions of its own, which Driftmap leaves as they are.",
        )
        .into());
    }
    let version = app.package_info().version.to_string();
    write_definitions(app, root, &version, status).await
}

/// Finds the repository's projects and writes Driftmap's definitions for them, noting `version` as their writer.
async fn write_definitions(app: &AppHandle, root: &Path, version: &str, status: impl Fn(&str)) -> Result<(), String> {
    status(text(
        "正在尋找 C#、TypeScript、Java、Python 與 Go 專案…",
        "Looking for C#, TypeScript, Java, Python and Go projects…",
    ));
    let dotnet = dotnet_parts(app, root).await?;
    let files = repository_files(root)?;
    let typescript = typescript_projects(&files);
    let java = roots(&files, JAVA_BUILDS);
    let python = roots(&files, PYTHON_BUILDS);
    let go = roots(&files, GO_BUILDS);
    let javascript = javascript_projects(root, &files);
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
    crate::choices::leave_out(&mut inputs, &crate::choices::skipped(root));
    if inputs.as_object().is_some_and(serde_json::Map::is_empty) {
        if !javascript.is_empty() {
            return Err(javascript_advice(&javascript, false));
        }
        return Err(text(
            "這個 repository 裡找不到 C# 專案（.csproj）、TypeScript 程式（tsconfig.json）、Java 專案（pom.xml、build.gradle）、Python 專案（pyproject.toml、setup.py）或 Go 模組（go.mod）。",
            "Driftmap found no C# project (.csproj), TypeScript program (tsconfig.json), Java project (pom.xml, build.gradle), Python project (pyproject.toml, setup.py) or Go module (go.mod) in this repository.",
        )
        .into());
    }
    status(text("正在寫入專案的 projections…", "Writing the repository's projections…"));
    let directory = root.join(OWN_DIRECTORY);
    std::fs::create_dir_all(&directory).map_err(|error| format!("{} could not be created: {error}", directory.display()))?;
    let id = "architecture";
    let path = written::definition_path(&directory, id);
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder).map_err(|error| format!("{} could not be created: {error}", folder.display()))?;
    }
    let content =
        serde_json::to_string_pretty(&definition(id, text("架構", "Architecture"), "archify", &inputs)).expect("a definition is JSON");
    std::fs::write(&path, content + "\n").map_err(|error| format!("{} could not be written: {error}", path.display()))?;
    written::remove_earlier(&directory)?;
    written::note(&directory, version)?;
    exclude(root, ".projections/")?;
    if !javascript.is_empty() {
        app.dialog()
            .message(javascript_advice(&javascript, true))
            .title("Driftmap")
            .kind(MessageDialogKind::Info)
            .show(|_| {});
    }
    Ok(())
}

/// The front ends written in JavaScript (React or Vue) that Driftmap can't model yet: each directory holding a
/// `package.json` that depends on React or Vue, no `tsconfig.json`, and `.js` or `.jsx` sources. The TypeScript
/// extractor reads them only through a tsconfig that allows JavaScript, with the `typescript` package installed.
fn javascript_projects(root: &Path, files: &[String]) -> Vec<String> {
    javascript_candidates(files)
        .into_iter()
        .filter(|directory| {
            let manifest = root.join(if directory == "." {
                "package.json".to_owned()
            } else {
                format!("{directory}/package.json")
            });
            std::fs::read_to_string(manifest)
                .ok()
                .and_then(|text| serde_json::from_str::<Value>(&text).ok())
                .is_some_and(|manifest| uses_ui_framework(&manifest))
        })
        .collect()
}

/// The directories with a `package.json`, `.js`, `.jsx` or `.mjs` sources, no TypeScript sources and no tsconfig of
/// their own (`tsconfig.json`, `tsconfig.build.json`, …), `.` for the repository's root; a source belongs to the
/// nearest `package.json` above it, and dependencies' and build output's are left out. A TypeScript package with a
/// JavaScript config file (`tailwind.config.js`) is not one.
fn javascript_candidates(files: &[String]) -> Vec<String> {
    let kept: Vec<&str> = files
        .iter()
        .map(String::as_str)
        .filter(|file| !file.split('/').any(|part| matches!(part, "node_modules" | "dist" | "build")))
        .collect();
    let packages: Vec<&str> = kept
        .iter()
        .filter(|file| name(file) == "package.json")
        .map(|file| directory(file))
        .collect();
    let owner = |file: &str| {
        packages
            .iter()
            .filter(|dir| file.starts_with(**dir))
            .max_by_key(|dir| dir.len())
            .copied()
    };
    let has = |dir: &str, extensions: &[&str]| {
        kept.iter()
            .any(|file| owner(file) == Some(dir) && extensions.iter().any(|extension| file.ends_with(extension)))
    };
    let mut candidates: Vec<String> = packages
        .iter()
        .filter(|dir| !kept.iter().any(|file| directory(file) == **dir && is_tsconfig(name(file))))
        .filter(|dir| has(dir, &[".js", ".jsx", ".mjs"]) && !has(dir, &[".ts", ".tsx", ".mts", ".cts"]))
        .map(|dir| {
            if dir.is_empty() {
                ".".to_owned()
            } else {
                dir.trim_end_matches('/').to_owned()
            }
        })
        .collect();
    candidates.sort();
    candidates
}

/// Whether `name` is a TypeScript project file: `tsconfig.json` or a variant such as `tsconfig.build.json`.
fn is_tsconfig(name: &str) -> bool {
    name.starts_with("tsconfig") && name.ends_with(".json")
}

/// Whether a `package.json` depends on React or Vue, in any of its dependency lists.
fn uses_ui_framework(manifest: &Value) -> bool {
    ["dependencies", "devDependencies", "peerDependencies"]
        .iter()
        .filter_map(|list| manifest[list].as_object())
        .any(|list| list.contains_key("react") || list.contains_key("vue"))
}

/// What to add so Driftmap can read the JavaScript front ends in `directories`; `drawn` when the rest of the repository
/// was set up without them, whose projections then have to be written again.
fn javascript_advice(directories: &[String], drawn: bool) -> String {
    let chinese = language::chinese();
    let places: Vec<String> = directories
        .iter()
        .map(|directory| match (directory.as_str(), chinese) {
            (".", true) => "專案根目錄".to_owned(),
            (".", false) => "the repository's root".to_owned(),
            (directory, true) => format!("{directory} 資料夾"),
            (directory, false) => format!("the {directory} folder"),
        })
        .collect();
    let places = places.join(if chinese { "、" } else { ", " });
    let tsconfig = r#"{
  "compilerOptions": {"allowJs": true, "checkJs": false, "jsx": "preserve", "target": "es2022", "module": "esnext", "moduleResolution": "bundler", "noEmit": true},
  "include": ["src"]
}"#;
    if chinese {
        let after = if drawn {
            "這次先畫出了其他部分。補好之後，刪掉專案裡的 .projections 資料夾再重新開啟，Driftmap 才會把前端一起畫進來。"
        } else {
            "補好之後重新開啟這個專案。"
        };
        format!(
            "{places}是 JavaScript 寫的前端（React 或 Vue）。Driftmap 透過 TypeScript 編譯器讀程式，純 JavaScript 專案要先補兩樣東西：\n\n1. 在{places}新增 tsconfig.json（原始碼不在 src 的話，把 include 改成實際的資料夾）：\n\n{tsconfig}\n\n2. 在{places}執行：npm install -D typescript@5\n\n{after}"
        )
    } else {
        let after = if drawn {
            "The rest of the repository is drawn for now. Once they are added, delete the repository's .projections folder and open it again so Driftmap draws the front end too."
        } else {
            "Then open the repository again."
        };
        format!(
            "{places} holds a front end written in JavaScript (React or Vue). Driftmap reads code through the TypeScript compiler, so a JavaScript project needs two things first:\n\n1. A tsconfig.json in {places} (change include if the sources are not under src):\n\n{tsconfig}\n\n2. In {places}, run: npm install -D typescript@5\n\n{after}"
        )
    }
}

/// The projection to show first (`first_shown`): Driftmap's architecture diagrams when it wrote them. `None` only when
/// the repository defines none, which leaves the viewer waiting for one.
pub fn review_projection(root: &Path) -> Option<String> {
    let mut files: Vec<_> = DEFINITION_DIRECTORIES
        .iter()
        .filter_map(|directory| std::fs::read_dir(root.join(directory)).ok())
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter_map(|path| written::definition_file(&path))
        .collect();
    files.sort();
    let definitions: Vec<Value> = files
        .iter()
        .filter_map(|path| serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok())
        .collect();
    first_shown(&definitions)
}

/// Of `definitions`, in their files' order, the first that draws architecture diagrams, else the first of any kind: a
/// repository with its own definitions, none of them Driftmap's, still opens on one of them rather than an empty page.
fn first_shown(definitions: &[Value]) -> Option<String> {
    let id = |definition: &Value| definition["id"].as_str().map(str::to_owned);
    definitions
        .iter()
        .filter(|definition| definition["renderer"] == "archify")
        .find_map(id)
        .or_else(|| definitions.iter().find_map(id))
}

/// How long a feature model may take, its parts included: a large repository's first extraction of a TypeScript program
/// can take longer than the five minutes a part runs for by default; later ones reuse the cache.
const FEATURE_MODEL_TIMEOUT_MS: u64 = 1_800_000;

/// One feature-model definition drawn by `renderer`.
fn definition(id: &str, title: &str, renderer: &str, inputs: &Value) -> Value {
    json!({
        "id": id,
        "title": title,
        "extractor": "feature-model",
        "renderer": renderer,
        "execution": {
            "environment": ENVIRONMENT,
            "timeoutMs": FEATURE_MODEL_TIMEOUT_MS,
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
            format!(
                "The projections CLI could not list this repository's candidates:\n{}",
                reason.trim()
            )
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
        return Err(format!(
            "Git could not list the repository's files: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .split('\0')
        .filter(|file| !file.is_empty())
        .map(str::to_owned)
        .collect())
}

/// The TypeScript programs to model: each application's `tsconfig.app.json` (an Angular application's, say), and the
/// `tsconfig.json` beside each `package.json` that holds no application, so every service of a repository with
/// several (a front end, a worker, …) is modeled. Dependencies' and build output's are left out.
fn typescript_projects(files: &[String]) -> Vec<String> {
    let kept = |file: &&String| !file.split('/').any(|part| matches!(part, "node_modules" | "dist" | "build"));
    let applications: Vec<&String> = files.iter().filter(kept).filter(|file| name(file) == "tsconfig.app.json").collect();
    let package = |file: &&String| {
        let folder = directory(file);
        name(file) == "tsconfig.json"
            && files.contains(&format!("{folder}package.json"))
            && !applications.iter().any(|application| application.starts_with(folder))
    };
    files
        .iter()
        .filter(kept)
        .filter(|file| applications.contains(file) || package(file))
        .cloned()
        .collect()
}

/// The build files that mark a Java or Kotlin project: Maven's and Gradle's.
const JAVA_BUILDS: &[&str] = &[
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "settings.gradle.kts",
];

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
        .map(|dir| {
            if dir.is_empty() {
                ".".to_owned()
            } else {
                dir.trim_end_matches('/').to_owned()
            }
        })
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
    std::fs::write(&path, format!("{text}{separator}{pattern}\n"))
        .map_err(|error| format!("{} could not be written: {error}", path.display()))
}

#[cfg(test)]
mod tests {

    use super::*;

    fn files(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|path| (*path).to_owned()).collect()
    }

    #[test]
    fn applications_and_the_packages_holding_none_are_modeled() {
        let listed = files(&[
            "package.json",
            "tsconfig.json",
            "web/tsconfig.app.json",
            "web/tsconfig.json",
            "web/package.json",
            "worker/package.json",
            "worker/tsconfig.json",
            "node_modules/x/tsconfig.app.json",
        ]);
        assert_eq!(typescript_projects(&listed), ["web/tsconfig.app.json", "worker/tsconfig.json"]);
    }

    #[test]
    fn without_applications_each_packages_tsconfig_is_modeled() {
        let listed = files(&[
            "package.json",
            "tsconfig.json",
            "tools/tsconfig.json",
            "api/package.json",
            "api/tsconfig.json",
        ]);
        assert_eq!(typescript_projects(&listed), ["tsconfig.json", "api/tsconfig.json"]);
    }

    #[test]
    fn javascript_front_ends_are_packages_with_javascript_sources_and_no_tsconfig() {
        let listed = files(&[
            "package.json",
            "src/App.jsx",
            "web/package.json",
            "web/tsconfig.json",
            "web/src/main.ts",
            "tools/package.json",
            "tools/README.md",
            "node_modules/react/package.json",
            "node_modules/react/index.js",
        ]);
        assert_eq!(javascript_candidates(&listed), ["."]);
        assert_eq!(
            javascript_candidates(&files(&["client/package.json", "client/src/index.js"])),
            ["client"]
        );
        // A TypeScript package in a workspace, typed through the root's tsconfig, with a JavaScript config file.
        let workspace = files(&[
            "package.json",
            "tsconfig.json",
            "tsconfig.app.json",
            "packages/viewer/package.json",
            "packages/viewer/tsconfig.build.json",
            "packages/viewer/index.ts",
            "packages/viewer/tailwind.config.js",
            "packages/plain/package.json",
            "packages/plain/index.ts",
            "packages/plain/vite.config.js",
        ]);
        assert!(javascript_candidates(&workspace).is_empty());
    }

    #[test]
    fn a_front_end_depends_on_react_or_vue() {
        assert!(uses_ui_framework(
            &json!({"dependencies": {"react": "^18.2.0", "react-dom": "^18.2.0"}})
        ));
        assert!(uses_ui_framework(&json!({"devDependencies": {"vue": "^3.4.0"}})));
        assert!(!uses_ui_framework(&json!({"dependencies": {"express": "^4.19.0"}})));
        assert!(!uses_ui_framework(&json!({"name": "tool"})));
    }

    #[test]
    fn the_architecture_diagrams_are_shown_first_and_otherwise_the_first_definition() {
        let graph = json!({"id": "services", "renderer": "graph"});
        let archify = json!({"id": "architecture", "renderer": "archify"});
        assert_eq!(first_shown(&[graph.clone(), archify]).as_deref(), Some("architecture"));
        assert_eq!(
            first_shown(&[graph, json!({"id": "schema", "renderer": "erd"})]).as_deref(),
            Some("services")
        );
        assert_eq!(first_shown(&[]), None);
    }

    #[test]
    fn projects_are_read_from_their_outermost_build_files() {
        assert_eq!(
            roots(&files(&["pom.xml", "orders/pom.xml", "billing/build.gradle.kts"]), JAVA_BUILDS),
            ["."]
        );
        assert_eq!(
            roots(
                &files(&["orders/pom.xml", "orders/api/pom.xml", "billing/build.gradle"]),
                JAVA_BUILDS
            ),
            ["billing", "orders"]
        );
        assert!(roots(&files(&["web/package.json"]), JAVA_BUILDS).is_empty());
        assert_eq!(
            roots(&files(&["backend/pyproject.toml", "backend/app/main.py"]), PYTHON_BUILDS),
            ["backend"]
        );
        assert_eq!(roots(&files(&["go.mod", "tools/go.mod"]), GO_BUILDS), ["."]);
    }

    #[test]
    fn the_projection_shown_first_is_found_in_either_layout() {
        let root = std::env::temp_dir().join(format!("driftmap-review-{}", std::process::id()));
        let own = root.join(OWN_DIRECTORY);
        std::fs::create_dir_all(own.join("architecture")).unwrap();
        std::fs::write(
            own.join("architecture").join("projection.json"),
            r#"{"id": "architecture", "renderer": "archify"}"#,
        )
        .unwrap();
        std::fs::write(own.join("graph.json"), r#"{"id": "graph", "renderer": "graph"}"#).unwrap();
        assert_eq!(review_projection(&root).as_deref(), Some("architecture"));
        let _ = std::fs::remove_dir_all(root);
    }
}
