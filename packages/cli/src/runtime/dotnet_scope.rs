//! The files a .NET built-in's extraction of one project depends on, so its cache key covers those files only and an
//! unchanged project is reused across revisions: the project's directory, the projects and imports it names (and
//! theirs), and the build files MSBuild and the SDK read from each of their directories up to the repository's root.

use std::collections::BTreeSet;

use anyhow::Result;
use regex::Regex;
use serde_json::Value;

use super::{Runner, revision::Revision};

/// Built-ins that build one project named by `inputs.project`.
const PROJECT_BUILT_INS: [&str; 4] = ["dotnet-code-model", "dotnet-di", "efcore-schema", "dotnet-public-api"];

/// Files MSBuild, NuGet and the SDK pick up from a project's directory or any directory above it.
const BUILD_FILES: [&str; 7] = [
    "Directory.Build.props",
    "Directory.Build.targets",
    "Directory.Build.rsp",
    "Directory.Packages.props",
    "global.json",
    "NuGet.config",
    "nuget.config",
];

impl Runner {
    /// The paths a .NET built-in's extraction of `definition` reads at `examined`, when it builds one project whose
    /// files can be followed; its cache key then covers those paths only.
    pub(super) fn dotnet_scope(&self, examined: &Revision, definition: &Value) -> Result<Option<Vec<String>>> {
        let Some(project) = project(definition) else { return Ok(None) };
        let Ok(project) = crate::project::resolve(project) else {
            return Ok(None);
        };
        let tree = self.identity(examined)?;
        let root = self.repository_root()?;
        let read = |path: &str| self.git_text(&root, &["show", &format!("{tree}:{path}")]).ok();
        Ok(scope(&project, read))
    }
}

/// The project a definition's built-in builds, as written in its inputs.
pub(super) fn project(definition: &Value) -> Option<&str> {
    let extractor = definition["extractor"].as_str()?;
    PROJECT_BUILT_INS
        .contains(&extractor)
        .then(|| definition["inputs"]["project"].as_str())?
}

/// The repository paths the extraction of `project` reads, given `read` for a file's text at the examined revision.
/// None when a project sits at the repository's root (its directory is the whole tree) or names a path it can't
/// follow (an MSBuild property, a path outside the repository).
pub(super) fn scope(project: &str, read: impl Fn(&str) -> Option<String>) -> Option<Vec<String>> {
    let reference = Regex::new(r#"<(?:ProjectReference|Import)\b[^>]*?\b(?:Include|Project)\s*=\s*"([^"]+)""#).ok()?;
    let mut paths = BTreeSet::new();
    let mut queue = vec![normalize("", project)?];
    let mut seen = BTreeSet::new();
    while let Some(file) = queue.pop() {
        if !seen.insert(file.clone()) {
            continue;
        }
        let directory = parent(&file);
        if directory.is_empty() {
            return None;
        }
        paths.insert(directory.to_owned());
        for ancestor in ancestors(directory) {
            for name in BUILD_FILES {
                paths.insert(join(ancestor, name));
            }
        }
        let text = read(&file)?;
        for found in reference.captures_iter(&text) {
            let target = normalize(directory, &found[1])?;
            if is_project(&target) {
                queue.push(target);
            } else {
                paths.insert(target);
            }
        }
    }
    Some(paths.into_iter().collect())
}

fn is_project(path: &str) -> bool {
    [".csproj", ".fsproj", ".vbproj"].iter().any(|extension| path.ends_with(extension))
}

pub(super) fn parent(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(directory, _)| directory)
}

/// The directories from `directory` up to the root (`""`).
pub(super) fn ancestors(directory: &str) -> impl Iterator<Item = &str> {
    let mut next = Some(directory);
    std::iter::from_fn(move || {
        let current = next?;
        next = (!current.is_empty()).then(|| parent(current));
        Some(current)
    })
}

pub(super) fn join(directory: &str, name: &str) -> String {
    if directory.is_empty() {
        name.to_owned()
    } else {
        format!("{directory}/{name}")
    }
}

/// `path` resolved against `directory` as a repository path; None for an MSBuild property, an absolute path or one
/// that leaves the repository.
pub(super) fn normalize(directory: &str, path: &str) -> Option<String> {
    let path = path.replace('\\', "/");
    if path.contains("$(") || path.starts_with('/') || path.contains(':') {
        return None;
    }
    let mut parts: Vec<&str> = directory.split('/').filter(|part| !part.is_empty()).collect();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_project_depends_on_its_directory_its_references_and_the_build_files_above_them() {
        let files = |path: &str| match path {
            "src/Web/Web.csproj" => Some(
                r#"<Project><ItemGroup><ProjectReference Include="..\Common\Common.csproj" /></ItemGroup>
                   <Import Project="../../build/shared.props" /></Project>"#
                    .to_owned(),
            ),
            "src/Common/Common.csproj" => Some("<Project />".to_owned()),
            _ => None,
        };
        let scope = scope("src/Web/Web.csproj", files).unwrap();
        for path in [
            "src/Web",
            "src/Common",
            "build/shared.props",
            "Directory.Build.props",
            "src/Directory.Build.props",
            "src/Common/global.json",
        ] {
            assert!(scope.contains(&path.to_owned()), "missing {path}: {scope:?}");
        }
        assert!(!scope.contains(&"src".to_owned()), "a parent directory is not scope as a whole");
    }

    #[test]
    fn paths_it_cannot_follow_give_no_scope() {
        let property = |_: &str| Some(r#"<Project><Import Project="$(RepoRoot)/x.props" /></Project>"#.to_owned());
        assert_eq!(scope("src/Web/Web.csproj", property), None);
        assert_eq!(scope("Web.csproj", |_: &str| Some("<Project />".to_owned())), None);
        assert_eq!(scope("src/Web/Web.csproj", |_: &str| None), None);
    }

    #[test]
    fn only_project_built_ins_name_a_project() {
        assert_eq!(
            project(&json!({"extractor": "dotnet-di", "inputs": {"project": "a/A.csproj"}})),
            Some("a/A.csproj")
        );
        assert_eq!(
            project(&json!({"extractor": "dotnet-feature-model", "inputs": {"project": "a/A.csproj"}})),
            None
        );
    }
}
