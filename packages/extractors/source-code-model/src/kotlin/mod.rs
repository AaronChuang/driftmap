//! Kotlin sources read into the JVM model's shape (`jvm::ir`) with tree-sitter's Kotlin grammar. A file's top-level
//! functions and properties are the members of its facade class (`OrdersKt`), as the compiler makes them; a companion
//! object's members are its class's static members; a data class is a record.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use crate::Source;
use crate::jvm::ir::{Annotation, Code, Expr, Field, File, Method, Parameter, Supertype, Type};
use crate::model::{dedented, digest};
use crate::syntax::span;
use crate::syntax::unescape;
use crate::syntax::{child_of_kind, children, named, text};

mod expressions;
mod members;
mod strings;
mod types;

/// Reads a Kotlin source file.
pub fn lower(source: &Source) -> Result<File> {
    let mut parser = Parser::new();
    parser
        .set_language(&tree_sitter_kotlin_ng::LANGUAGE.into())
        .map_err(|error| anyhow!("The Kotlin grammar could not load: {error}"))?;
    let tree = parser
        .parse(&source.text, None)
        .ok_or_else(|| anyhow!("{} could not be parsed", source.path))?;
    let reader = Reader { source: &source.text };
    let mut file = File {
        path: source.path.clone(),
        package: String::new(),
        imports: BTreeMap::new(),
        wildcards: Vec::new(),
        project: source.project.clone(),
        types: Vec::new(),
    };
    let stem = source.path.rsplit('/').next().unwrap_or(&source.path).trim_end_matches(".kt");
    let mut facade = reader.empty(&format!("{stem}Kt"), "module", tree.root_node());
    for node in named(tree.root_node()) {
        match node.kind() {
            "package_header" => {
                if let Some(name) = child_of_kind(node, "qualified_identifier").or_else(|| child_of_kind(node, "identifier")) {
                    file.package = reader.text(name).to_owned();
                }
            }
            "import" => reader.import(&mut file, node),
            "class_declaration" | "object_declaration" => {
                if let Some(ty) = reader.ty(node) {
                    file.types.push(ty);
                }
            }
            "function_declaration" => {
                if let Some(mut method) = reader.method(node) {
                    method.is_static = true;
                    facade.methods.push(method);
                }
            }
            "property_declaration" => {
                for mut field in reader.properties(node) {
                    field.is_static = true;
                    facade.fields.push(field);
                }
            }
            _ => {}
        }
    }
    if !facade.methods.is_empty() || !facade.fields.is_empty() {
        file.types.push(facade);
    }
    Ok(file)
}

struct Reader<'s> {
    source: &'s str,
}

/// Whether a node is a type as written.
fn is_type(node: Node<'_>) -> bool {
    matches!(
        node.kind(),
        "user_type" | "nullable_type" | "non_nullable_type" | "function_type" | "parenthesized_type" | "dynamic"
    )
}

impl<'s> Reader<'s> {
    fn text(&self, node: Node<'_>) -> &'s str {
        text(node, self.source)
    }

    fn empty(&self, name: &str, kind: &'static str, node: Node<'_>) -> Type {
        Type {
            name: name.to_owned(),
            kind,
            type_parameters: String::new(),
            supertypes: Vec::new(),
            annotations: Vec::new(),
            accessibility: "Public",
            is_abstract: false,
            is_final: true,
            fields: Vec::new(),
            methods: Vec::new(),
            nested: Vec::new(),
            span: span(node),
        }
    }

    fn import(&self, file: &mut File, node: Node<'_>) {
        let Some(name) = child_of_kind(node, "qualified_identifier").or_else(|| child_of_kind(node, "identifier")) else {
            return;
        };
        let qualified = self.text(name).to_owned();
        if self.text(node).trim_end().ends_with(".*") {
            file.wildcards.push(qualified);
            return;
        }
        let alias = named(node).into_iter().rev().find(|n| n.kind() == "identifier" && *n != name);
        let local = alias.map_or_else(
            || qualified.rsplit('.').next().unwrap_or(&qualified).to_owned(),
            |a| self.text(a).to_owned(),
        );
        file.imports.insert(local, qualified);
    }

    /// A declaration's modifier words (`private`, `override`, `data`, …), without its annotations.
    fn modifiers(&self, node: Node<'_>) -> Vec<&'s str> {
        child_of_kind(node, "modifiers")
            .map(|m| {
                named(m)
                    .into_iter()
                    .filter(|n| n.kind() != "annotation")
                    .map(|n| self.text(n))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn accessibility(&self, node: Node<'_>) -> &'static str {
        let modifiers = self.modifiers(node);
        if modifiers.contains(&"private") {
            "Private"
        } else if modifiers.contains(&"protected") {
            "Protected"
        } else if modifiers.contains(&"internal") {
            "Internal"
        } else {
            "Public"
        }
    }

    fn annotations(&self, node: Node<'_>) -> Vec<Annotation> {
        let Some(modifiers) = child_of_kind(node, "modifiers") else {
            return Vec::new();
        };
        named(modifiers)
            .into_iter()
            .filter(|n| n.kind() == "annotation")
            .filter_map(|n| self.annotation(n))
            .collect()
    }

    fn annotation(&self, node: Node<'_>) -> Option<Annotation> {
        let invocation = child_of_kind(node, "constructor_invocation");
        let ty = invocation.map_or_else(
            || named(node).into_iter().find(|n| is_type(*n)),
            |i| named(i).into_iter().find(|n| is_type(*n)),
        )?;
        let name = self.text(ty);
        let arguments = invocation
            .and_then(|i| child_of_kind(i, "value_arguments"))
            .map(|list| self.arguments(list))
            .unwrap_or_default();
        Some(Annotation {
            name: name.rsplit('.').next().unwrap_or(name).to_owned(),
            arguments,
        })
    }

    /// Call or annotation arguments, each with its name when it has one (`path = "/x"`).
    fn arguments(&self, list: Node<'_>) -> Vec<(Option<String>, Expr)> {
        named(list)
            .into_iter()
            .filter(|n| n.kind() == "value_argument")
            .map(|argument| {
                let parts = named(argument);
                let name = (parts.len() > 1 && parts[0].kind() == "identifier").then(|| self.text(parts[0]).to_owned());
                let value = parts.last().map_or_else(|| Expr::Other(String::new(), vec![]), |v| self.expr(*v));
                (name, value)
            })
            .collect()
    }
}
