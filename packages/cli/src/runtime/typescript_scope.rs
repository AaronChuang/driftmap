//! The files a TypeScript code model of one program depends on, so its cache key covers those files only and an edit
//! elsewhere in the repository (another program, a .NET project, an untracked note) reuses it: the folders its
//! tsconfig and the configs it extends or references put in the program, the folders its `paths` map to, every folder
//! a relative path in those files reaches, and the package manifests and lockfiles up to the repository's root.

use std::collections::BTreeSet;

use anyhow::Result;
use regex::Regex;
use serde_json::Value;

use super::{
    Runner,
    dotnet_scope::{ancestors, join, normalize, parent},
    revision::Revision,
};

/// Built-ins that read one TypeScript program named by `inputs.tsconfig`.
const PROGRAM_BUILT_INS: [&str; 1] = ["typescript-code-model"];

/// Files npm, Yarn and pnpm read from a program's folder or any folder above it.
const PACKAGE_FILES: [&str; 8] = [
    "package.json",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "bun.lockb",
    ".npmrc",
];

/// Files whose relative paths are followed: code, and the templates and styles code names.
const FOLLOWED: [&str; 11] = [
    ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".html", ".css", ".scss",
];

/// Beyond this many files to follow, the program is keyed by the whole tree rather than read through.
const MAX_FOLLOWED: usize = 20_000;

/// The largest file read for its relative paths; a larger one is generated, and keys the whole tree.
const MAX_FOLLOWED_BYTES: usize = 4 * 1024 * 1024;

impl Runner {
    /// The paths a TypeScript built-in's extraction of `definition` reads at `examined`, when it reads one program
    /// whose files can be followed; its cache key then covers those paths only.
    pub(super) fn typescript_scope(&self, examined: &Revision, definition: &Value) -> Result<Option<Vec<String>>> {
        let Some(tsconfig) = tsconfig(definition) else { return Ok(None) };
        let read = |paths: &[String]| -> Option<Vec<String>> {
            let bytes = self.read_files(examined, paths, MAX_FOLLOWED_BYTES).ok()?;
            bytes.into_iter().map(|each| String::from_utf8(each).ok()).collect()
        };
        Ok(scope(tsconfig, &examined.files, read))
    }
}

/// The tsconfig a definition's built-in reads, as written in its inputs.
pub(super) fn tsconfig(definition: &Value) -> Option<&str> {
    let extractor = definition["extractor"].as_str()?;
    PROGRAM_BUILT_INS
        .contains(&extractor)
        .then(|| definition["inputs"]["tsconfig"].as_str())?
}

/// The repository paths a program read through `tsconfig` depends on, among the revision's `files`, given `read` for
/// several files' text at once. None when it can't be told: a program at the repository's root (its folder is the
/// whole tree), a config it can't read, a path that leaves the repository, or too many files to follow.
pub(super) fn scope(tsconfig: &str, files: &[String], read: impl Fn(&[String]) -> Option<Vec<String>>) -> Option<Vec<String>> {
    let mut paths = BTreeSet::new();
    let mut folders = BTreeSet::new();
    configs(&normalize("", tsconfig)?, &read, &mut paths, &mut folders)?;
    for folder in folders.clone() {
        for ancestor in ancestors(&folder) {
            for name in PACKAGE_FILES {
                paths.insert(join(ancestor, name));
            }
        }
    }
    if links_packages(&paths, files, &read)? {
        return None;
    }
    follow(files, &read, &mut folders)?;
    paths.extend(folders);
    Some(paths.into_iter().collect())
}

/// Reads the program of `tsconfig` and of each config it references: every config file on their `extends` chains, and
/// the folders each program holds.
fn configs(
    tsconfig: &str,
    read: &impl Fn(&[String]) -> Option<Vec<String>>,
    paths: &mut BTreeSet<String>,
    folders: &mut BTreeSet<String>,
) -> Option<()> {
    let mut programs = vec![tsconfig.to_owned()];
    let mut seen = BTreeSet::new();
    while let Some(program) = programs.pop() {
        if !seen.insert(program.clone()) {
            continue;
        }
        let root = parent(&program).to_owned();
        if root.is_empty() {
            return None;
        }
        // The program's files are what the nearest config on the chain that says (`include` or `files`) names; else
        // every file under the program's own config.
        let mut named = false;
        let mut chain = vec![program];
        let mut walked = BTreeSet::new();
        while let Some(file) = chain.pop() {
            if !walked.insert(file.clone()) {
                continue;
            }
            let directory = parent(&file).to_owned();
            paths.insert(file.clone());
            let config = crate::explore::jsonc(&read(std::slice::from_ref(&file))?.pop()?)?;
            if !named && (config.get("include").is_some() || config.get("files").is_some()) {
                named = true;
                for pattern in strings(&config["include"]).iter().chain(strings(&config["files"]).iter()) {
                    folders.insert(literal_folder(&directory, pattern)?);
                }
            }
            options(&directory, &config["compilerOptions"], folders)?;
            for extended in strings(&config["extends"]) {
                // A package's config (`@tsconfig/node20`) is in node_modules, which the lockfiles key.
                if extended.starts_with('.') {
                    chain.push(config_file(&directory, &extended)?);
                }
            }
            for reference in config["references"].as_array().into_iter().flatten() {
                if let Some(path) = reference["path"].as_str() {
                    programs.push(config_file(&directory, path)?);
                }
            }
        }
        if !named {
            folders.insert(root);
        }
    }
    Some(())
}

/// The folders a config's compiler options bring into the program: those its `paths` map to, and its `rootDirs`.
fn options(directory: &str, options: &Value, folders: &mut BTreeSet<String>) -> Option<()> {
    let base = options["baseUrl"]
        .as_str()
        .map_or(Some(directory.to_owned()), |url| normalize(directory, url))?;
    for targets in options["paths"].as_object().into_iter().flat_map(|paths| paths.values()) {
        for target in strings(targets) {
            folders.insert(literal_folder(&base, &target)?);
        }
    }
    for root in strings(&options["rootDirs"]) {
        folders.insert(normalize(directory, &root)?);
    }
    Some(())
}

/// Adds every folder a relative path in the files of `folders` reaches (an import, a template, a style), and the
/// folders those files reach in turn.
fn follow(files: &[String], read: &impl Fn(&[String]) -> Option<Vec<String>>, folders: &mut BTreeSet<String>) -> Option<()> {
    let relative = Regex::new(r#"["'`](\.{1,2}/[^"'`\s]*)["'`]"#).ok()?;
    let mut followed = BTreeSet::new();
    let mut count = 0;
    loop {
        let pending: Vec<String> = files
            .iter()
            .filter(|file| !followed.contains(*file) && FOLLOWED.iter().any(|extension| file.ends_with(extension)))
            .filter(|file| within(folders, file))
            .cloned()
            .collect();
        if pending.is_empty() {
            return Some(());
        }
        count += pending.len();
        if count > MAX_FOLLOWED {
            return None;
        }
        let texts = read(&pending)?;
        for (file, text) in pending.iter().zip(&texts) {
            for found in relative.captures_iter(text) {
                let target = normalize(parent(file), &found[1])?;
                if within(folders, &target) {
                    continue;
                }
                // A folder named whole (an index import), else the folder the file is in.
                let prefix = format!("{target}/");
                let folder = if files.iter().any(|each| each.starts_with(&prefix)) {
                    target.clone()
                } else {
                    parent(&target).to_owned()
                };
                if folder.is_empty() {
                    return None;
                }
                folders.insert(folder);
            }
        }
        followed.extend(pending);
    }
}

/// Whether a package manifest among `paths` links the repository's own packages into node_modules (a workspace, a
/// `file:`, `link:` or `workspace:` dependency): a program then reads them by a package's name, where no relative
/// path leads, so their folders can't be told.
fn links_packages(paths: &BTreeSet<String>, files: &[String], read: &impl Fn(&[String]) -> Option<Vec<String>>) -> Option<bool> {
    let present = |path: &String| files.binary_search(path).is_ok();
    if paths.iter().any(|path| path.ends_with("pnpm-workspace.yaml") && present(path)) {
        return Some(true);
    }
    let manifests: Vec<String> = paths
        .iter()
        .filter(|path| path.ends_with("package.json") && present(path))
        .cloned()
        .collect();
    if manifests.is_empty() {
        return Some(false);
    }
    let local = |value: &Value| {
        value.as_object().is_some_and(|dependencies| {
            dependencies
                .values()
                .filter_map(Value::as_str)
                .any(|version| ["file:", "link:", "workspace:"].iter().any(|scheme| version.starts_with(scheme)))
        })
    };
    for text in read(&manifests)? {
        let manifest: Value = serde_json::from_str(&text).ok()?;
        let kinds = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
        if manifest.get("workspaces").is_some() || kinds.iter().any(|kind| local(&manifest[*kind])) {
            return Some(true);
        }
    }
    Some(false)
}

/// Whether `path` is one of `folders` or in one.
fn within(folders: &BTreeSet<String>, path: &str) -> bool {
    folders
        .iter()
        .any(|folder| path == folder || path.starts_with(&format!("{folder}/")))
}

/// The folder a pattern's literal start names (`src/**/*.ts` is `src`), resolved against `directory`.
fn literal_folder(directory: &str, pattern: &str) -> Option<String> {
    let literal: Vec<&str> = pattern.split('/').take_while(|part| !part.contains(['*', '?', '{', '['])).collect();
    let whole = literal.len() == pattern.split('/').count();
    // A pattern without wildcards names a file or a folder; its folder holds either.
    let named = literal.join("/");
    let path = if whole && named.contains('.') && !named.ends_with('.') {
        parent(&named).to_owned()
    } else {
        named
    };
    if path.is_empty() {
        Some(directory.to_owned())
    } else {
        normalize(directory, &path)
    }
}

/// A referenced or extended config: a file as named, or a folder's `tsconfig.json`.
fn config_file(directory: &str, path: &str) -> Option<String> {
    let resolved = normalize(directory, path)?;
    Some(if resolved.ends_with(".json") {
        resolved
    } else {
        join(&resolved, "tsconfig.json")
    })
}

/// A string, or an array's strings.
fn strings(value: &Value) -> Vec<String> {
    match value {
        Value::String(text) => vec![text.clone()],
        Value::Array(items) => items.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::BTreeMap;

    fn reader<'a>(files: &'a BTreeMap<&'a str, &'a str>) -> impl Fn(&[String]) -> Option<Vec<String>> + 'a {
        move |paths| {
            paths
                .iter()
                .map(|path| files.get(path.as_str()).map(|text| (*text).to_owned()))
                .collect()
        }
    }

    fn listed(files: &BTreeMap<&str, &str>) -> Vec<String> {
        files.keys().map(|path| (*path).to_owned()).collect()
    }

    #[test]
    fn a_program_depends_on_its_folder_its_configs_and_the_package_files_above_it() {
        let files = BTreeMap::from([
            (
                "web/client/tsconfig.app.json",
                r#"{"extends": "./tsconfig.json", "include": ["src/**/*.ts"]}"#,
            ),
            (
                "web/client/tsconfig.json",
                "{\n  // the base\n  \"compilerOptions\": {\"paths\": {\"@lib/*\": [\"../../libs/ui/*\"]}},\n}",
            ),
            ("web/client/src/main.ts", "import {App} from './app/app'"),
            ("web/client/src/app/app.ts", "export class App {}"),
            ("libs/ui/button.ts", "export class Button {}"),
            ("api/Api.csproj", "<Project />"),
        ]);
        let scope = scope("web/client/tsconfig.app.json", &listed(&files), reader(&files)).unwrap();
        for path in [
            "web/client/tsconfig.app.json",
            "web/client/tsconfig.json",
            "web/client/src",
            "libs/ui",
            "package.json",
            "web/package-lock.json",
            "web/client/src/package.json",
        ] {
            assert!(scope.contains(&path.to_owned()), "missing {path}: {scope:?}");
        }
        assert!(
            !scope.iter().any(|path| path.starts_with("api")),
            "another project is not in scope: {scope:?}"
        );
        assert!(
            !scope.contains(&"web/client".to_owned()),
            "an include narrows the program to its folders: {scope:?}"
        );
    }

    #[test]
    fn a_relative_path_out_of_the_program_brings_its_folder_in_and_what_that_reaches() {
        let files = BTreeMap::from([
            ("app/tsconfig.json", "{}"),
            (
                "app/main.ts",
                "import {x} from '../shared/util'; const t = {templateUrl: '../views/page.html'}",
            ),
            ("shared/util.ts", "export {y} from '../deep/index'"),
            ("deep/index.ts", "export const y = 1"),
            ("views/page.html", "<p></p>"),
            ("other/note.ts", "export {}"),
        ]);
        let scope = scope("app/tsconfig.json", &listed(&files), reader(&files)).unwrap();
        for path in ["app", "shared", "deep", "views"] {
            assert!(scope.contains(&path.to_owned()), "missing {path}: {scope:?}");
        }
        assert!(!scope.contains(&"other".to_owned()), "{scope:?}");
    }

    #[test]
    fn what_it_cannot_follow_keys_the_whole_tree() {
        let root = BTreeMap::from([("tsconfig.json", "{}")]);
        assert_eq!(
            scope("tsconfig.json", &listed(&root), reader(&root)),
            None,
            "a program at the root is the whole tree"
        );
        let missing = BTreeMap::from([("app/tsconfig.json", r#"{"extends": "./base.json"}"#)]);
        assert_eq!(
            scope("app/tsconfig.json", &listed(&missing), reader(&missing)),
            None,
            "a config it can't read"
        );
        let leaving = BTreeMap::from([("app/tsconfig.json", "{}"), ("app/main.ts", "import '../../outside'")]);
        assert_eq!(
            scope("app/tsconfig.json", &listed(&leaving), reader(&leaving)),
            None,
            "a path out of the repository"
        );
    }

    #[test]
    fn a_program_that_reads_the_repository_s_own_packages_by_name_keys_the_whole_tree() {
        let workspace = BTreeMap::from([
            ("package.json", r#"{"workspaces": ["apps/*", "libs/*"]}"#),
            ("apps/web/tsconfig.json", "{}"),
            ("apps/web/main.ts", "import {ui} from '@acme/ui'"),
        ]);
        assert_eq!(scope("apps/web/tsconfig.json", &listed(&workspace), reader(&workspace)), None);
        let linked = BTreeMap::from([
            ("apps/web/package.json", r#"{"dependencies": {"ui": "file:../../libs/ui"}}"#),
            ("apps/web/tsconfig.json", "{}"),
        ]);
        assert_eq!(scope("apps/web/tsconfig.json", &listed(&linked), reader(&linked)), None);
    }

    #[test]
    fn only_typescript_built_ins_name_a_program() {
        assert_eq!(
            tsconfig(&json!({"extractor": "typescript-code-model", "inputs": {"tsconfig": "a/tsconfig.json"}})),
            Some("a/tsconfig.json")
        );
        assert_eq!(
            tsconfig(&json!({"extractor": "feature-model", "inputs": {"tsconfig": "a/tsconfig.json"}})),
            None
        );
    }
}
