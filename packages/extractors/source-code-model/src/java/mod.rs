//! Java sources read into the JVM model's shape (`jvm::ir`) with tree-sitter's Java grammar.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use crate::Source;
use crate::jvm::ir::{Annotation, Expr, Field, File, Method, Parameter, Span, Supertype, Type};
use crate::model::{dedented, digest};
use crate::syntax::{child_of_kind, field_text, fields, named, text};

mod expressions;
mod types;

/// Reads a Java source file.
pub fn lower(source: &Source) -> Result<File> {
    let mut parser = Parser::new();
    parser
        .set_language(&tree_sitter_java::LANGUAGE.into())
        .map_err(|error| anyhow!("The Java grammar could not load: {error}"))?;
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
    for node in named(tree.root_node()) {
        match node.kind() {
            "package_declaration" => {
                if let Some(name) = named(node)
                    .into_iter()
                    .find(|n| matches!(n.kind(), "scoped_identifier" | "identifier"))
                {
                    file.package = reader.text(name).to_owned();
                }
            }
            "import_declaration" => reader.import(&mut file, node),
            kind if type_kind(kind).is_some() => {
                if let Some(ty) = reader.ty(node, false) {
                    file.types.push(ty);
                }
            }
            _ => {}
        }
    }
    Ok(file)
}

/// The kinds of type declarations and what each is called in the model.
fn type_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "class_declaration" => Some("class"),
        "interface_declaration" => Some("interface"),
        "enum_declaration" => Some("enum"),
        "record_declaration" => Some("record"),
        "annotation_type_declaration" => Some("annotation"),
        _ => None,
    }
}

pub fn span(node: Node<'_>) -> Span {
    let (start, end) = (node.start_position(), node.end_position());
    Span {
        start: (start.row, start.column),
        end: (end.row, end.column),
    }
}

struct Reader<'s> {
    source: &'s str,
}

impl<'s> Reader<'s> {
    fn text(&self, node: Node<'_>) -> &'s str {
        text(node, self.source)
    }

    fn field_text(&self, node: Node<'_>, field: &str) -> Option<&'s str> {
        field_text(node, field, self.source)
    }

    fn import(&self, file: &mut File, node: Node<'_>) {
        let all = self.text(node);
        if all.contains("static ") {
            return;
        }
        let Some(name) = named(node)
            .into_iter()
            .find(|n| matches!(n.kind(), "scoped_identifier" | "identifier"))
        else {
            return;
        };
        let name = self.text(name).to_owned();
        if child_of_kind(node, "asterisk").is_some() || all.trim_end_matches(';').trim_end().ends_with(".*") {
            file.wildcards.push(name);
        } else if let Some(simple) = name.rsplit('.').next() {
            file.imports.insert(simple.to_owned(), name.clone());
        }
    }

    fn modifiers(&self, node: Node<'_>) -> Vec<&'s str> {
        child_of_kind(node, "modifiers")
            .map(|m| self.text(m).split_whitespace().collect())
            .unwrap_or_default()
    }

    /// Accessibility as the model names it: `Internal` for package-private; an interface's members are public.
    fn accessibility(&self, node: Node<'_>, in_interface: bool) -> &'static str {
        let modifiers = self.modifiers(node);
        if modifiers.contains(&"public") || in_interface {
            "Public"
        } else if modifiers.contains(&"protected") {
            "Protected"
        } else if modifiers.contains(&"private") {
            "Private"
        } else {
            "Internal"
        }
    }

    fn annotations(&self, node: Node<'_>) -> Vec<Annotation> {
        let Some(modifiers) = child_of_kind(node, "modifiers") else {
            return Vec::new();
        };
        named(modifiers)
            .into_iter()
            .filter(|n| matches!(n.kind(), "annotation" | "marker_annotation"))
            .filter_map(|n| {
                let name = self.field_text(n, "name")?;
                let arguments = n
                    .child_by_field_name("arguments")
                    .map(|list| self.arguments(list))
                    .unwrap_or_default();
                Some(Annotation {
                    name: name.rsplit('.').next().unwrap_or(name).to_owned(),
                    arguments,
                })
            })
            .collect()
    }

    fn arguments(&self, list: Node<'_>) -> Vec<(Option<String>, Expr)> {
        named(list)
            .into_iter()
            .map(|argument| {
                if argument.kind() == "element_value_pair" {
                    let key = self.field_text(argument, "key").map(str::to_owned);
                    let value = argument
                        .child_by_field_name("value")
                        .map_or_else(|| Expr::Other(String::new(), vec![]), |v| self.expr(v));
                    (key, value)
                } else {
                    (None, self.expr(argument))
                }
            })
            .collect()
    }
}
