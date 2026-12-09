//! Go's code model. Every file is read into one shape (`ir`) and placed in its package by its module's path (from
//! `go.mod`) and its directory; then every package, type and method is indexed together so selectors resolve, and
//! what each function's code does is read.
//!
//! Go declares its types, so receivers are typed from declarations; interfaces are implemented by having their
//! methods. Routes are read by following routers (net/http, chi, Gin) from where they are made to where handlers are
//! registered; `database/sql`, sqlx and GORM calls are statements and writes, `net/http` requests leave the process.

mod database;
mod declare;
mod effects;
mod flow;
mod index;
pub mod ir;
mod lower;
mod routes;
mod text;
mod types;

use std::collections::BTreeMap;

use anyhow::Result;

use crate::Source;
use crate::model::Builder;
use index::Index;
use types::Types;

pub const EXTENSIONS: &[&str] = &["go"];

pub const BUILDS: &[&str] = &["go.mod"];

/// Directories of code that isn't the module's own: vendored packages and test data.
const SKIPPED: &[&str] = &["vendor", "testdata"];

pub fn is_skipped(path: &str) -> bool {
    path.split('/').any(|part| SKIPPED.contains(&part))
}

/// The module path a `go.mod` declares: `module github.com/acme/shop`.
pub fn module_path(go_mod: &str) -> Option<String> {
    go_mod.lines().find_map(|line| {
        let rest = line.trim().strip_prefix("module")?;
        let path = rest.trim().trim_matches('"');
        (!path.is_empty() && rest.starts_with(char::is_whitespace)).then(|| path.to_owned())
    })
}

/// Records the packages and types of `sources`, and how they use each other. `modules` holds each `go.mod`'s
/// module path, by the `go.mod`'s path.
pub fn model(sources: &[Source], modules: &BTreeMap<String, String>, builder: &mut Builder) -> Result<()> {
    let mut files = Vec::new();
    for source in sources {
        let (package, namespace) = package_of(&source.path, &source.project, modules);
        files.push(lower::lower(source, &package, &namespace)?);
    }
    let index = Index::new(&files);
    let types = Types { index: &index };
    let routes = routes::routes(&types);
    declare::all(&index, builder, &routes);
    flow::all(&types, builder, &routes);
    Ok(())
}

/// A file's package import path, and its directory from its module's root.
fn package_of(path: &str, project: &str, modules: &BTreeMap<String, String>) -> (String, String) {
    let directory = path.rsplit_once('/').map_or("", |(directory, _)| directory);
    let root = project.rsplit_once('/').map_or("", |(root, _)| root);
    let relative = if root.is_empty() {
        directory
    } else {
        directory.strip_prefix(root).map_or(directory, |r| r.trim_start_matches('/'))
    };
    let module = modules.get(project).cloned().unwrap_or_default();
    let package = [module.as_str(), relative]
        .iter()
        .filter(|p| !p.is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join("/");
    (package, relative.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_package_is_its_module_path_and_directory() {
        let modules = BTreeMap::from([("backend/go.mod".to_owned(), "github.com/acme/shop".to_owned())]);
        assert_eq!(
            package_of("backend/users/models.go", "backend/go.mod", &modules),
            ("github.com/acme/shop/users".to_owned(), "users".to_owned())
        );
        assert_eq!(
            package_of("backend/main.go", "backend/go.mod", &modules),
            ("github.com/acme/shop".to_owned(), String::new())
        );
        assert_eq!(
            module_path("module github.com/acme/shop\n\ngo 1.22\n"),
            Some("github.com/acme/shop".to_owned())
        );
    }
}
