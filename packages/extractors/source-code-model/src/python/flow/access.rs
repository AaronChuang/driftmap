//! What a function's code does with attributes and variables: the reads, the writes and the data assigned from one to
//! another, and the names assignments bind.

use super::*;

impl<'i, 'a> Flow<'i, 'a> {
    /// `target = value`: a local takes the value's type; an attribute is written.
    pub(super) fn bind(&mut self, target: &Expr, annotation: Option<&Expr>, value: &Expr) {
        match target {
            Expr::Name(name) => {
                let mut typed = annotation.map_or(Typed::Unknown, |a| self.types.annotation(self.module, a));
                if typed == Typed::Unknown {
                    typed = self.typed(value);
                }
                self.locals.insert(name.clone(), typed);
            }
            Expr::Attr(object, _) => {
                self.write(target, Some(value));
                self.walk(object, Some(target));
            }
            _ => self.walk(target, None),
        }
    }

    /// The own attribute or module variable an expression means, unless a local hides it.
    pub(super) fn member_of(&self, expr: &Expr) -> Option<&'i FieldInfo<'a>> {
        let index = self.index();
        match expr {
            Expr::Name(name) if !self.locals.contains_key(name) => match index.symbol(self.module, name) {
                Symbol::Variable(scope, variable) => index.variable(scope, &variable),
                _ => None,
            },
            Expr::Attr(object, name) => match self.typed(object) {
                Typed::Instance(class) | Typed::Class(class) => index.field(class, name).map(|(_, f)| f),
                Typed::Module(module) => index.modules[module].variables.get(name.as_str()),
                _ => None,
            },
            _ => None,
        }
    }

    /// Writing an attribute; `target = source` between members is data moving, `target = constant` (an enum's
    /// member too) sets a state.
    pub(super) fn write(&mut self, target: &Expr, value: Option<&Expr>) {
        let Some(info) = self.member_of(target) else { return };
        let member = self.member.clone();
        self.builder.link("writes", &member, &info.id, "", json!({}));
        let Some(value) = value else { return };
        if let Some(source) = self.member_of(value) {
            let is_enum = match value {
                Expr::Attr(object, _) => matches!(self.typed(object), Typed::Class(class) if self.is_enum(class)),
                _ => false,
            };
            if is_enum {
                let written = written(value);
                self.builder.link("sets", &member, &info.id, &written, json!({"value": written}));
            } else {
                self.builder.link("assigns", &source.id, &info.id, &member, json!({"in": member}));
            }
        } else if let Expr::Constant(text) | Expr::Text(text) = value {
            let written = if matches!(value, Expr::Text(_)) {
                format!("\"{text}\"")
            } else {
                text.clone()
            };
            self.builder.link("sets", &member, &info.id, &written, json!({"value": written}));
        }
    }

    /// Reading an attribute or module variable; a property read calls it.
    pub(super) fn access(&mut self, expr: &Expr, parent: Option<&Expr>) {
        let is_target = match parent {
            Some(Expr::Assign(targets, _, _)) => targets.iter().any(|t| std::ptr::eq(t, expr)),
            Some(Expr::Update(target, _)) => std::ptr::eq(&**target, expr),
            _ => false,
        };
        let is_callee = matches!(parent, Some(Expr::Call(function, _)) if std::ptr::eq(&**function, expr));
        if is_target || is_callee {
            return;
        }
        if let Expr::Attr(object, name) = expr
            && let Typed::Instance(class) | Typed::Class(class) = self.typed(object)
            && let Some((owner, _)) = self.index().method(class, name)
            && self.types.is_property(Scope::Class(owner), name)
        {
            self.calls_function(Scope::Class(owner), name);
            return;
        }
        if let Some(info) = self.member_of(expr) {
            let member = self.member.clone();
            self.builder.link("reads", &member, &info.id, "", json!({}));
        }
    }
}
