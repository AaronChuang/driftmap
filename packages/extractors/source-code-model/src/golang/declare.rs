//! The packages, types and members as entities, with containment, embedding, implicit interface implementations,
//! composition and parameter types, and the routes handlers serve.

use serde_json::{Value, json};

use super::flow::is_enum;
use super::index::{FnInfo, Index, package_id};
use super::ir::{Kind, TypeRef};
use super::routes::Routes;
use crate::jvm::declare::evidence;
use crate::model::Builder;

/// Records every package and type the index holds.
pub fn all(index: &Index<'_>, builder: &mut Builder, routes: &Routes) {
    for path in index.packages.keys() {
        package(index, builder, routes, path);
    }
    for at in 0..index.types.len() {
        ty(index, builder, routes, at);
    }
    for (ty, interface) in index.implementations() {
        builder.link(
            "implements",
            &index.types[ty].id,
            &index.types[interface].id,
            "interface",
            json!({}),
        );
    }
}

/// An exported name starts with an upper-case letter.
fn accessibility(name: &str) -> &'static str {
    if name.starts_with(char::is_uppercase) {
        "Public"
    } else {
        "Private"
    }
}

/// A package with functions or variables is a type of its own namespace holding them.
fn package(index: &Index<'_>, builder: &mut Builder, routes: &Routes, path: &str) {
    let info = &index.packages[path];
    if info.functions.is_empty() && info.variables.is_empty() {
        return;
    }
    let file = &index.files[info.files[0]];
    let data = json!({
        "typeKind": "module",
        "namespace": file.namespace,
        "signature": path,
        "accessibility": "Public",
        "project": file.project,
    });
    let source = json!({"kind": "declaration", "source": file.path, "location": {"line": 1, "column": 1}});
    builder.entity(&package_id(path), "type", &info.name, data, vec![source]);
    for variable in info.variables.values() {
        let declared = &index.files[variable.file];
        let v = variable.variable;
        let mut data = json!({
            "memberKind": "field",
            "signature": match &v.text { Some(t) => format!("{}: {t}", v.name), None => v.name.clone() },
            "accessibility": accessibility(&v.name),
            "static": true,
        });
        if let Some(text) = &v.text {
            data["type"] = json!(text);
        }
        if let Some(hash) = &v.hash {
            data["sourceHash"] = json!(hash);
        }
        builder.entity(
            &variable.id,
            "member",
            &v.name,
            data,
            evidence(&declared.path, v.span, v.hash.is_some()),
        );
        builder.link("contains", &info.id, &variable.id, "member", json!({}));
    }
    for function in info.functions.values() {
        self::function(index, builder, routes, &info.id, function, false);
    }
}

fn ty(index: &Index<'_>, builder: &mut Builder, routes: &Routes, at: usize) {
    let info = &index.types[at];
    let file = &index.files[info.file];
    let kind = match info.decl.kind {
        Kind::Interface => "interface",
        Kind::Struct => "class",
        Kind::Other if is_enum(index, at) => "enum",
        Kind::Other => "class",
    };
    let mut data = json!({
        "typeKind": kind,
        "namespace": file.namespace,
        "signature": info.decl.name,
        "accessibility": accessibility(&info.decl.name),
        "project": file.project,
    });
    embedding(index, builder, at, &mut data);
    builder.entity(&info.id, "type", &info.decl.name, data, evidence(&file.path, info.decl.span, false));
    for (id, field) in info.fields.values() {
        // An embedded field is a field too, named for its type: `s.ArticleModel`.
        let mut data = json!({
            "memberKind": "field",
            "signature": if field.embedded { field.text.clone() } else { format!("{}: {}", field.name, field.text) },
            "type": field.text,
            "accessibility": accessibility(&field.name),
        });
        if field.embedded {
            data["embedded"] = json!(true);
        }
        builder.entity(id, "member", &field.name, data, evidence(&file.path, field.span, false));
        builder.link("contains", &info.id, id, "member", json!({}));
        if field.embedded {
            continue;
        }
        // A field of an own type composes it.
        for target in own_types(index, info.file, &field.ty) {
            builder.link("holds", &info.id, &index.types[target].id, &field.name, json!({"member": id}));
        }
    }
    for (id, spec) in info.specs.values() {
        let mut data = json!({
            "memberKind": "method",
            "signature": spec.signature,
            "accessibility": accessibility(&spec.name),
            "abstract": true,
        });
        if let Some(results) = &spec.results_text {
            data["returns"] = json!(results);
        }
        builder.entity(id, "member", &spec.name, data, evidence(&file.path, spec.span, false));
        builder.link("contains", &info.id, id, "member", json!({}));
    }
    for method in info.methods.values() {
        function(index, builder, routes, &info.id, method, true);
    }
}

/// Embedded fields: links to own types, the names of a package's in `data`.
fn embedding(index: &Index<'_>, builder: &mut Builder, at: usize, data: &mut Value) {
    let info = &index.types[at];
    let mut foreign = Vec::new();
    for field in info.decl.fields.iter().filter(|f| f.embedded) {
        match index.named(info.file, &field.ty) {
            Some(own) if own != at => builder.link("inherits", &info.id, &index.types[own].id, "base", json!({})),
            _ => foreign.push(field.text.trim_start_matches('*').to_owned()),
        }
    }
    if let Some((first, rest)) = foreign.split_first() {
        data["base"] = json!(first);
        if !rest.is_empty() {
            data["interfaces"] = json!(rest);
        }
    }
}

fn own_types(index: &Index<'_>, file: usize, ty: &TypeRef) -> Vec<usize> {
    ty.named()
        .into_iter()
        .filter_map(|(package, name)| index.named(file, &TypeRef::Named(package.map(str::to_owned), name.to_owned())))
        .collect()
}

fn function(index: &Index<'_>, builder: &mut Builder, routes: &Routes, owner: &str, info: &FnInfo<'_>, is_method: bool) {
    let function = info.function;
    let file = &index.files[info.file];
    let mut data = json!({
        "memberKind": "method",
        "signature": function.signature,
        "accessibility": accessibility(&function.name),
        "sourceHash": function.hash,
    });
    if let Some(results) = &function.results_text {
        data["returns"] = json!(results);
    }
    if !is_method {
        data["static"] = json!(true);
    }
    if let Some(entry) = routes.entries.get(&info.id) {
        data["entry"] = json!("http");
        data["route"] = json!(entry.route);
        if let Some(method) = &entry.method {
            data["httpMethod"] = json!(method);
        }
    }
    builder.entity(&info.id, "member", &function.name, data, evidence(&file.path, function.span, true));
    builder.link("contains", owner, &info.id, "member", json!({}));
    // A parameter of an own type is a dependency.
    for parameter in &function.parameters {
        for target in own_types(index, info.file, &parameter.ty) {
            builder.link("uses", owner, &index.types[target].id, "parameter", json!({}));
        }
    }
}
