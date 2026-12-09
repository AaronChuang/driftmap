//! The types and members as entities, with their containment, heritage, composition and parameter types, and what
//! Spring's annotations say about them: the web actions and listeners flows start from, the statements a repository's
//! `@Query` runs and the requests a `@FeignClient` sends.

use serde_json::{Value, json};

use super::constant_of;
use super::index::{Index, named_types};
use super::ir::{Annotation, Expr, Field, Method, Span};
use super::spring;
use crate::model::Builder;

/// Where a declaration starts and, for a member with code, ends: a renderer reads its text there.
pub fn evidence(file: &str, span: Span, with_end: bool) -> Vec<Value> {
    let mut found = vec![json!({
        "kind": "declaration",
        "source": file,
        "location": {"line": span.start.0 + 1, "column": span.start.1 + 1},
    })];
    if with_end {
        found.push(json!({
            "kind": "declaration-end",
            "source": file,
            "location": {"line": span.end.0 + 1, "column": span.end.1 + 1},
        }));
    }
    found
}

/// Records every type and member the index holds.
pub fn all(index: &Index<'_>, builder: &mut Builder) {
    for at in 0..index.types.len() {
        ty(index, builder, at);
    }
}

fn ty(index: &Index<'_>, builder: &mut Builder, at: usize) {
    let info = &index.types[at];
    let ty = info.ty;
    let file = &index.files[info.file];
    let mut data = json!({
        "typeKind": ty.kind,
        "namespace": file.package,
        "signature": format!("{}{}", ty.name, ty.type_parameters),
        "accessibility": ty.accessibility,
        "project": file.project,
    });
    if ty.is_abstract {
        data["abstract"] = json!(true);
    }
    if ty.is_final {
        data["sealed"] = json!(true);
    }
    annotate(&mut data, &ty.annotations);
    heritage(index, builder, at, &mut data);
    builder.entity(&info.id, "type", &ty.name, data, evidence(&file.path, ty.span, false));
    if let Some(outer) = info.outer {
        builder.link("contains", &index.types[outer].id, &info.id, "type", json!({}));
    }
    let constants = |expr: &Expr| constant_of(index, info.file, Some(at), expr);
    let controller = spring::is_controller(&ty.annotations);
    let prefix = spring::prefix(&ty.annotations, &constants);
    let feign = spring::feign(&ty.annotations, &constants);
    for field in &ty.fields {
        self::field(index, builder, at, field);
    }
    for method in &ty.methods {
        let id = super::index::method_id(&info.qualified, method);
        self::method(index, builder, at, method, &id);
        if controller && let Some((route, verb)) = spring::route(&method.annotations, &prefix, &constants) {
            mark(builder, &id, "http", Some((route, verb)));
        } else if spring::is_listener(&method.annotations) {
            mark(builder, &id, "background", None);
        }
        if let Some((statement, native)) = spring::query(&method.annotations, &constants) {
            builder.statement(&id, if native { "jdbc" } else { "jpa" }, statement.as_deref());
        }
        if let Some(base) = &feign
            && let Some((path, verb)) = spring::route(&method.annotations, "", &constants)
        {
            let target = if base.is_empty() {
                path
            } else {
                format!("{}/{path}", base.trim_end_matches('/'))
            };
            builder.contact(&id, verb.as_deref(), &target, "spring-cloud-openfeign");
        }
    }
}

/// `extends` and `implements`: links to own supertypes, and the names of external ones in `data`.
fn heritage(index: &Index<'_>, builder: &mut Builder, at: usize, data: &mut Value) {
    let info = &index.types[at];
    let mut interfaces = Vec::new();
    for supertype in &info.ty.supertypes {
        match index.resolve(&supertype.written, info.file, info.outer.or(Some(at))) {
            Some(target) => {
                let kind = if supertype.base { "inherits" } else { "implements" };
                builder.link(
                    kind,
                    &info.id,
                    &index.types[target].id,
                    if supertype.base { "base" } else { "interface" },
                    json!({}),
                );
            }
            None if supertype.base => data["base"] = json!(supertype.written),
            None => interfaces.push(supertype.written.clone()),
        }
    }
    if !interfaces.is_empty() {
        data["interfaces"] = json!(interfaces);
    }
}

fn field(index: &Index<'_>, builder: &mut Builder, at: usize, field: &Field) {
    let info = &index.types[at];
    let id = super::index::field_id(&info.qualified, &field.name);
    let mut data = json!({
        "memberKind": field.kind,
        "signature": field.signature,
        "type": field.type_text,
        "accessibility": field.accessibility,
    });
    if field.is_static {
        data["static"] = json!(true);
    }
    if let Some(hash) = &field.hash {
        data["sourceHash"] = json!(hash);
    }
    annotate(&mut data, &field.annotations);
    builder.entity(
        &id,
        "member",
        &field.name,
        data,
        evidence(&index.files[info.file].path, field.span, field.hash.is_some()),
    );
    builder.link("contains", &info.id, &id, "member", json!({}));
    // A data member of an own type composes it.
    for written in named_types(&field.type_text) {
        if let Some(target) = index.resolve(&written, info.file, Some(at)) {
            builder.link("holds", &info.id, &index.types[target].id, &field.name, json!({"member": id}));
        }
    }
}

fn method(index: &Index<'_>, builder: &mut Builder, at: usize, method: &Method, id: &str) {
    let info = &index.types[at];
    let constructor = method.name == "<init>";
    let mut data = json!({
        "memberKind": if constructor { "constructor" } else { "method" },
        "signature": method.signature,
        "accessibility": method.accessibility,
    });
    if let Some(returns) = &method.returns {
        data["returns"] = json!(returns);
    }
    if method.is_static {
        data["static"] = json!(true);
    }
    if let Some(hash) = &method.hash {
        data["sourceHash"] = json!(hash);
    }
    annotate(&mut data, &method.annotations);
    let label = if constructor { info.ty.name.as_str() } else { method.name.as_str() };
    builder.entity(
        id,
        "member",
        label,
        data,
        evidence(&index.files[info.file].path, method.span, method.body.is_some()),
    );
    builder.link("contains", &info.id, id, "member", json!({}));
    // A parameter of an own type is a dependency.
    for parameter in &method.parameters {
        for written in named_types(&parameter.type_text) {
            if let Some(target) = index.resolve(&written, info.file, Some(at)) {
                builder.link("uses", &info.id, &index.types[target].id, "parameter", json!({}));
            }
        }
    }
}

/// The names of a declaration's annotations, when it has any: a renderer tells by them what a framework calls or fills.
fn annotate(data: &mut Value, annotations: &[Annotation]) {
    if !annotations.is_empty() {
        data["annotations"] = json!(annotations.iter().map(|a| a.name.as_str()).collect::<Vec<_>>());
    }
}

/// Marks a member a flow starts from: a web action, with its route and method, or a listener.
fn mark(builder: &mut Builder, id: &str, entry: &str, route: Option<(String, Option<String>)>) {
    let Some(data) = builder.data_mut(id) else { return };
    data.insert("entry".to_owned(), json!(entry));
    if let Some((route, verb)) = route {
        data.insert("route".to_owned(), json!(route));
        if let Some(verb) = verb {
            data.insert("httpMethod".to_owned(), json!(verb));
        }
    }
}
