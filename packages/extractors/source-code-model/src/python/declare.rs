//! The modules, classes and members as entities, with their containment, heritage, composition and parameter types,
//! and the flows FastAPI's routes and task decorators start.

use serde_json::{Value, json};

use super::fastapi::Routes;
use super::index::{ClassInfo, FieldInfo, FnInfo, Index, Scope, Symbol};
use super::ir::{Expr, Function, Variable};
use super::types::{Typed, Types, last};
use crate::jvm::declare::evidence;
use crate::model::Builder;

/// Bases that make a class an enum, an interface or abstract.
const ENUMS: &[&str] = &["Enum", "IntEnum", "StrEnum", "Flag", "IntFlag"];
const INTERFACES: &[&str] = &["Protocol"];
const ABSTRACT: &[&str] = &["ABC"];

/// Records every module and class the index holds.
pub fn all(index: &Index<'_>, builder: &mut Builder, routes: &Routes) {
    for at in 0..index.modules.len() {
        module(index, builder, routes, at);
    }
    for at in 0..index.classes.len() {
        class(index, builder, routes, at);
    }
}

/// A Python name's accessibility: a leading underscore is private by convention; `__dunder__` names are public.
fn accessibility(name: &str) -> &'static str {
    if name.starts_with('_') && !(name.starts_with("__") && name.ends_with("__")) {
        "Private"
    } else {
        "Public"
    }
}

/// A module with functions or variables is a type of its package, holding them, as Kotlin's file facades are.
fn module(index: &Index<'_>, builder: &mut Builder, routes: &Routes, at: usize) {
    let info = &index.modules[at];
    let file = info.file;
    if file.functions.is_empty() && file.variables.is_empty() {
        return;
    }
    let data = json!({
        "typeKind": "module",
        "namespace": file.package,
        "signature": file.module,
        "accessibility": "Public",
        "project": file.project,
    });
    let label = last(&file.module);
    builder.entity(
        &info.id,
        "type",
        label,
        data,
        vec![json!({"kind": "declaration", "source": file.path, "location": {"line": 1, "column": 1}})],
    );
    for variable in &file.variables {
        if let Some(field) = info.variables.get(variable.name.as_str()) {
            self::variable(index, builder, at, &info.id, variable, field, true);
        }
    }
    for function in &file.functions {
        if let Some(fn_info) = info.functions.get(function.name.as_str()) {
            self::function(index, builder, routes, at, &info.id, None, fn_info);
        }
    }
}

/// What kind of type a class is, by its bases.
pub fn kind(index: &Index<'_>, class: usize) -> &'static str {
    let names: Vec<String> = index
        .lineage(class)
        .into_iter()
        .flat_map(|at| index.classes[at].class.bases.iter().filter_map(Expr::dotted).collect::<Vec<_>>())
        .collect();
    if names.iter().any(|n| ENUMS.contains(&last(n))) {
        "enum"
    } else if names.iter().any(|n| INTERFACES.contains(&last(n))) {
        "interface"
    } else {
        "class"
    }
}

fn class(index: &Index<'_>, builder: &mut Builder, routes: &Routes, at: usize) {
    let info = &index.classes[at];
    let file = index.modules[info.module].file;
    let mut data = json!({
        "typeKind": kind(index, at),
        "namespace": file.package,
        "signature": info.class.name,
        "accessibility": accessibility(&info.class.name),
        "project": file.project,
    });
    if info
        .class
        .bases
        .iter()
        .any(|b| b.dotted().is_some_and(|d| ABSTRACT.contains(&last(&d))))
    {
        data["abstract"] = json!(true);
    }
    heritage(index, builder, at, &mut data);
    builder.entity(
        &info.id,
        "type",
        &info.class.name,
        data,
        evidence(&file.path, info.class.span, false),
    );
    if let Some(outer) = info.outer {
        builder.link("contains", &index.classes[outer].id, &info.id, "type", json!({}));
    }
    for variable in &info.class.variables {
        if let Some(field) = info.fields.get(variable.name.as_str()) {
            self::variable(index, builder, info.module, &info.id, variable, field, false);
        }
    }
    attributes(index, builder, at, info);
    for function in &info.class.functions {
        if let Some(fn_info) = info.methods.get(function.name.as_str()) {
            self::function(index, builder, routes, info.module, &info.id, Some(at), fn_info);
        }
    }
}

/// Bases: links to own classes, and the names of a package's in `data`.
fn heritage(index: &Index<'_>, builder: &mut Builder, at: usize, data: &mut Value) {
    let info = &index.classes[at];
    let mut foreign = Vec::new();
    for base in &info.class.bases {
        match index.resolve(info.module, base) {
            Symbol::Class(own) if own != at => builder.link("inherits", &info.id, &index.classes[own].id, "base", json!({})),
            _ => {
                if let Some(name) = base.dotted() {
                    foreign.push(name);
                }
            }
        }
    }
    if let Some((first, rest)) = foreign.split_first() {
        data["base"] = json!(first);
        if !rest.is_empty() {
            data["interfaces"] = json!(rest);
        }
    }
}

fn variable(
    index: &Index<'_>,
    builder: &mut Builder,
    module: usize,
    owner: &str,
    variable: &Variable,
    field: &FieldInfo<'_>,
    is_static: bool,
) {
    let file = index.modules[module].file;
    let signature = match &variable.annotation_text {
        Some(annotation) => format!("{}: {annotation}", variable.name),
        None => variable.name.clone(),
    };
    let mut data = json!({
        "memberKind": "field",
        "signature": signature,
        "accessibility": accessibility(&variable.name),
    });
    if let Some(annotation) = &variable.annotation_text {
        data["type"] = json!(annotation);
    }
    if is_static {
        data["static"] = json!(true);
    }
    if let Some(hash) = &variable.hash {
        data["sourceHash"] = json!(hash);
    }
    builder.entity(
        &field.id,
        "member",
        &variable.name,
        data,
        evidence(&file.path, variable.span, variable.hash.is_some()),
    );
    builder.link("contains", owner, &field.id, "member", json!({}));
    holds(index, builder, module, owner, &variable.name, &field.id, field.annotation, None);
}

/// The attributes `__init__` assigns to `self` that the class body doesn't declare.
fn attributes(index: &Index<'_>, builder: &mut Builder, at: usize, info: &ClassInfo<'_>) {
    let Some(init) = info.class.functions.iter().find(|f| f.name == "__init__") else {
        return;
    };
    let file = index.modules[info.module].file;
    for (name, field) in &info.fields {
        if info.class.variables.iter().any(|v| v.name == *name) {
            continue;
        }
        let data = json!({
            "memberKind": "field",
            "signature": name,
            "accessibility": accessibility(name),
        });
        builder.entity(&field.id, "member", name, data, evidence(&file.path, init.span, false));
        builder.link("contains", &info.id, &field.id, "member", json!({}));
        // Without an annotation, the class its value constructs: `self.payments = PaymentClient()`.
        let inferred = match (Types { index }).variable(Scope::Class(at), name, 0) {
            Typed::Instance(class) => Some(class),
            _ => None,
        };
        holds(index, builder, info.module, &info.id, name, &field.id, field.annotation, inferred);
    }
}

/// An attribute annotated with an own class, or assigned one, composes it.
#[allow(clippy::too_many_arguments)]
fn holds(
    index: &Index<'_>,
    builder: &mut Builder,
    module: usize,
    owner: &str,
    name: &str,
    id: &str,
    annotation: Option<&Expr>,
    inferred: Option<usize>,
) {
    let mut targets: Vec<usize> = annotation
        .map(mentioned)
        .unwrap_or_default()
        .iter()
        .filter_map(|named| match index.resolve(module, named) {
            Symbol::Class(target) => Some(target),
            _ => None,
        })
        .collect();
    targets.extend(inferred);
    for target in targets {
        builder.link("holds", owner, &index.classes[target].id, name, json!({"member": id}));
    }
}

fn function(
    index: &Index<'_>,
    builder: &mut Builder,
    routes: &Routes,
    module: usize,
    owner: &str,
    class: Option<usize>,
    info: &FnInfo<'_>,
) {
    let function: &Function = info.function;
    let file = index.modules[module].file;
    let constructor = class.is_some() && function.name == "__init__";
    let mut data = json!({
        "memberKind": if constructor { "constructor" } else { "method" },
        "signature": function.signature,
        "accessibility": accessibility(&function.name),
        "sourceHash": function.hash,
    });
    if let Some(returns) = &function.returns_text {
        data["returns"] = json!(returns);
    }
    let annotations: Vec<String> = function.decorators.iter().filter_map(decorator_name).collect();
    if !annotations.is_empty() {
        data["annotations"] = json!(annotations);
    }
    let decorated = |name: &str| function.decorators.iter().any(|d| d.dotted().is_some_and(|n| n == name));
    if class.is_none() || decorated("staticmethod") || decorated("classmethod") {
        data["static"] = json!(true);
    }
    if let Some(entry) = routes.entries.get(&info.id) {
        data["entry"] = json!(entry.kind);
        if let Some(route) = &entry.route {
            data["route"] = json!(route);
        }
        if let Some(method) = &entry.method {
            data["httpMethod"] = json!(method);
        }
    }
    let label = match class {
        Some(class) if constructor => index.classes[class].class.name.as_str(),
        _ => function.name.as_str(),
    };
    builder.entity(&info.id, "member", label, data, evidence(&file.path, function.span, true));
    builder.link("contains", owner, &info.id, "member", json!({}));
    // A parameter of an own class is a dependency.
    for parameter in &function.parameters {
        let Some(annotation) = &parameter.annotation else { continue };
        let mut targets: Vec<usize> = mentioned(annotation)
            .iter()
            .filter_map(|named| match index.resolve(module, named) {
                Symbol::Class(target) => Some(target),
                _ => None,
            })
            .collect();
        // An alias: `CurrentUser = Annotated[User, Depends(…)]`.
        if let Typed::Instance(target) = (Types { index }).annotation(module, annotation) {
            targets.push(target);
        }
        for target in targets {
            builder.link("uses", owner, &index.classes[target].id, "parameter", json!({}));
        }
    }
}

/// The dotted names an annotation mentions: `list["Item"]` mentions `list` and `Item`.
fn mentioned(expr: &Expr) -> Vec<Expr> {
    match expr {
        Expr::Name(_) | Expr::Attr(..) if expr.dotted().is_some() => vec![expr.clone()],
        _ => expr.children().into_iter().flat_map(mentioned).collect(),
    }
}

/// A decorator's last name, called or not: `field_validator` for `@field_validator("name")`, `cached` for
/// `@functools.cached`. A renderer tells by it what a framework calls.
fn decorator_name(decorator: &Expr) -> Option<String> {
    let named = match decorator {
        Expr::Call(callee, _) => callee.dotted(),
        other => other.dotted(),
    }?;
    Some(named.rsplit('.').next().unwrap_or(&named).to_owned())
}
