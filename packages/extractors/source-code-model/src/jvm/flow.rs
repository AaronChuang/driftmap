//! What each own member's code does, in source order: the own methods and constructors it calls, the fields it reads
//! and writes, data it assigns from one member to another, and, through `effects`, the requests and statements that
//! leave the process.

use std::collections::BTreeMap;

use serde_json::json;

use super::effects;
use super::index::{FieldInfo, Index, MethodInfo, base, field_id, method_id};
use super::ir::Expr;
use crate::model::Builder;

mod resolve;

/// What an expression's type is, as far as the model knows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Typed {
    /// An own type: an instance of it, or the type itself named for a static member.
    Own(usize),
    /// A type of a package or the JDK, by its simple name.
    Foreign(String),
    Unknown,
}

pub struct Flow<'i, 'a> {
    pub index: &'i Index<'a>,
    pub builder: &'i mut Builder,
    pub file: usize,
    /// The type whose member this is.
    pub ty: usize,
    pub member: String,
    order: usize,
    locals: BTreeMap<String, Typed>,
}

/// Records what every own member's code does.
pub fn all(index: &Index<'_>, builder: &mut Builder) {
    for at in 0..index.types.len() {
        let info = &index.types[at];
        for method in &info.ty.methods {
            let Some(body) = &method.body else { continue };
            let mut flow = Flow::new(index, builder, info.file, at, method_id(&info.qualified, method));
            for parameter in &method.parameters {
                let typed = flow.of_text(&parameter.type_text, info.file, Some(at));
                flow.locals.insert(parameter.name.clone(), typed);
            }
            flow.body(body);
        }
        for field in &info.ty.fields {
            let Some(initializer) = &field.initializer else { continue };
            let mut flow = Flow::new(index, builder, info.file, at, field_id(&info.qualified, &field.name));
            flow.body(std::slice::from_ref(initializer));
        }
    }
}

impl<'i, 'a> Flow<'i, 'a> {
    fn new(index: &'i Index<'a>, builder: &'i mut Builder, file: usize, ty: usize, member: String) -> Self {
        Flow {
            index,
            builder,
            file,
            ty,
            member,
            order: 0,
            locals: BTreeMap::new(),
        }
    }

    /// The index, borrowed apart from `self`, so it stays readable while the builder is written to.
    pub fn ix(&self) -> &'i Index<'a> {
        self.index
    }

    fn body(&mut self, statements: &[Expr]) {
        for statement in statements {
            self.walk(statement, None);
        }
    }

    /// Walks an expression in source order; `parent` is the expression it is directly in.
    fn walk(&mut self, expr: &Expr, parent: Option<&Expr>) {
        match expr {
            Expr::Declaration => return,
            Expr::Local {
                name,
                type_text,
                initializer,
            } => {
                let mut typed = type_text
                    .as_deref()
                    .map_or(Typed::Unknown, |t| self.of_text(t, self.file, Some(self.ty)));
                if typed == Typed::Unknown
                    && let Some(value) = initializer
                {
                    typed = self.typed(value);
                }
                self.locals.insert(name.clone(), typed);
            }
            Expr::Lambda(parameters, _, _) => {
                for parameter in parameters {
                    self.locals.insert(parameter.clone(), Typed::Unknown);
                }
            }
            Expr::Call { .. } => self.call(expr),
            Expr::New(type_text, arguments) => self.construct(type_text, arguments.len()),
            Expr::Reference(receiver, name) => self.reference(receiver.as_deref(), name),
            Expr::Assign(left, right) => self.assign(left, right),
            Expr::Name(_) | Expr::Field(..) => self.access(expr, parent),
            _ => {}
        }
        for child in expr.children() {
            self.walk(child, Some(expr));
        }
    }

    pub fn calls(&mut self, target: &str) {
        let order = self.order;
        self.order += 1;
        let member = self.member.clone();
        self.builder
            .link("calls", &member, target, &order.to_string(), json!({"order": order}));
    }

    fn call(&mut self, expr: &Expr) {
        if let Some((_, method)) = self.callee(expr) {
            let target = method.id.clone();
            self.calls(&target);
            return;
        }
        if let (Some(owner), Expr::Call { arguments, .. }) = (self.constructed(expr), expr) {
            self.construct_own(owner, arguments.len());
            return;
        }
        effects::call(self, expr);
    }

    fn construct(&mut self, type_text: &str, arity: usize) {
        if let Typed::Own(owner) = self.of_text(type_text, self.file, Some(self.ty)) {
            self.construct_own(owner, arity);
        }
    }

    /// A constructor call of an own type: it calls the constructor it has, and the type is used by this member's type
    /// even when the constructor is the implicit one.
    fn construct_own(&mut self, owner: usize, arity: usize) {
        let (from, to) = (self.ix().types[self.ty].id.clone(), self.ix().types[owner].id.clone());
        self.builder.link("uses", &from, &to, "creates", json!({}));
        let target = self.ix().types[owner]
            .methods
            .iter()
            .filter(|m| m.name == "<init>")
            .find(|m| m.arity == arity)
            .map(|m| m.id.clone());
        if let Some(target) = target {
            self.calls(&target);
        }
    }

    /// `this::load`, `Store::save`, `::load`: the method is called from here.
    fn reference(&mut self, receiver: Option<&Expr>, name: &str) {
        let owner = match receiver {
            None | Some(Expr::This) => Some(self.ty),
            Some(receiver) => match self.typed(receiver) {
                Typed::Own(owner) => Some(owner),
                _ => None,
            },
        };
        let name = if name == "new" { "<init>" } else { name };
        if let Some((_, method)) = owner.and_then(|owner| self.ix().method(owner, name, usize::MAX)) {
            let target = method.id.clone();
            self.calls(&target);
        }
    }

    /// `target = source` between members is data moving; `target = constant` (an enum's constant too) sets a state.
    fn assign(&mut self, left: &Expr, right: &Expr) {
        let Some((_, target)) = self.member_of(left) else { return };
        let member = self.member.clone();
        if let Some((owner, source)) = self.member_of(right) {
            if self.ix().types[owner].ty.kind == "enum" {
                let written = super::text::written(right);
                self.builder.link("sets", &member, &target.id, &written, json!({"value": written}));
            } else {
                self.builder.link("assigns", &source.id, &target.id, &member, json!({"in": member}));
            }
        } else if let Expr::Constant(written) | Expr::Text(written) = right {
            let written = if matches!(right, Expr::Text(_)) {
                format!("\"{written}\"")
            } else {
                written.clone()
            };
            self.builder.link("sets", &member, &target.id, &written, json!({"value": written}));
        }
    }

    fn access(&mut self, expr: &Expr, parent: Option<&Expr>) {
        // A field access that is a call's receiver is read; the call's own name is resolved with the call.
        let Some((_, target)) = self.member_of(expr) else { return };
        let written = match parent {
            Some(Expr::Assign(left, _)) => std::ptr::eq(&**left, expr),
            Some(Expr::Update(_)) => true,
            _ => false,
        };
        let member = self.member.clone();
        self.builder
            .link(if written { "writes" } else { "reads" }, &member, &target.id, "", json!({}));
    }
}
