//! The JVM languages' code model. Each language reads its sources into one shape (`ir`); then every file's types and
//! members are indexed together, so Java and Kotlin in one project resolve into each other, and what each member's
//! code does is read.

pub(crate) mod declare;
mod effects;
mod flow;
mod index;
pub mod ir;
pub mod spring;
mod text;

use anyhow::Result;

use crate::Source;
use crate::model::Builder;
use index::Index;
use ir::{Expr, File};

/// The file extensions the JVM model reads, and the language that reads each.
pub const EXTENSIONS: &[&str] = &["java", "kt"];

/// Records the types and members of `sources`, and how they use each other.
pub fn model(sources: &[Source], builder: &mut Builder) -> Result<()> {
    let mut files: Vec<File> = Vec::new();
    for source in sources {
        let file = if source.path.ends_with(".kt") {
            crate::kotlin::lower(source)?
        } else {
            crate::java::lower(source)?
        };
        files.push(file);
    }
    let index = Index::new(&files);
    declare::all(&index, builder);
    flow::all(&index, builder);
    Ok(())
}

/// The text of a constant a name (`ORDERS`) or field access (`Routes.ORDERS`) means, read where it is written: in the
/// file `file`, inside the type `at`.
pub fn constant_of(index: &Index<'_>, file: usize, at: Option<usize>, expr: &Expr) -> Option<String> {
    match expr {
        Expr::Name(name) => {
            let mut scope = at;
            while let Some(ty) = scope {
                if let Some((_, field)) = index.field(ty, name) {
                    return field.constant.clone();
                }
                scope = index.types[ty].outer;
            }
            None
        }
        Expr::Field(object, name) => {
            let written = text::written(object);
            let ty = index.resolve(&written, file, at)?;
            index.field(ty, name).and_then(|(_, field)| field.constant.clone())
        }
        _ => None,
    }
}
