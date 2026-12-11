//! Registering a handler on a router: the action's route, joined with the router's prefix, and the middleware it runs
//! first.

use super::*;

impl Walker<'_, '_, '_> {
    /// `r.GET(path, middleware…, handler)`, chi's `r.Get(path, handler)`, `mux.HandleFunc("GET /x/{id}", handler)`.
    pub(super) fn register(&mut self, router: &Router, method: &str, arguments: &[Expr], scope: &Scope) {
        let place = Place {
            file: scope.file,
            locals: &scope.locals,
        };
        let text = |at: usize| arguments.get(at).and_then(|a| known(self.types, &place, a));
        let upper = method.to_ascii_uppercase();
        let (verb, path, handlers) = if ROUTE_METHODS.contains(&upper.as_str()) && method != "Handle" {
            (Some(upper), text(0), arguments.get(1..))
        } else {
            match method {
                "Any" => (None, text(0), arguments.get(1..)),
                "Method" | "MethodFunc" => (text(0).map(|m| m.to_ascii_uppercase()), text(1), arguments.get(2..)),
                // Gin's `r.Handle("GET", path, handlers…)`
                "Handle" if arguments.len() >= 3 && text(0).is_some_and(|m| ROUTE_METHODS.contains(&m.as_str())) => {
                    (text(0), text(1), arguments.get(2..))
                }
                "Handle" | "HandleFunc" => {
                    let pattern = text(0).unwrap_or_default();
                    match pattern.split_once(' ') {
                        Some((verb, path)) if ROUTE_METHODS.contains(&verb) => {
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
        self.routes.entries.entry(id.clone()).or_insert(Entry::http(route, verb));
        self.routes.dependencies.entry(id).or_insert(dependencies);
    }

    /// The own function a handler names; adapters it is wrapped in (`auth(handler)`) run first.
    pub(super) fn handler(&self, expr: &Expr, scope: &Scope, dependencies: &mut Vec<String>) -> Option<String> {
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
    pub(super) fn target(&self, expr: &Expr, scope: &Scope) -> Option<String> {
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
    pub(super) fn dependencies(&self, arguments: &[Expr], scope: &Scope) -> Vec<String> {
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
