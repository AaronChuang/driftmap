//! The web actions flows start from, read by following routers from where they are made to where handlers are
//! registered on them: through `Group`, `Route` and `Mount`, into own functions they are passed to, with the
//! middleware `Use` added before each group was made (Gin copies it then) as the calls each action makes first.
//! Reads net/http's `ServeMux` (Go 1.22 patterns too), chi and Gin.

use std::collections::{BTreeMap, BTreeSet};

use super::effects::{is_router, known};
use super::index::{FnInfo, Method};
use super::ir::{Expr, Parameter};
use super::types::{Callee, Place, Ty, Typed, Types};

const VERBS: &[&str] = &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"];

/// A router as far as the model follows it: the prefix of the routes registered on it, and the middleware they run.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Router {
    prefix: String,
    middleware: Vec<String>,
}

pub struct Entry {
    pub route: String,
    pub method: Option<String>,
}

#[derive(Default)]
pub struct Routes {
    /// Each handler's route, by its function's ID.
    pub entries: BTreeMap<String, Entry>,
    /// The middleware each handler runs first, by the handler's ID.
    pub dependencies: BTreeMap<String, Vec<String>>,
}

struct Scope {
    file: usize,
    locals: BTreeMap<String, Typed>,
    routers: BTreeMap<String, Router>,
    /// What a router made here starts as: a mounted function's routers get the mount's prefix and middleware.
    fresh: Router,
}

struct Walker<'t, 'i, 'a> {
    types: &'t Types<'i, 'a>,
    routes: Routes,
    seen: BTreeSet<String>,
    reached: BTreeSet<String>,
}

const DEPTH: usize = 8;

pub fn routes(types: &Types<'_, '_>) -> Routes {
    let index = types.index;
    let mut functions: Vec<&FnInfo<'_>> = index.packages.values().flat_map(|p| p.functions.values()).collect();
    functions.extend(index.types.iter().flat_map(|t| t.methods.values()));
    let mut walker = Walker {
        types,
        routes: Routes::default(),
        seen: BTreeSet::new(),
        reached: BTreeSet::new(),
    };
    let takes_router = |info: &FnInfo<'_>| info.function.parameters.iter().any(|p| is_router_type(types, info.file, p));
    for info in functions.iter().filter(|f| !takes_router(f)) {
        // A function that makes a router another one mounted has its routes under that mount already.
        if walker.reached.contains(&info.id) {
            continue;
        }
        walker.function(info, BTreeMap::new(), Router::default(), 0);
    }
    // A function given a router that no call the model followed reaches: its routes without a prefix.
    for info in functions.iter().filter(|f| takes_router(f)) {
        if walker.reached.contains(&info.id) {
            continue;
        }
        let bound = info
            .function
            .parameters
            .iter()
            .filter(|p| is_router_type(types, info.file, p))
            .map(|p| (p.name.clone(), Router::default()))
            .collect();
        walker.function(info, bound, Router::default(), 0);
    }
    walker.routes
}

fn is_router_type(types: &Types<'_, '_>, file: usize, parameter: &Parameter) -> bool {
    matches!(types.ty(file, &parameter.ty), Some(Ty::Foreign(path, name)) if is_router(&path, &name))
}

/// Route parts joined without their outer slashes: `api/users/:username`.
fn join(prefix: &str, path: &str) -> String {
    [prefix, path]
        .iter()
        .map(|part| part.trim_matches('/'))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

impl Walker<'_, '_, '_> {
    fn function(&mut self, info: &FnInfo<'_>, bound: BTreeMap<String, Router>, fresh: Router, depth: usize) {
        let key = format!("{}|{bound:?}|{fresh:?}", info.id);
        if depth > DEPTH || !self.seen.insert(key) {
            return;
        }
        let mut scope = Scope {
            file: info.file,
            locals: BTreeMap::new(),
            routers: bound,
            fresh,
        };
        let index = self.types.index;
        if let Some((name, receiver)) = &info.function.receiver
            && let Some(ty) = index
                .packages
                .get(&index.files[info.file].package)
                .and_then(|p| p.types.get(receiver.as_str()))
        {
            scope.locals.insert(name.clone(), Typed::Value(Ty::Own(*ty)));
        }
        for parameter in &info.function.parameters {
            let typed = self.types.ty(info.file, &parameter.ty).map_or(Typed::Unknown, Typed::Value);
            scope.locals.insert(parameter.name.clone(), typed);
        }
        for statement in &info.function.body {
            self.eval(statement, &mut scope, depth);
        }
    }

    fn typed(&self, scope: &Scope, expr: &Expr) -> Typed {
        self.types.typed(
            &Place {
                file: scope.file,
                locals: &scope.locals,
            },
            expr,
        )
    }

    /// Follows an expression's routers, returning the router it is, if it is one.
    fn eval(&mut self, expr: &Expr, scope: &mut Scope, depth: usize) -> Option<Router> {
        match expr {
            Expr::Name(name) => scope.routers.get(name).cloned(),
            Expr::Define(names, _, values) => {
                self.bind(names.iter().map(|n| Expr::Name(n.clone())).collect(), values, scope, depth);
                None
            }
            Expr::Assign(targets, values) => {
                self.bind(targets.clone(), values, scope, depth);
                None
            }
            Expr::Range(names, value) => {
                self.eval(value, scope, depth);
                let element = self.types.element(&self.typed(scope, value));
                if let Some(last) = names.last() {
                    scope.locals.insert(last.clone(), element);
                }
                None
            }
            Expr::Func(parameters, body) => {
                for parameter in parameters {
                    let typed = self.types.ty(scope.file, &parameter.ty).map_or(Typed::Unknown, Typed::Value);
                    scope.locals.insert(parameter.name.clone(), typed);
                }
                for statement in body {
                    self.eval(statement, scope, depth);
                }
                None
            }
            Expr::Call(function, arguments) => self.call(function, arguments, scope, depth),
            _ => {
                for child in expr.children() {
                    self.eval(child, scope, depth);
                }
                None
            }
        }
    }

    fn bind(&mut self, targets: Vec<Expr>, values: &[Expr], scope: &mut Scope, depth: usize) {
        for (at, target) in targets.iter().enumerate() {
            let Some(value) = values.get(at) else {
                if let Expr::Name(name) = target {
                    scope.locals.insert(name.clone(), Typed::Unknown);
                }
                continue;
            };
            let router = self.eval(value, scope, depth);
            let typed = self.typed(scope, value);
            if let Expr::Name(name) = target {
                scope.locals.insert(name.clone(), typed);
                match router {
                    Some(router) => {
                        scope.routers.insert(name.clone(), router);
                    }
                    None => {
                        scope.routers.remove(name);
                    }
                }
            }
        }
    }

    fn call(&mut self, function: &Expr, arguments: &[Expr], scope: &mut Scope, depth: usize) -> Option<Router> {
        if let Expr::Select(operand, method) = function
            && let Some(router) = self.eval(operand, scope, depth)
        {
            return self.router_method(router, operand, method, arguments, scope, depth);
        }
        let routers: Vec<Option<Router>> = arguments.iter().map(|a| self.eval(a, scope, depth)).collect();
        let place = Place {
            file: scope.file,
            locals: &scope.locals,
        };
        match self.types.callee(&place, function) {
            Callee::Foreign(path, name) => {
                if let Typed::Value(Ty::Foreign(p, ty)) = super::effects::returned(self.types, &place, &path, &name, arguments)
                    && is_router(&p, &ty)
                {
                    return Some(scope.fresh.clone());
                }
                if path == "net/http" && matches!(name.as_str(), "Handle" | "HandleFunc") {
                    let root = scope.fresh.clone();
                    self.register(&root, &name, arguments, scope);
                }
                None
            }
            Callee::Function(info) | Callee::Method(Method::Body(info)) => {
                let bound: BTreeMap<String, Router> = info
                    .function
                    .parameters
                    .iter()
                    .zip(routers)
                    .filter_map(|(p, r)| r.map(|r| (p.name.clone(), r)))
                    .collect();
                let makes_router = info
                    .function
                    .results
                    .first()
                    .and_then(|r| self.types.ty(info.file, r))
                    .is_some_and(|t| matches!(&t, Ty::Foreign(path, name) if is_router(path, name)));
                if !bound.is_empty() || makes_router {
                    self.reached.insert(info.id.clone());
                    let fresh = scope.fresh.clone();
                    self.function(info, bound, fresh.clone(), depth + 1);
                }
                makes_router.then(|| scope.fresh.clone())
            }
            _ => None,
        }
    }

    fn router_method(
        &mut self,
        router: Router,
        operand: &Expr,
        method: &str,
        arguments: &[Expr],
        scope: &mut Scope,
        depth: usize,
    ) -> Option<Router> {
        let place = Place {
            file: scope.file,
            locals: &scope.locals,
        };
        let path = arguments.first().and_then(|a| known(self.types, &place, a)).unwrap_or_default();
        match method {
            // chi's `r.Group(func(r chi.Router) {…})`, Gin's `r.Group("/api", middleware…)`
            "Group" | "Route" => {
                let callback = arguments.iter().find_map(|a| match a {
                    Expr::Func(parameters, body) => Some((parameters, body)),
                    _ => None,
                });
                let middleware = if callback.is_none() {
                    self.dependencies(arguments.get(1..).unwrap_or_default(), scope)
                } else {
                    Vec::new()
                };
                let child = Router {
                    prefix: if method == "Route" || callback.is_none() {
                        join(&router.prefix, &path)
                    } else {
                        router.prefix.clone()
                    },
                    middleware: router.middleware.iter().cloned().chain(middleware).collect(),
                };
                if let Some((parameters, body)) = callback {
                    let mut inner = Scope {
                        file: scope.file,
                        locals: scope.locals.clone(),
                        routers: scope.routers.clone(),
                        fresh: scope.fresh.clone(),
                    };
                    if let Some(parameter) = parameters.first() {
                        inner.routers.insert(parameter.name.clone(), child.clone());
                    }
                    for statement in body {
                        self.eval(statement, &mut inner, depth);
                    }
                }
                Some(child)
            }
            "With" => Some(Router {
                prefix: router.prefix.clone(),
                middleware: router
                    .middleware
                    .iter()
                    .cloned()
                    .chain(self.dependencies(arguments, scope))
                    .collect(),
            }),
            "Use" => {
                let added = self.dependencies(arguments, scope);
                if let Expr::Name(name) = operand
                    && let Some(own) = scope.routers.get_mut(name)
                {
                    own.middleware.extend(added);
                }
                None
            }
            "Mount" => {
                if let Some(Expr::Call(function, _)) = arguments.get(1) {
                    let place = Place {
                        file: scope.file,
                        locals: &scope.locals,
                    };
                    if let Callee::Function(info) | Callee::Method(Method::Body(info)) = self.types.callee(&place, function) {
                        let fresh = Router {
                            prefix: join(&router.prefix, &path),
                            middleware: router.middleware.clone(),
                        };
                        self.reached.insert(info.id.clone());
                        self.function(info, BTreeMap::new(), fresh, depth + 1);
                    }
                }
                None
            }
            _ => {
                self.register(&router, method, arguments, scope);
                None
            }
        }
    }

    /// `r.GET(path, middleware…, handler)`, chi's `r.Get(path, handler)`, `mux.HandleFunc("GET /x/{id}", handler)`.
    fn register(&mut self, router: &Router, method: &str, arguments: &[Expr], scope: &Scope) {
        let place = Place {
            file: scope.file,
            locals: &scope.locals,
        };
        let text = |at: usize| arguments.get(at).and_then(|a| known(self.types, &place, a));
        let upper = method.to_ascii_uppercase();
        let (verb, path, handlers) = if VERBS.contains(&upper.as_str()) && method != "Handle" {
            (Some(upper), text(0), arguments.get(1..))
        } else {
            match method {
                "Any" => (None, text(0), arguments.get(1..)),
                "Method" | "MethodFunc" => (text(0).map(|m| m.to_ascii_uppercase()), text(1), arguments.get(2..)),
                // Gin's `r.Handle("GET", path, handlers…)`
                "Handle" if arguments.len() >= 3 && text(0).is_some_and(|m| VERBS.contains(&m.as_str())) => {
                    (text(0), text(1), arguments.get(2..))
                }
                "Handle" | "HandleFunc" => {
                    let pattern = text(0).unwrap_or_default();
                    match pattern.split_once(' ') {
                        Some((verb, path)) if VERBS.contains(&verb) => {
                            (Some(verb.to_owned()), Some(path.trim().to_owned()), arguments.get(1..))
                        }
                        _ => (None, Some(pattern), arguments.get(1..)),
                    }
                }
                _ => return,
            }
        };
        let Some((handler, middleware)) = handlers.and_then(<[Expr]>::split_last) else {
            return;
        };
        let mut dependencies = router.middleware.clone();
        dependencies.extend(self.dependencies(middleware, scope));
        let Some(id) = self.handler(handler, scope, &mut dependencies) else {
            return;
        };
        let route = join(&router.prefix, &path.unwrap_or_default());
        self.routes.entries.entry(id.clone()).or_insert(Entry { route, method: verb });
        self.routes.dependencies.entry(id).or_insert(dependencies);
    }

    /// The own function a handler names; adapters it is wrapped in (`auth(handler)`) run first.
    fn handler(&self, expr: &Expr, scope: &Scope, dependencies: &mut Vec<String>) -> Option<String> {
        match expr {
            Expr::Call(function, arguments) => {
                // `http.HandlerFunc(h)` converts; an own function wrapping a handler is middleware.
                if let Some(id) = self.target(function, scope) {
                    dependencies.push(id);
                }
                self.handler(arguments.last()?, scope, dependencies)
            }
            Expr::Name(_) | Expr::Select(..) => self.target(expr, scope),
            _ => None,
        }
    }

    /// The own function or method an expression names.
    fn target(&self, expr: &Expr, scope: &Scope) -> Option<String> {
        let place = Place {
            file: scope.file,
            locals: &scope.locals,
        };
        match self.types.callee(&place, expr) {
            Callee::Function(info) => Some(info.id.clone()),
            Callee::Method(method) => Some(method.id().to_owned()),
            _ => None,
        }
    }

    /// The own functions middleware arguments name: `AuthMiddleware(true)` runs `AuthMiddleware`.
    fn dependencies(&self, arguments: &[Expr], scope: &Scope) -> Vec<String> {
        arguments
            .iter()
            .filter_map(|argument| match argument {
                Expr::Call(function, _) => self.target(function, scope),
                Expr::Name(_) | Expr::Select(..) => self.target(argument, scope),
                _ => None,
            })
            .collect()
    }
}
