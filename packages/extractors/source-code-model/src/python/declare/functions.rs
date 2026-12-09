//! A function or method as a member: its signature, decorators, the flow FastAPI or a task decorator starts at it,
//! and the own types its parameters are annotated with.

use super::*;

pub(super) fn function(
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
pub(super) fn mentioned(expr: &Expr) -> Vec<Expr> {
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
