//! What an expression's text is, as far as the sources say: literals, f-strings, `str(…)`, and the module variables
//! and class attributes they name where those are declared, with the rest written as `{expression}`.

use super::index::Index;
use super::ir::{Expr, written};
use super::types::{Place, Typed, Types};

/// An expression's text known before the program runs: string literals, f-strings and the constants they name.
pub fn known(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let (text, known) = template(types, place, expr, 0);
    known.then_some(text)
}

/// An expression's text with what isn't known as `{expression}`, and whether any of it is known.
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
        // `str(settings.API_URL)`
        Expr::Call(function, arguments) if matches!(&**function, Expr::Name(n) if n == "str") && arguments.len() == 1 => {
            template(types, place, &arguments[0].value, depth + 1)
        }
        Expr::Name(_) | Expr::Attr(..) => match constant(types, place, expr) {
            Some((value, at)) => template(types, &at.place(), value, depth + 1),
            None => (placeholder(expr), false),
        },
        _ => (placeholder(expr), false),
    }
}

/// Where a constant's value is written, to read it there.
pub struct At {
    module: usize,
    class: Option<usize>,
}

/// No local names: a constant's value is read where it is declared, outside any function.
static NO_LOCALS: std::collections::BTreeMap<String, Typed> = std::collections::BTreeMap::new();

impl At {
    fn place(&self) -> Place<'static> {
        Place {
            module: self.module,
            class: self.class,
            locals: &NO_LOCALS,
        }
    }
}

/// The value a module variable or class attribute is assigned where it is declared: `settings.API_V1_STR`.
fn constant<'e>(types: &Types<'_, 'e>, place: &Place<'_>, expr: &Expr) -> Option<(&'e Expr, At)> {
    let index = types.index;
    match expr {
        Expr::Name(name) if !place.locals.contains_key(name) => match index.symbol(place.module, name) {
            super::index::Symbol::Variable(scope, variable) => value_of(index, scope, &variable),
            _ => None,
        },
        Expr::Attr(object, name) => match types.typed(place, object) {
            Typed::Instance(class) | Typed::Class(class) => value_of(index, super::index::Scope::Class(class), name),
            Typed::Module(module) => value_of(index, super::index::Scope::Module(module), name),
            _ => None,
        },
        _ => None,
    }
}

fn value_of<'e>(index: &Index<'e>, scope: super::index::Scope, name: &str) -> Option<(&'e Expr, At)> {
    let value = index.variable(scope, name)?.value?;
    let (module, class) = match scope {
        super::index::Scope::Module(module) => (module, None),
        super::index::Scope::Class(class) => {
            let owner = index.field(class, name).map_or(class, |(owner, _)| owner);
            (index.classes[owner].module, Some(owner))
        }
    };
    Some((value, At { module, class }))
}

/// `{expression}`, for a part of a text that is only known when the program runs.
pub fn placeholder(expr: &Expr) -> String {
    let written: String = written(expr).chars().take(40).collect();
    format!("{{{written}}}")
}
