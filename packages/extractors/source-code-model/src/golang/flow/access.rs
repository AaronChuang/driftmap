//! What a function's code does with fields and package variables: the reads, the writes and the data assigned from one
//! to another, and the functions and methods it passes on as values.

use super::*;

impl<'i, 'a> Flow<'i, 'a> {
    /// The own field or package variable an expression means, unless a local hides it.
    pub(super) fn member_of(&self, expr: &Expr) -> Option<String> {
        let index = self.index();
        match expr {
            Expr::Name(name) if !self.locals.contains_key(name) => {
                let package = index.packages.get(&index.files[self.file].package)?;
                package.variables.get(name.as_str()).map(|v| v.id.clone())
            }
            Expr::Select(operand, name) => match self.typed(operand) {
                Typed::Value(Ty::Own(ty)) => index.field(ty, name).map(|(id, _)| id.clone()),
                Typed::Package(path) => index.packages.get(&path)?.variables.get(name.as_str()).map(|v| v.id.clone()),
                _ => None,
            },
            _ => None,
        }
    }

    /// Writing a field; `target = source` between members is data moving, `target = constant` (a named constant
    /// too: `StatusPlaced`) sets a state.
    pub(super) fn write(&mut self, target: &Expr, value: Option<&Expr>) {
        let Some(id) = self.member_of(target) else { return };
        let member = self.member.clone();
        self.builder.link("writes", &member, &id, "", json!({}));
        let Some(value) = value else { return };
        if let Some(source) = self.member_of(value) {
            if self.is_constant(value) {
                let written = written(value);
                self.builder.link("sets", &member, &id, &written, json!({"value": written}));
            } else {
                self.builder.link("assigns", &source, &id, &member, json!({"in": member}));
            }
        } else if let Expr::Constant(text) | Expr::Text(text) = value {
            let written = if matches!(value, Expr::Text(_)) {
                format!("\"{text}\"")
            } else {
                text.clone()
            };
            self.builder.link("sets", &member, &id, &written, json!({"value": written}));
        }
    }

    /// Whether an expression names a package constant.
    pub(super) fn is_constant(&self, expr: &Expr) -> bool {
        let index = self.index();
        let (package, name) = match expr {
            Expr::Name(name) => (index.files[self.file].package.clone(), name),
            Expr::Select(operand, name) => match self.typed(operand) {
                Typed::Package(path) => (path, name),
                _ => return false,
            },
            _ => return false,
        };
        index
            .packages
            .get(&package)
            .and_then(|p| p.variables.get(name.as_str()))
            .is_some_and(|v| v.variable.constant)
    }

    pub(super) fn access(&mut self, expr: &Expr, parent: Option<&Expr>) {
        let is_target = match parent {
            Some(Expr::Assign(targets, _)) => targets.iter().any(|t| std::ptr::eq(t, expr)),
            Some(Expr::Update(target)) => std::ptr::eq(&**target, expr),
            _ => false,
        };
        let is_callee = matches!(parent, Some(Expr::Call(function, _)) if std::ptr::eq(&**function, expr));
        if is_target || is_callee {
            return;
        }
        if let Some(id) = self.member_of(expr) {
            let member = self.member.clone();
            self.builder.link("reads", &member, &id, "", json!({}));
            return;
        }
        // A function or method passed on as a value (`RegisterValidation("x", check)`) is called from where it is passed.
        let passed = match self.types.callee(&self.place(), expr) {
            Callee::Function(info) => Some(info.id.clone()),
            Callee::Method(method) => Some(method.id().to_owned()),
            _ => None,
        };
        let registered =
            |id: &String| self.routes.entries.contains_key(id) || self.routes.dependencies.values().any(|run| run.contains(id));
        if let Some(id) = passed.filter(|id| !registered(id)) {
            self.calls(&id);
        }
    }
}
