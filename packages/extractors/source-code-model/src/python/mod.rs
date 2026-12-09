//! Python's code model. Every file is read into one shape (`ir`) and named as the module Python imports it as; then
//! every module and class is indexed together so imports resolve, and what each function's code does is read.
//!
//! Python declares few types, so a call resolves only as far as the sources say: annotations, the classes calls
//! construct and the values attributes are assigned. FastAPI's routes and dependencies, SQLAlchemy and SQLModel
//! statements and `requests` and `httpx` calls are read from how those packages are used.

mod declare;
mod effects;
mod fastapi;
mod flow;
mod index;
pub mod ir;
mod lower;
mod text;
mod types;

use anyhow::Result;

use crate::Source;
use crate::model::Builder;
use index::Index;
use types::Types;

pub const EXTENSIONS: &[&str] = &["py"];

/// The files that mark a Python project; its modules are named from the directory that holds one.
pub const BUILDS: &[&str] = &["pyproject.toml", "setup.py", "setup.cfg"];

/// Directories whose code isn't the application's own: database migrations.
const SKIPPED: &[&str] = &["migrations", "alembic", "__pycache__", ".venv", "venv", "site-packages"];

/// Whether a Python file is left out of the model: generated migrations and installed packages.
pub fn is_skipped(path: &str) -> bool {
    path.split('/').any(|part| SKIPPED.contains(&part))
}

/// Records the modules and classes of `sources`, and how they use each other.
pub fn model(sources: &[Source], builder: &mut Builder) -> Result<()> {
    let mut files = Vec::new();
    for source in sources {
        let (module, is_package) = module_name(&source.path, &source.project);
        files.push(lower::lower(source, &module, is_package)?);
    }
    let index = Index::new(&files);
    let types = Types { index: &index };
    let routes = fastapi::routes(&types);
    declare::all(&index, builder, &routes);
    flow::all(&types, builder, &routes);
    Ok(())
}

/// The module a file is imported as: its path from its project's directory, without a `src/` layout's `src`;
/// an `__init__.py` is its package.
fn module_name(path: &str, project: &str) -> (String, bool) {
    let directory = project.rsplit_once('/').map_or("", |(directory, _)| directory);
    let relative = if directory.is_empty() {
        path
    } else {
        path.strip_prefix(&format!("{directory}/")).unwrap_or(path)
    };
    let relative = relative.strip_prefix("src/").unwrap_or(relative);
    let stem = relative.strip_suffix(".py").unwrap_or(relative);
    let parts: Vec<&str> = stem.split('/').collect();
    match parts.split_last() {
        Some((&"__init__", package)) if !package.is_empty() => (package.join("."), true),
        _ => (parts.join("."), false),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_module_is_named_from_its_project_directory() {
        assert_eq!(
            module_name("backend/app/api/deps.py", "backend/pyproject.toml"),
            ("app.api.deps".to_owned(), false)
        );
        assert_eq!(
            module_name("backend/app/__init__.py", "backend/pyproject.toml"),
            ("app".to_owned(), true)
        );
        assert_eq!(module_name("src/shop/main.py", "pyproject.toml"), ("shop.main".to_owned(), false));
        assert_eq!(module_name("tools/run.py", "."), ("tools.run".to_owned(), false));
    }
}
