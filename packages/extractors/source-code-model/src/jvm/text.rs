//! The text an expression has before the program runs, which routes, addresses and statements are made of, and an
//! expression as written, to name what isn't known.

use super::ir::Expr;

/// What a constant a name means holds.
pub type Constants<'c> = dyn Fn(&Expr) -> Option<String> + 'c;

/// An expression's text known before the program runs, when any of it is; unknown parts read `{expression}`.
pub fn known(expr: &Expr, constants: &Constants<'_>) -> Option<String> {
    let (text, known) = template(expr, constants, 0);
    known.then_some(text)
}

fn template(expr: &Expr, constants: &Constants<'_>, depth: usize) -> (String, bool) {
    if depth > 16 {
        return (placeholder(expr), false);
    }
    match expr {
        Expr::Text(text) => (text.clone(), true),
        Expr::Concat(parts) => parts.iter().fold((String::new(), false), |(text, known), part| {
            let (more, part_known) = template(part, constants, depth + 1);
            (text + &more, known || part_known)
        }),
        Expr::Name(_) | Expr::Field(..) => match constants(expr) {
            Some(value) => (value, true),
            None => (placeholder(expr), false),
        },
        _ => (placeholder(expr), false),
    }
}

/// An unknown part of an address or statement: the expression as written, briefly.
pub fn placeholder(expr: &Expr) -> String {
    let written: String = written(expr).chars().take(40).collect();
    format!("{{{written}}}")
}

/// An expression as written, near enough to name it.
pub fn written(expr: &Expr) -> String {
    match expr {
        Expr::This => "this".to_owned(),
        Expr::Super => "super".to_owned(),
        Expr::Name(name) => name.clone(),
        Expr::Field(object, name) => format!("{}.{name}", written(object)),
        Expr::Call { receiver, name, .. } => match receiver {
            Some(receiver) => format!("{}.{name}()", written(receiver)),
            None => format!("{name}()"),
        },
        Expr::Text(text) => text.clone(),
        Expr::Constant(text) | Expr::Other(text, _) => text.split_whitespace().collect::<Vec<_>>().join(" "),
        Expr::Cast(inner, _) => written(inner),
        _ => String::new(),
    }
}
