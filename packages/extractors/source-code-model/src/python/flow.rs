//! What each own function's code does, in source order: the dependencies FastAPI calls first, the own functions,
//! methods and constructors it calls, the attributes and module variables it reads and writes, data it assigns from
//! one to another, and, through `effects`, the requests and statements that leave the process.

use std::collections::BTreeMap;

use serde_json::json;

use super::effects;
use super::fastapi::Routes;
use super::index::{FieldInfo, FnInfo, Index, Scope, Symbol};
use super::ir::{Expr, Function, written};
use super::types::{Callee, Place, Typed, Types};
use crate::model::Builder;

pub struct Flow<'i, 'a> {
    pub types: &'i Types<'i, 'a>,
    pub builder: &'i mut Builder,
    pub module: usize,
    pub class: Option<usize>,
    pub member: String,
    order: usize,
    locals: BTreeMap<String, Typed>,
}

/// Records what every own function's and variable's code does.
pub fn all(types: &Types<'_, '_>, builder: &mut Builder, routes: &Routes) {
    let index = types.index;
    for (at, module) in index.modules.iter().enumerate() {
        for info in module.functions.values() {
            function(types, builder, routes, at, None, info);
        }
        for info in module.variables.values() {
            value(types, builder, at, None, info);
        }
    }
    for (at, class) in index.classes.iter().enumerate() {
        for info in class.methods.values() {
            function(types, builder, routes, class.module, Some(at), info);
        }
        for variable in &class.class.variables {
            if let Some(info) = class.fields.get(variable.name.as_str()) {
                value(types, builder, class.module, Some(at), info);
            }
        }
    }
}

fn function(types: &Types<'_, '_>, builder: &mut Builder, routes: &Routes, module: usize, class: Option<usize>, info: &FnInfo<'_>) {
    let mut flow = Flow::new(types, builder, module, class, info.id.clone());
    for (at, dependency) in routes.dependencies.get(&info.id).into_iter().flatten() {
        flow.depend(*at, dependency);
    }
    flow.parameters(info.function);
    for statement in &info.function.body {
        flow.walk(statement, None);
    }
}

/// A variable's initializer: `engine = create_engine(…)` reads what it is built from.
fn value(types: &Types<'_, '_>, builder: &mut Builder, module: usize, class: Option<usize>, info: &FieldInfo<'_>) {
    let Some(value) = info.value else { return };
    let mut flow = Flow::new(types, builder, module, class, info.id.clone());
    flow.walk(value, None);
}

impl<'i, 'a> Flow<'i, 'a> {
    fn new(types: &'i Types<'i, 'a>, builder: &'i mut Builder, module: usize, class: Option<usize>, member: String) -> Self {
        Flow {
            types,
            builder,
            module,
            class,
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
            module: self.module,
            class: self.class,
            locals: &self.locals,
        }
    }

    pub fn typed(&self, expr: &Expr) -> Typed {
        self.types.typed(&self.place(), expr)
    }

    pub fn known(&self, expr: &Expr) -> Option<String> {
        effects::known(self.types, &self.place(), expr)
    }

    /// An address as far as it is known: unknown parts as `{expression}`.
    pub fn address(&self, expr: &Expr) -> String {
        effects::template(self.types, &self.place(), expr, 0).0
    }

    pub fn tables(&self, arguments: &[super::ir::Argument]) -> Vec<String> {
        effects::tables_of(self.types, &self.place(), arguments)
    }

    /// The parameters' types, and the dependencies their annotations and defaults make FastAPI call.
    fn parameters(&mut self, function: &Function) {
        let is_static = function.decorators.iter().any(|d| d.dotted().is_some_and(|n| n == "staticmethod"));
        let is_class = function.decorators.iter().any(|d| d.dotted().is_some_and(|n| n == "classmethod"));
        for (at, parameter) in function.parameters.iter().enumerate() {
            if at == 0
                && !is_static
                && let Some(class) = self.class
            {
                let typed = if is_class { Typed::Class(class) } else { Typed::Instance(class) };
                self.locals.insert(parameter.name.clone(), typed);
                continue;
            }
            let mut typed = parameter
                .annotation
                .as_ref()
                .map_or(Typed::Unknown, |a| self.types.annotation(self.module, a));
            if let Some(annotation) = &parameter.annotation {
                for (module, dependency) in self.types.dependencies(self.module, annotation) {
                    self.depend(module, &dependency);
                }
            }
            if let Some(default) = &parameter.default {
                for dependency in super::types::depended(default) {
                    if typed == Typed::Unknown
                        && let Callee::Own(scope, name) = self.types.callee(&self.place(), &dependency)
                    {
                        typed = self.types.returns(scope, &name);
                    }
                    self.depend(self.module, &dependency);
                }
            }
            self.locals.insert(parameter.name.clone(), typed);
        }
    }

    /// A dependency FastAPI calls before the function, named in the module `at`.
    fn depend(&mut self, at: usize, dependency: &Expr) {
        let empty = BTreeMap::new();
        let place = Place {
            module: at,
            class: None,
            locals: &empty,
        };
        match self.types.callee(&place, dependency) {
            Callee::Own(scope, name) => self.calls_function(scope, &name),
            Callee::Construct(class) => self.construct(class),
            _ => {}
        }
    }

    /// Records a call of what an expression names, as a task given to `add_task` is called.
    pub fn call_target(&mut self, expr: &Expr) {
        match self.types.callee(&self.place(), expr) {
            Callee::Own(scope, name) => self.calls_function(scope, &name),
            Callee::Construct(class) => self.construct(class),
            _ => {}
        }
    }

    fn walk(&mut self, expr: &Expr, parent: Option<&Expr>) {
        match expr {
            Expr::Assign(targets, annotation, value) => {
                self.walk(value, Some(expr));
                for target in targets {
                    self.bind(target, annotation.as_deref(), value);
                }
            }
            Expr::Update(target, value) => {
                self.walk(value, Some(expr));
                self.write(target, None);
                if let Expr::Attr(object, _) = &**target {
                    self.walk(object, Some(&**target));
                }
            }
            Expr::Bind(name, value) => {
                if let Some(value) = value {
                    self.walk(value, Some(expr));
                }
                let typed = value.as_ref().map_or(Typed::Unknown, |v| self.typed(v));
                self.locals.insert(name.clone(), typed);
            }
            Expr::Lambda(parameters, body) => {
                for parameter in parameters {
                    self.locals.insert(parameter.clone(), Typed::Unknown);
                }
                self.walk(body, Some(expr));
            }
            Expr::Call(function, arguments) => {
                // The receiver's own code runs first: `self.repo.find(…)` reads `repo`.
                if let Expr::Attr(object, _) = &**function {
                    self.walk(object, Some(&**function));
                }
                for argument in arguments {
                    self.walk(&argument.value, Some(expr));
                }
                self.call(function, arguments);
            }
            Expr::Name(_) | Expr::Attr(..) => {
                self.access(expr, parent);
                if let Expr::Attr(object, _) = expr {
                    self.walk(object, Some(expr));
                }
            }
            _ => {
                for child in expr.children() {
                    self.walk(child, Some(expr));
                }
            }
        }
    }

    /// `target = value`: a local takes the value's type; an attribute is written.
    fn bind(&mut self, target: &Expr, annotation: Option<&Expr>, value: &Expr) {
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

    fn call(&mut self, function: &Expr, arguments: &[super::ir::Argument]) {
        let callee = self.types.callee(&self.place(), function);
        match &callee {
            Callee::Own(scope, name) => self.calls_function(*scope, name),
            Callee::Construct(class) => self.construct(*class),
            _ => effects::call(self, &callee, arguments),
        }
    }

    fn calls(&mut self, target: &str) {
        let order = self.order;
        self.order += 1;
        let member = self.member.clone();
        self.builder
            .link("calls", &member, target, &order.to_string(), json!({"order": order}));
    }

    fn calls_function(&mut self, scope: Scope, name: &str) {
        if let Some(info) = self.index().function(scope, name) {
            let id = info.id.clone();
            self.calls(&id);
        }
    }

    /// Constructing an own class calls its `__init__`, its own or one it inherits.
    fn construct(&mut self, class: usize) {
        if let Some((_, init)) = self.index().method(class, "__init__") {
            let id = init.id.clone();
            self.calls(&id);
        }
    }

    pub fn persists(&mut self, entity: usize, operation: &str) {
        let target = self.index().classes[entity].id.clone();
        let member = self.member.clone();
        self.builder
            .link("persists", &member, &target, operation, json!({"operation": operation}));
    }

    /// The own attribute or module variable an expression means, unless a local hides it.
    fn member_of(&self, expr: &Expr) -> Option<&'i FieldInfo<'a>> {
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
    fn write(&mut self, target: &Expr, value: Option<&Expr>) {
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

    pub fn is_enum(&self, class: usize) -> bool {
        super::declare::kind(self.index(), class) == "enum"
    }

    /// Reading an attribute or module variable; a property read calls it.
    fn access(&mut self, expr: &Expr, parent: Option<&Expr>) {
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
