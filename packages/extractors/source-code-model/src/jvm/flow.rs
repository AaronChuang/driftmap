//! What each own member's code does, in source order: the own methods and constructors it calls, the fields it reads
//! and writes, data it assigns from one member to another, and, through `effects`, the requests and statements that
//! leave the process.

use std::collections::BTreeMap;

use serde_json::json;

use super::effects;
use super::index::{FieldInfo, Index, MethodInfo, base, field_id, method_id};
use super::ir::Expr;
use crate::model::Builder;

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

    /// The type a type as written means, where it is written.
    pub fn of_text(&self, type_text: &str, file: usize, at: Option<usize>) -> Typed {
        let written = base(type_text);
        if written.is_empty() || written == "var" {
            return Typed::Unknown;
        }
        match self.ix().resolve(&written, file, at) {
            Some(own) => Typed::Own(own),
            None => Typed::Foreign(written.rsplit('.').next().unwrap_or(&written).to_owned()),
        }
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
            Expr::Lambda(parameters, _) => {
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

    /// The type an expression has.
    pub fn typed(&self, expr: &Expr) -> Typed {
        match expr {
            Expr::This => Typed::Own(self.ty),
            Expr::Name(name) => {
                if let Some(local) = self.locals.get(name) {
                    return local.clone();
                }
                if let Some((owner, field)) = self.field_in_scope(name) {
                    return self.of_text(field.type_text, self.ix().types[owner].file, Some(owner));
                }
                // A type named for a static member; a lowercase name that is neither a local nor a field is unknown.
                if name.starts_with(char::is_uppercase) {
                    self.of_text(name, self.file, Some(self.ty))
                } else {
                    Typed::Unknown
                }
            }
            Expr::Field(object, name) => {
                if let Typed::Own(owner) = self.typed(object)
                    && let Some((declared, info)) = self.ix().field(owner, name)
                {
                    return self.of_text(info.type_text, self.ix().types[declared].file, Some(declared));
                }
                self.of_text(&super::spring::written(expr), self.file, Some(self.ty))
            }
            Expr::Call { .. } => match self.callee(expr) {
                Some((declared, method)) => {
                    let returns = method.returns.unwrap_or_default();
                    self.of_text(returns, self.ix().types[declared].file, Some(declared))
                }
                None => match (self.constructed(expr), expr) {
                    (Some(own), _) => Typed::Own(own),
                    // A Kotlin constructor call of a package's type: `RestTemplate()`.
                    (None, Expr::Call { receiver: None, name, .. }) if name.starts_with(char::is_uppercase) => Typed::Foreign(name.clone()),
                    _ => effects::returned(self, expr),
                },
            },
            Expr::New(type_text, _) | Expr::Cast(_, type_text) => self.of_text(type_text, self.file, Some(self.ty)),
            Expr::Text(_) | Expr::Concat(_) => Typed::Foreign("String".to_owned()),
            _ => Typed::Unknown,
        }
    }

    /// A field a bare name means: of this type or its supertypes, then of the types it is declared in.
    fn field_in_scope(&self, name: &str) -> Option<(usize, &'i FieldInfo<'a>)> {
        let mut scope = Some(self.ty);
        while let Some(at) = scope {
            if let Some(found) = self.ix().field(at, name) {
                return Some(found);
            }
            scope = self.ix().types[at].outer;
        }
        None
    }

    /// The own method a call means, with the type that declares it.
    pub fn callee(&self, expr: &Expr) -> Option<(usize, &'i MethodInfo<'a>)> {
        let Expr::Call { receiver, name, arguments } = expr else {
            return None;
        };
        let arity = arguments.len();
        match receiver.as_deref() {
            None => {
                let mut scope = Some(self.ty);
                while let Some(at) = scope {
                    if let Some(found) = self.ix().method(at, name, arity) {
                        return Some(found);
                    }
                    scope = self.ix().types[at].outer;
                }
                self.top_level(name, arity)
            }
            Some(Expr::Super) => self
                .ix()
                .supertypes(self.ty)
                .into_iter()
                .find_map(|parent| self.ix().method(parent, name, arity)),
            Some(object) => match self.typed(object) {
                Typed::Own(owner) => self.ix().method(owner, name, arity),
                _ => None,
            },
        }
    }

    /// A Kotlin top-level function a bare call means: one of its own package's, or one its file imports.
    fn top_level(&self, name: &str, arity: usize) -> Option<(usize, &'i MethodInfo<'a>)> {
        let index = self.ix();
        let file = &index.files[self.file];
        let imported = file
            .imports
            .get(name)
            .and_then(|qualified| qualified.rsplit_once('.'))
            .map(|(package, _)| package.to_owned());
        index
            .types
            .iter()
            .enumerate()
            .filter(|(_, ty)| ty.ty.kind == "module")
            .filter(|(_, ty)| {
                let package = &index.files[ty.file].package;
                *package == file.package || imported.as_deref() == Some(package.as_str())
            })
            .find_map(|(at, _)| index.method(at, name, arity))
    }

    /// The own type a Kotlin constructor call (`Order(…)`, a call named for a type) makes.
    fn constructed(&self, expr: &Expr) -> Option<usize> {
        let Expr::Call { receiver, name, .. } = expr else { return None };
        if !name.starts_with(char::is_uppercase) {
            return None;
        }
        let written = match receiver.as_deref() {
            None => name.clone(),
            Some(receiver) => format!("{}.{name}", super::spring::written(receiver)),
        };
        self.ix().resolve(&written, self.file, Some(self.ty))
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

    fn construct_own(&mut self, owner: usize, arity: usize) {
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

    /// The own field a name or field access means, unless a local hides it.
    fn member_of(&self, expr: &Expr) -> Option<(usize, &'i FieldInfo<'a>)> {
        match expr {
            Expr::Name(name) if !self.locals.contains_key(name) => self.field_in_scope(name),
            Expr::Field(object, name) => match self.typed(object) {
                Typed::Own(owner) => self.ix().field(owner, name),
                _ => None,
            },
            _ => None,
        }
    }

    /// `target = source` between members is data moving; `target = constant` (an enum's constant too) sets a state.
    fn assign(&mut self, left: &Expr, right: &Expr) {
        let Some((_, target)) = self.member_of(left) else { return };
        let member = self.member.clone();
        if let Some((owner, source)) = self.member_of(right) {
            if self.ix().types[owner].ty.kind == "enum" {
                let written = super::spring::written(right);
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
