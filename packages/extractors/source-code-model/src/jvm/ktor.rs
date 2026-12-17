//! Ktor's routing DSL as web actions. Each handler a route function registers (`get("/orders/{id}") { … }`) becomes a
//! method of its own, named for its HTTP method and full path (`GET /api/v1/orders/{id}`), whose code is the handler's
//! after the locals and parameters of the functions it is written in, so what it calls through them resolves. A path is
//! joined through `route("/…") { … }` blocks, through any other block (`authenticate { … }`), and through the own route
//! functions a block calls (`orderRoutes()`), down from the functions no other one calls, such as the one holding
//! `routing { … }`. The functions a handler is written in only register it: its code leaves them. Only files importing
//! Ktor's server packages are read.

use std::collections::{BTreeMap, BTreeSet};

use super::ir::{Code, Expr, File, Method, Type};
use crate::syntax::Span;

/// The functions that register a handler, and the HTTP method each answers.
const VERBS: [(&str, &str); 7] = [
    ("get", "GET"),
    ("post", "POST"),
    ("put", "PUT"),
    ("patch", "PATCH"),
    ("delete", "DELETE"),
    ("head", "HEAD"),
    ("options", "OPTIONS"),
];

/// How many route functions deep a path is followed.
const DEPTH: usize = 8;

/// A handler a function registers: its HTTP method, its path within the function, and its code.
struct Handler {
    verb: &'static str,
    path: String,
    body: Vec<Expr>,
    code: Option<Code>,
    /// The locals and parameters it can read, as declarations.
    scope: Vec<Expr>,
}

/// What one function registers: its handlers, and the own route functions it calls, each at a path within it.
struct Registrations {
    file: usize,
    /// The type it is a method of, as indexes from the file's types into nested ones.
    ty: Vec<usize>,
    function: String,
    span: Span,
    handlers: Vec<Handler>,
    mounts: Vec<(String, String)>,
}

/// Whether a file uses Ktor's server: its routing functions are named like many others (`get`, `route`).
fn uses_ktor(file: &File) -> bool {
    file.wildcards.iter().any(|package| package.starts_with("io.ktor.server"))
        || file.imports.values().any(|qualified| qualified.starts_with("io.ktor.server"))
}

/// Turns the handlers Ktor's routing DSL registers in `files` into methods of their own.
pub fn mount(files: &mut [File]) {
    let mut found = Vec::new();
    for (at, file) in files.iter_mut().enumerate() {
        if uses_ktor(file) {
            for (index, ty) in file.types.iter_mut().enumerate() {
                read_type(at, vec![index], ty, &mut found);
            }
        }
    }
    let prefixes = prefixes(&found);
    for registrations in found {
        let paths = prefixes.get(&registrations.function).cloned().unwrap_or_default();
        let Some(ty) = type_at(&mut files[registrations.file], &registrations.ty) else {
            continue;
        };
        let mut named: BTreeSet<String> = ty.methods.iter().map(|method| method.name.clone()).collect();
        for prefix in &paths {
            for handler in &registrations.handlers {
                let full = join(prefix, &handler.path);
                let name = format!("{} {}", handler.verb, if full.is_empty() { "/" } else { &full });
                if !named.insert(name.clone()) {
                    continue;
                }
                let (span, hash, branches) = handler
                    .code
                    .as_ref()
                    .map_or((registrations.span, None, None), |code| (code.span, Some(code.hash.clone()), Some(code.branches)));
                ty.methods.push(Method {
                    name: name.clone(),
                    parameters: Vec::new(),
                    returns: None,
                    accessibility: "public",
                    is_static: true,
                    annotations: Vec::new(),
                    body: Some(handler.scope.iter().cloned().chain(handler.body.iter().cloned()).collect()),
                    span,
                    hash,
                    signature: name,
                    branches,
                });
            }
        }
    }
}

/// The HTTP method and route (without its leading `/`) of a method `mount` made.
pub fn route_of(name: &str) -> Option<(&str, &str)> {
    let (verb, path) = name.split_once(' ')?;
    (VERBS.iter().any(|(_, known)| *known == verb) && path.starts_with('/')).then(|| (verb, path.trim_start_matches('/')))
}

fn read_type(file: usize, path: Vec<usize>, ty: &mut Type, found: &mut Vec<Registrations>) {
    for method in &mut ty.methods {
        let Some(body) = &mut method.body else {
            continue;
        };
        let mut scope: Vec<Expr> = method
            .parameters
            .iter()
            .map(|parameter| Expr::Local {
                name: parameter.name.clone(),
                type_text: Some(parameter.type_text.clone()),
                initializer: None,
            })
            .collect();
        let mut registrations = Registrations {
            file,
            ty: path.clone(),
            function: method.name.clone(),
            span: method.span,
            handlers: Vec::new(),
            mounts: Vec::new(),
        };
        walk(body, "", &mut scope, &mut registrations);
        if !registrations.handlers.is_empty() || !registrations.mounts.is_empty() {
            found.push(registrations);
        }
    }
    for (index, nested) in ty.nested.iter_mut().enumerate() {
        let mut inner = path.clone();
        inner.push(index);
        read_type(file, inner, nested, found);
    }
}

fn type_at<'f>(file: &'f mut File, path: &[usize]) -> Option<&'f mut Type> {
    let (first, rest) = path.split_first()?;
    let mut ty = file.types.get_mut(*first)?;
    for index in rest {
        ty = ty.nested.get_mut(*index)?;
    }
    Some(ty)
}

/// Reads the registrations of a block at `prefix`, taking each handler's code out of it.
fn walk(statements: &mut [Expr], prefix: &str, scope: &mut Vec<Expr>, found: &mut Registrations) {
    for statement in statements {
        visit(statement, prefix, scope, found);
    }
}

fn visit(expr: &mut Expr, prefix: &str, scope: &mut Vec<Expr>, found: &mut Registrations) {
    match expr {
        Expr::Local {
            name,
            type_text,
            initializer,
        } => scope.push(Expr::Local {
            name: name.clone(),
            type_text: type_text.clone(),
            // A local of a known type needs no initializer, whose calls stay the registering function's.
            initializer: if type_text.is_some() { None } else { initializer.clone() },
        }),
        Expr::Call {
            receiver: None,
            name,
            arguments,
        } => {
            if !matches!(arguments.last(), Some(Expr::Lambda(..))) {
                if !arguments.iter().any(|argument| matches!(argument, Expr::Lambda(..))) {
                    found.mounts.push((prefix.to_owned(), name.clone()));
                }
                return;
            }
            let leading = arguments.len() - 1;
            let path = match &arguments[..leading] {
                [] => Some(String::new()),
                [written] => path_of(written),
                _ => None,
            };
            let verb = VERBS.iter().find(|(function, _)| *function == name.as_str()).map(|(_, verb)| *verb);
            let routes = name.as_str() == "route";
            let Some(Expr::Lambda(_, body, code)) = arguments.last_mut() else {
                return;
            };
            let depth = scope.len();
            match (verb, path) {
                (Some(verb), Some(path)) => found.handlers.push(Handler {
                    verb,
                    path: join(prefix, &path),
                    body: std::mem::take(body),
                    code: code.take(),
                    scope: scope.clone(),
                }),
                (None, Some(path)) if routes => walk(body, &join(prefix, &path), scope, found),
                _ => walk(body, prefix, scope, found),
            }
            scope.truncate(depth);
        }
        Expr::Other(_, parts) => walk(parts, prefix, scope, found),
        _ => {}
    }
}

/// A route path as written: a string, or a template with its placeholders as route parameters.
fn path_of(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Text(text) => Some(text.clone()),
        Expr::Concat(parts) => Some(
            parts
                .iter()
                .map(|part| match part {
                    Expr::Text(text) => text.clone(),
                    Expr::Name(name) => format!("{{{name}}}"),
                    _ => "{…}".to_owned(),
                })
                .collect(),
        ),
        _ => None,
    }
}

/// Two parts of a path joined with one `/`, starting with `/`; the empty path for none.
fn join(prefix: &str, path: &str) -> String {
    let parts: Vec<&str> = [prefix, path]
        .iter()
        .map(|part| part.trim_matches('/'))
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() {
        String::new()
    } else {
        format!("/{}", parts.join("/"))
    }
}

/// The paths each route function is reached at, by its name: from the functions no other route function calls, down
/// through the calls.
fn prefixes(found: &[Registrations]) -> BTreeMap<String, BTreeSet<String>> {
    let defined: BTreeSet<&str> = found.iter().map(|registrations| registrations.function.as_str()).collect();
    let called: BTreeSet<&str> = found
        .iter()
        .flat_map(|registrations| registrations.mounts.iter().map(|(_, callee)| callee.as_str()))
        .filter(|callee| defined.contains(callee))
        .collect();
    let mut reached: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut stack: Vec<(String, String, usize)> = defined
        .iter()
        .filter(|function| !called.contains(*function))
        .map(|function| ((*function).to_owned(), String::new(), 0))
        .collect();
    while let Some((function, prefix, depth)) = stack.pop() {
        if !reached.entry(function.clone()).or_default().insert(prefix.clone()) || depth >= DEPTH {
            continue;
        }
        for registrations in found.iter().filter(|registrations| registrations.function == function) {
            for (at, callee) in &registrations.mounts {
                if defined.contains(callee.as_str()) {
                    stack.push((callee.clone(), join(&prefix, at), depth + 1));
                }
            }
        }
    }
    reached
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_join_with_one_slash_and_a_routes_method_is_read_back() {
        assert_eq!(join("/api/v1/", "/sessions/{id}"), "/api/v1/sessions/{id}");
        assert_eq!(join("", ""), "");
        assert_eq!(route_of("GET /api/v1/sessions/{id}"), Some(("GET", "api/v1/sessions/{id}")));
        assert_eq!(route_of("GET /"), Some(("GET", "")));
        assert_eq!(route_of("getAll"), None);
    }

    #[test]
    fn a_route_function_s_handlers_are_read_from_kotlin() {
        let source = crate::Source {
            path: "app/Routes.kt".to_owned(),
            text: "package app\nimport io.ktor.server.routing.*\nfun Route.x() {\n    authenticate(\"a\") {\n        get(\"/p\") {\n            call.respond(1)\n        }\n    }\n}\n".to_owned(),
            project: ".".to_owned(),
        };
        let mut file = crate::kotlin::lower(&source).unwrap();
        assert!(uses_ktor(&file));
        let mut files = vec![file];
        mount(&mut files);
        file = files.remove(0);
        let names: Vec<&str> = file.types[0].methods.iter().map(|method| method.name.as_str()).collect();
        assert_eq!(names, ["x", "GET /p"]);
    }
}
