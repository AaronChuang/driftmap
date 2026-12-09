//! What an expression's text is, as far as the sources say: literals, their concatenation, and the package constants
//! and variables they name, with the rest written as `{expression}`.

use super::ir::{Expr, written};
use super::types::{Place, Typed, Types};

/// The method an expression names: `"POST"`, `http.MethodPost`.
pub fn http_method(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> String {
    if let Some(text) = known(types, place, expr) {
        return text.to_ascii_uppercase();
    }
    match expr {
        Expr::Select(_, name) if name.starts_with("Method") => name.trim_start_matches("Method").to_ascii_uppercase(),
        _ => "REQUEST".to_owned(),
    }
}

pub fn known(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let (text, known) = template(types, place, expr, 0);
    known.then_some(text)
}

/// An expression's text with what isn't known as `{expression}`, and whether any of it is known: literals, their
/// concatenation, and the package constants and variables they name.
pub fn template(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr, depth: usize) -> (String, bool) {
    if depth > 12 {
        return (placeholder(expr), false);
    }
    match expr {
        Expr::Text(text) => (text.clone(), true),
        Expr::Concat(parts) => parts.iter().fold((String::new(), false), |(text, known), part| {
            let (more, part_known) = template(types, place, part, depth + 1);
            (text + &more, known || part_known)
        }),
        Expr::Name(_) | Expr::Select(..) => match constant(types, place, expr) {
            Some((file, value)) => {
                let empty = std::collections::BTreeMap::new();
                template(types, &Place { file, locals: &empty }, value, depth + 1)
            }
            None => (placeholder(expr), false),
        },
        _ => (placeholder(expr), false),
    }
}

/// The value a package constant or variable is declared with, and the file it is declared in.
fn constant<'e>(types: &Types<'_, 'e>, place: &Place<'_>, expr: &Expr) -> Option<(usize, &'e Expr)> {
    let index = types.index;
    let (package, name) = match expr {
        Expr::Name(name) if !place.locals.contains_key(name) => (index.files[place.file].package.clone(), name.as_str()),
        Expr::Select(operand, name) => match types.typed(place, operand) {
            Typed::Package(path) => (path, name.as_str()),
            _ => return None,
        },
        _ => return None,
    };
    let variable = index.packages.get(&package)?.variables.get(name)?;
    Some((variable.file, variable.variable.value.as_ref()?))
}

pub fn placeholder(expr: &Expr) -> String {
    let written: String = written(expr).chars().take(40).collect();
    format!("{{{written}}}")
}
