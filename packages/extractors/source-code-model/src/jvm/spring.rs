//! What Spring's annotations say about a flow: the web actions and listeners it starts from, with each action's route
//! and method, the statements a repository method's `@Query` runs and the requests a `@FeignClient` sends. Also the
//! text an expression has before the program runs, which routes, addresses and statements are made of.

use super::ir::{Annotation, Expr};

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

/// The value of an annotation's argument `key`; `value` also names its single unnamed argument.
pub fn argument<'e>(annotation: &'e Annotation, key: &str) -> Option<&'e Expr> {
    let named = annotation
        .arguments
        .iter()
        .find(|(name, _)| name.as_deref() == Some(key))
        .map(|(_, value)| value);
    named.or_else(|| {
        (key == "value" && annotation.arguments.len() == 1 && annotation.arguments[0].0.is_none()).then(|| &annotation.arguments[0].1)
    })
}

/// The strings an annotation value holds: a string, or each string of an array (`{"/a", "/b"}`, `["/a"]`).
pub fn strings(value: &Expr, constants: &Constants<'_>) -> Vec<String> {
    match value {
        Expr::Other(_, items) if !items.is_empty() => items.iter().filter_map(|item| known(item, constants)).collect(),
        Expr::Call { name, arguments, .. } if name == "arrayOf" => arguments.iter().filter_map(|item| known(item, constants)).collect(),
        _ => known(value, constants).into_iter().collect(),
    }
}

const MAPPINGS: &[(&str, &str)] = &[
    ("GetMapping", "GET"),
    ("PostMapping", "POST"),
    ("PutMapping", "PUT"),
    ("DeleteMapping", "DELETE"),
    ("PatchMapping", "PATCH"),
];

const LISTENERS: &[&str] = &[
    "Scheduled",
    "KafkaListener",
    "RabbitListener",
    "JmsListener",
    "SqsListener",
    "EventListener",
    "StreamListener",
];

/// Whether a type's annotations make it a web controller.
pub fn is_controller(annotations: &[Annotation]) -> bool {
    annotations.iter().any(|a| a.name == "RestController" || a.name == "Controller")
}

/// The path a type's `@RequestMapping` puts before its actions' routes.
pub fn prefix(annotations: &[Annotation], constants: &Constants<'_>) -> String {
    annotations
        .iter()
        .find(|a| a.name == "RequestMapping")
        .and_then(|a| argument(a, "value").or_else(|| argument(a, "path")))
        .and_then(|value| strings(value, constants).into_iter().next())
        .unwrap_or_default()
}

/// A web action's route (its type's prefix and its own path, without the leading `/`) and HTTP method, when a mapping
/// annotation makes it one.
pub fn route(annotations: &[Annotation], prefix: &str, constants: &Constants<'_>) -> Option<(String, Option<String>)> {
    for annotation in annotations {
        let method = MAPPINGS
            .iter()
            .find(|(name, _)| *name == annotation.name)
            .map(|(_, method)| (*method).to_owned());
        if method.is_none() && annotation.name != "RequestMapping" {
            continue;
        }
        let path = argument(annotation, "value")
            .or_else(|| argument(annotation, "path"))
            .and_then(|value| strings(value, constants).into_iter().next())
            .unwrap_or_default();
        let method = method.or_else(|| argument(annotation, "method").and_then(method_named));
        return Some((join(prefix, &path), method));
    }
    None
}

/// The HTTP method `RequestMethod.POST` (or `[RequestMethod.POST]`, `{…}`) names.
fn method_named(value: &Expr) -> Option<String> {
    match value {
        Expr::Field(_, name) | Expr::Name(name) => Some(name.to_ascii_uppercase()),
        Expr::Other(_, items) | Expr::Call { arguments: items, .. } => items.first().and_then(method_named),
        _ => None,
    }
}

/// A route of two parts, `/`-separated, without the leading and trailing `/`.
pub fn join(prefix: &str, path: &str) -> String {
    [prefix, path]
        .iter()
        .map(|part| part.trim_matches('/'))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

/// Whether an annotation starts a flow outside a request: a schedule or a message listener.
pub fn is_listener(annotations: &[Annotation]) -> bool {
    annotations.iter().any(|a| LISTENERS.contains(&a.name.as_str()))
}

/// The statement a repository method's `@Query` runs, and whether it is native SQL.
pub fn query(annotations: &[Annotation], constants: &Constants<'_>) -> Option<(Option<String>, bool)> {
    let annotation = annotations.iter().find(|a| a.name == "Query")?;
    let statement = argument(annotation, "value").and_then(|value| known(value, constants));
    let native = argument(annotation, "nativeQuery").is_some_and(|value| matches!(value, Expr::Constant(c) if c == "true"));
    Some((statement, native))
}

/// The address a `@FeignClient` interface's requests start with, from its `url` and `path`.
pub fn feign(annotations: &[Annotation], constants: &Constants<'_>) -> Option<String> {
    let annotation = annotations.iter().find(|a| a.name == "FeignClient")?;
    let url = argument(annotation, "url").and_then(|v| known(v, constants)).unwrap_or_default();
    let path = argument(annotation, "path").and_then(|v| known(v, constants)).unwrap_or_default();
    Some(match (url.is_empty(), path.is_empty()) {
        (true, true) => String::new(),
        (false, true) => url,
        (true, false) => path,
        (false, false) => format!("{}/{}", url.trim_end_matches('/'), path.trim_start_matches('/')),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_route_joins_its_parts_without_their_slashes() {
        assert_eq!(join("/api/orders/", "/{id}"), "api/orders/{id}");
        assert_eq!(join("", ""), "");
    }

    #[test]
    fn known_text_holds_literals_and_constants_and_names_the_rest() {
        let constants = |expr: &Expr| matches!(expr, Expr::Name(n) if n == "BASE").then(|| "https://x".to_owned());
        let address = Expr::Concat(vec![
            Expr::Name("BASE".into()),
            Expr::Text("/orders/".into()),
            Expr::Name("id".into()),
        ]);
        assert_eq!(known(&address, &constants).as_deref(), Some("https://x/orders/{id}"));
        assert_eq!(known(&Expr::Name("id".into()), &constants), None);
    }
}
