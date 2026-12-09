//! What each own function's and method's code does, in source order: the middleware its routes run first, the own
//! functions and methods it calls (through interfaces too), the fields and package variables it reads and writes,
//! data it assigns from one to another, and, through `effects`, the requests and statements that leave the process.

use std::collections::BTreeMap;

use serde_json::json;

use super::effects;
use super::index::{FnInfo, Index};
use super::ir::{Expr, Kind, written};
use super::routes::Routes;
use super::types::{Callee, Place, Ty, Typed, Types};
use crate::model::Builder;

pub struct Flow<'i, 'a> {
    pub types: &'i Types<'i, 'a>,
    pub builder: &'i mut Builder,
    pub file: usize,
    pub member: String,
    order: usize,
    locals: BTreeMap<String, Typed>,
}

/// Records what every own function, method and package variable initializer does.
pub fn all(types: &Types<'_, '_>, builder: &mut Builder, routes: &Routes) {
    let index = types.index;
    let mut functions: Vec<&FnInfo<'_>> = index.packages.values().flat_map(|p| p.functions.values()).collect();
    functions.extend(index.types.iter().flat_map(|t| t.methods.values()));
    for info in functions {
        function(types, builder, routes, info);
    }
    for package in index.packages.values() {
        for variable in package.variables.values() {
            let Some(value) = &variable.variable.value else { continue };
            let mut flow = Flow::new(types, builder, variable.file, variable.id.clone());
            flow.walk(value, None);
        }
    }
}

fn function(types: &Types<'_, '_>, builder: &mut Builder, routes: &Routes, info: &FnInfo<'_>) {
    let mut flow = Flow::new(types, builder, info.file, info.id.clone());
    for dependency in routes.dependencies.get(&info.id).into_iter().flatten() {
        flow.calls(dependency);
    }
    let index = types.index;
    if let Some((name, receiver)) = &info.function.receiver
        && let Some(ty) = index
            .packages
            .get(&index.files[info.file].package)
            .and_then(|p| p.types.get(receiver.as_str()))
    {
        flow.locals.insert(name.clone(), Typed::Value(Ty::Own(*ty)));
    }
    for parameter in &info.function.parameters {
        let typed = types.ty(info.file, &parameter.ty).map_or(Typed::Unknown, Typed::Value);
        flow.locals.insert(parameter.name.clone(), typed);
    }
    for statement in &info.function.body {
        flow.walk(statement, None);
    }
}

impl<'i, 'a> Flow<'i, 'a> {
    fn new(types: &'i Types<'i, 'a>, builder: &'i mut Builder, file: usize, member: String) -> Self {
        Flow {
            types,
            builder,
            file,
            member,
            order: 0,
            locals: BTreeMap::new(),
        }
    }

    pub fn index(&self) -> &'i Index<'a> {
        self.types.index
    }

    fn place(&self) -> Place<'_> {
        Place {
            file: self.file,
            locals: &self.locals,
        }
    }

    pub fn typed(&self, expr: &Expr) -> Typed {
        self.types.typed(&self.place(), expr)
    }

    pub fn known(&self, expr: &Expr) -> Option<String> {
        effects::known(self.types, &self.place(), expr)
    }

    pub fn address(&self, expr: &Expr) -> String {
        effects::template(self.types, &self.place(), expr, 0).0
    }

    pub fn table_of(&self, expr: &Expr) -> Option<String> {
        effects::table_of(self.types, &self.place(), expr)
    }

    /// The own type an expression's value is, or holds a slice of.
    pub fn own_type(&self, expr: &Expr) -> Option<usize> {
        match self.typed(expr) {
            Typed::Value(Ty::Own(ty)) => Some(ty),
            Typed::Value(Ty::Slice(element)) => match *element {
                Ty::Own(ty) => Some(ty),
                _ => None,
            },
            _ => None,
        }
    }

    pub fn contact(&mut self, method: Option<&str>, target: &str, assembly: &str) {
        let member = self.member.clone();
        self.builder.contact(&member, method, target, assembly);
    }

    pub fn statement(&mut self, api: &str, text: Option<&str>) {
        let member = self.member.clone();
        self.builder.statement(&member, api, text);
    }

    pub fn query(&mut self, api: &str, label: &str, tables: Vec<String>) {
        let member = self.member.clone();
        self.builder.query(&member, api, label, tables);
    }

    pub fn persists(&mut self, entity: usize, operation: &str) {
        let target = self.index().types[entity].id.clone();
        let member = self.member.clone();
        self.builder
            .link("persists", &member, &target, operation, json!({"operation": operation}));
    }

    pub fn calls(&mut self, target: &str) {
        let order = self.order;
        self.order += 1;
        let member = self.member.clone();
        self.builder
            .link("calls", &member, target, &order.to_string(), json!({"order": order}));
    }

    fn walk(&mut self, expr: &Expr, parent: Option<&Expr>) {
        match expr {
            Expr::Define(names, ty, values) => {
                for value in values {
                    self.walk(value, Some(expr));
                }
                for (at, name) in names.iter().enumerate() {
                    // `user, err := find()`: the first name takes the call's first result.
                    let typed = match (ty, values.get(at)) {
                        (Some(ty), _) => self.types.ty(self.file, ty).map_or(Typed::Unknown, Typed::Value),
                        (None, Some(value)) => self.typed(value),
                        (None, None) => Typed::Unknown,
                    };
                    self.locals.insert(name.clone(), typed);
                }
            }
            Expr::Assign(targets, values) => {
                for value in values {
                    self.walk(value, Some(expr));
                }
                for (at, target) in targets.iter().enumerate() {
                    if let Expr::Name(name) = target
                        && self.locals.contains_key(name)
                    {
                        let typed = values.get(at).map_or(Typed::Unknown, |v| self.typed(v));
                        self.locals.insert(name.clone(), typed);
                    }
                    self.write(target, values.get(at));
                    if let Expr::Select(operand, _) = target {
                        self.walk(operand, Some(target));
                    }
                }
            }
            Expr::Update(target) => {
                self.write(target, None);
                if let Expr::Select(operand, _) = &**target {
                    self.walk(operand, Some(&**target));
                }
            }
            Expr::Range(names, value) => {
                self.walk(value, Some(expr));
                let element = self.types.element(&self.typed(value));
                for (at, name) in names.iter().enumerate() {
                    let typed = if at + 1 == names.len() && names.len() == 2 {
                        element.clone()
                    } else {
                        Typed::Unknown
                    };
                    self.locals.insert(name.clone(), typed);
                }
            }
            Expr::Func(parameters, body) => {
                for parameter in parameters {
                    let typed = self.types.ty(self.file, &parameter.ty).map_or(Typed::Unknown, Typed::Value);
                    self.locals.insert(parameter.name.clone(), typed);
                }
                for statement in body {
                    self.walk(statement, Some(expr));
                }
            }
            Expr::Call(function, arguments) => {
                if let Expr::Select(operand, _) = &**function {
                    self.walk(operand, Some(&**function));
                }
                for argument in arguments {
                    self.walk(argument, Some(expr));
                }
                self.call(function, arguments);
            }
            Expr::Name(_) | Expr::Select(..) => {
                self.access(expr, parent);
                if let Expr::Select(operand, _) = expr {
                    self.walk(operand, Some(expr));
                }
            }
            _ => {
                for child in expr.children() {
                    self.walk(child, Some(expr));
                }
            }
        }
    }

    fn call(&mut self, function: &Expr, arguments: &[Expr]) {
        let callee = self.types.callee(&self.place(), function);
        match callee {
            Callee::Function(info) => {
                let id = info.id.clone();
                self.calls(&id);
            }
            Callee::Method(method) => {
                let id = method.id().to_owned();
                self.calls(&id);
            }
            Callee::Foreign(path, name) => effects::call(self, None, Some((&path, &name)), &name, arguments),
            Callee::ForeignMethod(receiver, name) => effects::call(self, Some(&receiver), None, &name, arguments),
            Callee::Builtin(_) | Callee::Unknown => {}
        }
    }

    /// The own field or package variable an expression means, unless a local hides it.
    fn member_of(&self, expr: &Expr) -> Option<String> {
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
    fn write(&mut self, target: &Expr, value: Option<&Expr>) {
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
    fn is_constant(&self, expr: &Expr) -> bool {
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

    fn access(&mut self, expr: &Expr, parent: Option<&Expr>) {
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
        }
    }
}

/// Whether a type is an enumeration: a named non-struct type its package declares constants of.
pub fn is_enum(index: &Index<'_>, ty: usize) -> bool {
    let info = &index.types[ty];
    if info.decl.kind != Kind::Other {
        return false;
    }
    let Some(package) = index.packages.get(&info.package) else {
        return false;
    };
    package
        .variables
        .values()
        .any(|v| v.variable.constant && matches!(&v.variable.ty, Some(super::ir::TypeRef::Named(None, name)) if *name == info.decl.name))
}
