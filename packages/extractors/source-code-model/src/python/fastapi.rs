//! What FastAPI's decorators and routers say: the web actions flows start from, each with its full route (the
//! prefixes of its router and of every `include_router` that mounts it), and the dependencies FastAPI calls before
//! each action. Task decorators (Celery, schedulers, startup events) mark flows that start outside a request.

use std::collections::BTreeMap;

use super::index::{Index, Scope, Symbol, function_id};
use super::ir::{Argument, Expr, Function};
use super::types::{Place, Types, depended, last};

const VERBS: &[&str] = &["get", "post", "put", "patch", "delete", "head", "options", "trace"];

/// Decorators that run a function outside a request.
const TASKS: &[&str] = &["task", "shared_task", "periodic_task", "scheduled_job", "on_event", "cron"];

/// A router variable: the module it is declared in, and its name.
type Key = (usize, String);

struct Router {
    prefix: String,
    dependencies: Vec<(usize, Expr)>,
}

/// An `include_router` call: the router mounted, where, under what prefix and with what dependencies.
struct Mount {
    parent: Key,
    prefix: String,
    dependencies: Vec<(usize, Expr)>,
}

pub struct Entry {
    /// `http` or `background`.
    pub kind: &'static str,
    pub route: Option<String>,
    pub method: Option<String>,
}

#[derive(Default)]
pub struct Routes {
    /// The flows functions start, by function ID.
    pub entries: BTreeMap<String, Entry>,
    /// The functions FastAPI calls before each action, with the module each is named in, by the action's ID.
    pub dependencies: BTreeMap<String, Vec<(usize, Expr)>>,
}

pub fn routes(types: &Types<'_, '_>) -> Routes {
    let index = types.index;
    let routers = routers(types);
    let mut mounts: BTreeMap<Key, Mount> = BTreeMap::new();
    for at in 0..index.modules.len() {
        for statement in &index.modules[at].file.statements {
            mounted(types, at, statement, &routers, &mut mounts);
        }
    }
    let mut routes = Routes::default();
    for (at, module) in index.modules.iter().enumerate() {
        for function in &module.file.functions {
            let id = function_id(&module.file.module, &function.name);
            action(types, at, function, &id, &routers, &mounts, &mut routes);
        }
        for class in module.classes.values() {
            for method in index.classes[*class].methods.values() {
                if is_task(method.function) {
                    routes.entries.insert(method.id.clone(), background());
                }
            }
        }
    }
    routes
}

/// Every module variable assigned an `APIRouter(…)` or `FastAPI(…)`, with its own prefix and dependencies.
fn routers(types: &Types<'_, '_>) -> BTreeMap<Key, Router> {
    let index = types.index;
    let mut found = BTreeMap::new();
    for (at, module) in index.modules.iter().enumerate() {
        for variable in &module.file.variables {
            let Some(Expr::Call(function, arguments)) = &variable.value else {
                continue;
            };
            let Symbol::Foreign(dotted) = index.resolve(at, function) else {
                continue;
            };
            if !matches!(last(&dotted), "APIRouter" | "FastAPI") {
                continue;
            }
            let place = top(at);
            let prefix = keyword(arguments, "prefix")
                .and_then(|p| super::effects::known(types, &place.borrow(), p))
                .unwrap_or_default();
            let dependencies = keyword(arguments, "dependencies")
                .map(|d| depended(d).into_iter().map(|f| (at, f)).collect())
                .unwrap_or_default();
            found.insert((at, variable.name.clone()), Router { prefix, dependencies });
        }
    }
    found
}

/// Records the `router.include_router(other, prefix=…)` calls in a module's top-level code.
fn mounted(types: &Types<'_, '_>, at: usize, expr: &Expr, routers: &BTreeMap<Key, Router>, mounts: &mut BTreeMap<Key, Mount>) {
    if let Expr::Call(function, arguments) = expr
        && let Expr::Attr(parent, name) = &**function
        && name == "include_router"
        && let Some(parent) = router(types.index, at, parent, routers)
        && let Some(child) = arguments.iter().find(|a| a.name.is_none() || a.name.as_deref() == Some("router"))
        && let Some(child) = router(types.index, at, &child.value, routers)
    {
        let place = top(at);
        let prefix = keyword(arguments, "prefix")
            .and_then(|p| super::effects::known(types, &place.borrow(), p))
            .unwrap_or_default();
        let dependencies = keyword(arguments, "dependencies")
            .map(|d| depended(d).into_iter().map(|f| (at, f)).collect())
            .unwrap_or_default();
        // A router mounted more than once keeps its first mount.
        mounts.entry(child).or_insert(Mount {
            parent,
            prefix,
            dependencies,
        });
    }
    for child in expr.children() {
        mounted(types, at, child, routers, mounts);
    }
}

/// The router an expression names: `router`, `items.router`.
fn router(index: &Index<'_>, at: usize, expr: &Expr, routers: &BTreeMap<Key, Router>) -> Option<Key> {
    match index.resolve(at, expr) {
        Symbol::Variable(Scope::Module(module), name) if routers.contains_key(&(module, name.clone())) => Some((module, name)),
        _ => None,
    }
}

/// A router's full prefix and the dependencies of it and every router it is mounted under, outermost first.
fn full(key: &Key, routers: &BTreeMap<Key, Router>, mounts: &BTreeMap<Key, Mount>, depth: usize) -> (String, Vec<(usize, Expr)>) {
    let own = &routers[key];
    let (mut prefix, mut dependencies) = match mounts.get(key) {
        Some(mount) if depth < 16 => {
            let (outer, mut outer_dependencies) = full(&mount.parent, routers, mounts, depth + 1);
            outer_dependencies.extend(mount.dependencies.iter().cloned());
            (join(&outer, &mount.prefix), outer_dependencies)
        }
        _ => (String::new(), Vec::new()),
    };
    prefix = join(&prefix, &own.prefix);
    dependencies.extend(own.dependencies.iter().cloned());
    (prefix, dependencies)
}

/// A function's route, from a decorator `@router.get("/{id}")`, or its task decorator.
fn action(
    types: &Types<'_, '_>,
    at: usize,
    function: &Function,
    id: &str,
    routers: &BTreeMap<Key, Router>,
    mounts: &BTreeMap<Key, Mount>,
    routes: &mut Routes,
) {
    if is_task(function) {
        routes.entries.insert(id.to_owned(), background());
        return;
    }
    for decorator in &function.decorators {
        let Expr::Call(callee, arguments) = decorator else { continue };
        let Expr::Attr(object, verb) = &**callee else { continue };
        let Some(key) = router(types.index, at, object, routers) else {
            continue;
        };
        let method = match verb.as_str() {
            verb if VERBS.contains(&verb) => Some(verb.to_ascii_uppercase()),
            "api_route" => keyword(arguments, "methods").and_then(first_text).map(|m| m.to_ascii_uppercase()),
            _ => continue,
        };
        let place = top(at);
        let path = arguments
            .iter()
            .find(|a| a.name.is_none() || a.name.as_deref() == Some("path"))
            .and_then(|a| super::effects::known(types, &place.borrow(), &a.value))
            .unwrap_or_default();
        let (prefix, mut dependencies) = full(&key, routers, mounts, 0);
        if let Some(own) = keyword(arguments, "dependencies") {
            dependencies.extend(depended(own).into_iter().map(|f| (at, f)));
        }
        routes.entries.insert(
            id.to_owned(),
            Entry {
                kind: "http",
                route: Some(join(&prefix, &path)),
                method,
            },
        );
        routes.dependencies.insert(id.to_owned(), dependencies);
        return;
    }
}

fn is_task(function: &Function) -> bool {
    function.decorators.iter().any(|decorator| {
        let callee = match decorator {
            Expr::Call(callee, _) => &**callee,
            other => other,
        };
        callee.dotted().is_some_and(|d| TASKS.contains(&last(&d)))
    })
}

fn background() -> Entry {
    Entry {
        kind: "background",
        route: None,
        method: None,
    }
}

fn keyword<'e>(arguments: &'e [Argument], name: &str) -> Option<&'e Expr> {
    arguments.iter().find(|a| a.name.as_deref() == Some(name)).map(|a| &a.value)
}

/// The first string of a list: `methods=["GET"]`.
fn first_text(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Text(text) => Some(text.clone()),
        Expr::Other(parts) => parts.iter().find_map(first_text),
        _ => None,
    }
}

/// Route parts joined without their outer slashes: `api/v1/items/{id}`.
pub fn join(prefix: &str, path: &str) -> String {
    [prefix, path]
        .iter()
        .map(|part| part.trim_matches('/'))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

/// A module's top-level code, with no local names.
struct Top {
    module: usize,
    locals: BTreeMap<String, super::types::Typed>,
}

impl Top {
    fn borrow(&self) -> Place<'_> {
        Place {
            module: self.module,
            class: None,
            locals: &self.locals,
        }
    }
}

fn top(module: usize) -> Top {
    Top {
        module,
        locals: BTreeMap::new(),
    }
}
