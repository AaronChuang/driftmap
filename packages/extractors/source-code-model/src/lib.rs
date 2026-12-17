//! A project's own types and members and how they use each other (`code-model/v0`, see `docs/models/code-model.md`),
//! read from its sources with tree-sitter: no toolchain is needed and nothing of the project runs.
//!
//! Each language has its own module; the model they write is the one the C# and TypeScript code models write, so the
//! diagrams, the feature model and its slices work for them unchanged. Names are resolved by the language's own rules
//! (imports, packages, declared types) as far as the sources say, not by a compiler: a call whose receiver's type isn't
//! written down where the model can see it is left out rather than guessed.

mod branches;
mod golang;
mod java;
mod jvm;
mod kotlin;
mod model;
mod python;
mod syntax;

use anyhow::{Result, bail};
use projections_extractor_sdk::{Context, Descriptor, Trust};
use serde_json::{Value, json};

pub const ID: &str = "source-code-model";

/// The languages it reads, each with its file extensions and the build files that mark a project.
/// `java` and `kotlin` both read a project's Java and Kotlin sources together, so calls between them resolve.
const LANGUAGES: &[(&str, &[&str], &[&str])] = &[
    ("java", jvm::EXTENSIONS, JVM_BUILDS),
    ("kotlin", jvm::EXTENSIONS, JVM_BUILDS),
    ("python", python::EXTENSIONS, python::BUILDS),
    ("go", golang::EXTENSIONS, golang::BUILDS),
];

const JVM_BUILDS: &[&str] = &["pom.xml", "build.gradle", "build.gradle.kts"];

/// A source file to model.
pub struct Source {
    pub path: String,
    pub text: String,
    /// The build file of the project it belongs to (`orders/pom.xml`), or `.`.
    pub project: String,
}

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: "Source code model",
        description: "A Java, Kotlin, Python or Go project's types, members, calls, reads, writes and assignments, its web actions, HTTP requests and SQL, read from its sources",
        schema: "architecture/v0",
        renderer: "archify",
        trust: Trust::None,
        access: projections_extractor_sdk::Access::Files,
        determinism: projections_extractor_sdk::Determinism::Pure,
        inputs: json!({
            "language": "The language to read: java or kotlin (either reads both, so calls between them resolve), python or go",
            "root": "The directory whose sources are read, relative to the repository (default: the whole repository)",
        }),
        template_inputs: Some(json!({"language": "java"})),
        template_execution: None,
        detects: &[],
    }
}

/// The files whose changes may change what it shows: the language's sources under its root.
pub fn relevance(inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    let root = path(inputs, "root").unwrap_or_else(|| ".".to_owned());
    let extensions = language(inputs).map(|(_, extensions, _)| *extensions).unwrap_or_default();
    let patterns: Vec<String> = extensions.iter().map(|extension| format!("**/*.{extension}")).collect();
    under(&root, &patterns.iter().map(String::as_str).collect::<Vec<_>>())
}

pub fn requires_trust(_inputs: &Value) -> bool {
    false
}

fn language(inputs: &Value) -> Option<&'static (&'static str, &'static [&'static str], &'static [&'static str])> {
    let name = inputs["language"].as_str()?;
    LANGUAGES.iter().find(|(language, _, _)| *language == name)
}

/// Whether a file is a test, which the model leaves out: under a `test` source set, or named as a test.
fn is_test(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let stem = name.split('.').next().unwrap_or(name);
    path.split('/')
        .any(|part| matches!(part, "test" | "tests" | "androidTest" | "testFixtures"))
        || stem.ends_with("Test")
        || stem.ends_with("Tests")
        || stem.ends_with("IT")
        || stem.starts_with("test_")
        || stem.ends_with("_test")
        || stem == "conftest"
}

pub fn collect(cx: &Context) -> Result<Value> {
    let inputs = &cx.definition()["inputs"];
    let Some((name, extensions, builds)) = language(inputs) else {
        bail!(
            "inputs.language must be one of {}",
            LANGUAGES.iter().map(|(language, _, _)| *language).collect::<Vec<_>>().join(", ")
        );
    };
    let root = inputs["root"].as_str().unwrap_or(".").trim_matches('/');
    let prefix = if root.is_empty() || root == "." {
        String::new()
    } else {
        format!("{root}/")
    };
    if !prefix.is_empty() && !cx.input_exists(root)? {
        cx.missing_input("root");
        let mut extraction = model::Builder::default().finish(name);
        extraction["presence"] = json!("absent");
        return Ok(extraction);
    }
    let files = cx.files()?;
    let projects: Vec<&str> = files
        .iter()
        .filter(|file| builds.iter().any(|build| file.rsplit('/').next() == Some(*build)))
        .map(String::as_str)
        .collect();
    let mut sources = Vec::new();
    for path in files {
        let extension = path.rsplit_once('.').map(|(_, extension)| extension);
        let skipped = match *name {
            "python" => python::is_skipped(path),
            "go" => golang::is_skipped(path),
            _ => false,
        };
        if !path.starts_with(&prefix) || !extension.is_some_and(|e| extensions.contains(&e)) || is_test(path) || skipped {
            continue;
        }
        sources.push(Source {
            path: path.clone(),
            text: cx.read_source(path)?,
            project: project_of(path, &projects),
        });
    }
    let mut builder = model::Builder::default();
    match *name {
        "java" | "kotlin" => jvm::model(&sources, &mut builder)?,
        "python" => python::model(&sources, &mut builder)?,
        "go" => {
            let mut modules = std::collections::BTreeMap::new();
            for project in &projects {
                if let Some(module) = golang::module_path(&cx.read_source(project)?) {
                    modules.insert((*project).to_owned(), module);
                }
            }
            golang::model(&sources, &modules, &mut builder)?;
        }
        _ => unreachable!("every language in LANGUAGES has a model"),
    }
    // A revision with none of the language's sources under the root has no code to describe.
    let mut extraction = builder.finish(name);
    extraction["presence"] = json!(if sources.is_empty() { "absent" } else { "present" });
    Ok(extraction)
}

/// The build file of the deepest project directory holding `path`, or `.`.
fn project_of(path: &str, projects: &[&str]) -> String {
    projects
        .iter()
        .filter(|build| {
            let directory = build.rsplit_once('/').map_or("", |(directory, _)| directory);
            directory.is_empty() || path.starts_with(&format!("{directory}/"))
        })
        .max_by_key(|build| build.matches('/').count())
        .map_or_else(|| ".".to_owned(), |build| (*build).to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_belongs_to_the_deepest_project_holding_it() {
        let projects = ["pom.xml", "orders/pom.xml", "orders/api/build.gradle"];
        assert_eq!(project_of("orders/api/src/main/java/A.java", &projects), "orders/api/build.gradle");
        assert_eq!(project_of("orders/src/main/java/A.java", &projects), "orders/pom.xml");
        assert_eq!(project_of("tools/A.java", &projects), "pom.xml");
        assert_eq!(project_of("A.java", &[]), ".");
    }

    #[test]
    fn tests_are_left_out() {
        assert!(is_test("orders/src/test/java/shop/OrderServiceTest.java"));
        assert!(is_test("src/main/java/shop/OrderIT.java"));
        assert!(!is_test("src/main/java/shop/Contest.java"));
        assert!(is_test("app/test_orders.py"));
        assert!(is_test("conftest.py"));
        assert!(!is_test("app/latest.py"));
    }
}
