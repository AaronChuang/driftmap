//! Java sources read into the JVM model's shape (`jvm::ir`) with tree-sitter's Java grammar.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use crate::Source;
use crate::jvm::ir::{Annotation, Expr, Field, File, Method, Parameter, Span, Supertype, Type};
use crate::model::{dedented, digest};
use crate::syntax::{child_of_kind, field_text, fields, named, text};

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

    fn ty(&self, node: Node<'_>, in_interface: bool) -> Option<Type> {
        let kind = type_kind(node.kind())?;
        let name = self.field_text(node, "name")?.to_owned();
        let modifiers = self.modifiers(node);
        let mut ty = Type {
            name,
            kind,
            type_parameters: self.field_text(node, "type_parameters").unwrap_or("").to_owned(),
            supertypes: self.supertypes(node),
            annotations: self.annotations(node),
            accessibility: self.accessibility(node, in_interface),
            is_abstract: modifiers.contains(&"abstract"),
            is_final: modifiers.contains(&"final"),
            fields: Vec::new(),
            methods: Vec::new(),
            nested: Vec::new(),
            span: span(node),
        };
        if kind == "record" {
            for parameter in node.child_by_field_name("parameters").map(named).unwrap_or_default() {
                if let (Some(component), Some(type_text)) = (self.field_text(parameter, "name"), self.field_text(parameter, "type")) {
                    ty.fields.push(Field {
                        name: component.to_owned(),
                        type_text: type_text.to_owned(),
                        kind: "property",
                        accessibility: "Public",
                        is_static: false,
                        constant: false,
                        initializer: None,
                        span: span(parameter),
                        hash: None,
                        signature: format!("{type_text} {component}"),
                        annotations: self.annotations(parameter),
                    });
                }
            }
        }
        let interface = kind == "interface" || kind == "annotation";
        for member in members(node) {
            self.member(&mut ty, member, interface);
        }
        Some(ty)
    }

    fn supertypes(&self, node: Node<'_>) -> Vec<Supertype> {
        let mut found = Vec::new();
        if let Some(superclass) = node.child_by_field_name("superclass") {
            found.extend(named(superclass).into_iter().map(|n| Supertype {
                written: self.text(n).to_owned(),
                base: true,
            }));
        }
        for clause in named(node) {
            if matches!(clause.kind(), "super_interfaces" | "extends_interfaces") {
                for list in named(clause) {
                    found.extend(named(list).into_iter().map(|n| Supertype {
                        written: self.text(n).to_owned(),
                        base: false,
                    }));
                }
            }
        }
        found
    }

    fn member(&self, ty: &mut Type, node: Node<'_>, interface: bool) {
        if type_kind(node.kind()).is_some() {
            if let Some(nested) = self.ty(node, interface) {
                ty.nested.push(nested);
            }
            return;
        }
        match node.kind() {
            "field_declaration" | "constant_declaration" => self.fields(ty, node, interface),
            "enum_constant" => {
                if let Some(name) = self.field_text(node, "name") {
                    ty.fields.push(Field {
                        name: name.to_owned(),
                        type_text: ty.name.clone(),
                        kind: "field",
                        accessibility: "Public",
                        is_static: true,
                        constant: false,
                        initializer: None,
                        span: span(node),
                        hash: None,
                        signature: name.to_owned(),
                        annotations: Vec::new(),
                    });
                }
            }
            "method_declaration" | "constructor_declaration" | "compact_constructor_declaration" => {
                if let Some(method) = self.method(node, &ty.name, interface) {
                    ty.methods.push(method);
                }
            }
            _ => {}
        }
    }

    fn fields(&self, ty: &mut Type, node: Node<'_>, interface: bool) {
        let type_text = self.field_text(node, "type").unwrap_or_default();
        let modifiers = self.modifiers(node);
        let is_static = node.kind() == "constant_declaration" || interface || modifiers.contains(&"static");
        let constant = node.kind() == "constant_declaration" || interface || (is_static && modifiers.contains(&"final"));
        for declarator in fields(node, "declarator") {
            let Some(name) = self.field_text(declarator, "name") else {
                continue;
            };
            let initializer = declarator.child_by_field_name("value").map(|value| self.expr(value));
            ty.fields.push(Field {
                name: name.to_owned(),
                type_text: type_text.to_owned(),
                kind: "field",
                accessibility: self.accessibility(node, interface),
                is_static,
                constant,
                hash: initializer.as_ref().map(|_| digest(&dedented(node, self.source))),
                initializer,
                span: span(node),
                signature: format!("{type_text} {name}"),
                annotations: self.annotations(node),
            });
        }
    }

    fn method(&self, node: Node<'_>, owner: &str, interface: bool) -> Option<Method> {
        let constructor = node.kind() != "method_declaration";
        let name = if constructor {
            "<init>".to_owned()
        } else {
            self.field_text(node, "name")?.to_owned()
        };
        let parameters = self.parameters(node);
        let returns = if constructor {
            None
        } else {
            self.field_text(node, "type").map(str::to_owned)
        };
        let label = if constructor { owner } else { name.as_str() };
        let written: Vec<String> = parameters
            .iter()
            .map(|p| format!("{}{} {}", p.type_text, if p.variadic { "..." } else { "" }, p.name))
            .collect();
        let body = node.child_by_field_name("body");
        Some(Method {
            signature: format!(
                "{}{label}({})",
                returns.as_deref().map(|r| format!("{r} ")).unwrap_or_default(),
                written.join(", ")
            ),
            name,
            parameters,
            returns,
            accessibility: self.accessibility(node, interface),
            is_static: self.modifiers(node).contains(&"static"),
            annotations: self.annotations(node),
            body: body.map(|b| named(b).into_iter().map(|statement| self.expr(statement)).collect()),
            span: span(node),
            hash: body.map(|_| digest(&dedented(node, self.source))),
        })
    }

    fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
        let Some(list) = node.child_by_field_name("parameters") else {
            return Vec::new();
        };
        named(list)
            .into_iter()
            .filter(|p| matches!(p.kind(), "formal_parameter" | "spread_parameter"))
            .map(|p| {
                let type_node = p.child_by_field_name("type").or_else(|| {
                    named(p)
                        .into_iter()
                        .find(|n| !matches!(n.kind(), "modifiers" | "variable_declarator" | "identifier"))
                });
                let name = self
                    .field_text(p, "name")
                    .or_else(|| child_of_kind(p, "variable_declarator").and_then(|d| self.field_text(d, "name")))
                    .unwrap_or("");
                Parameter {
                    type_text: type_node.map(|n| self.text(n).to_owned()).unwrap_or_default(),
                    name: name.to_owned(),
                    variadic: p.kind() == "spread_parameter",
                }
            })
            .collect()
    }

    fn all(&self, node: Node<'_>) -> Vec<Expr> {
        named(node).into_iter().map(|child| self.expr(child)).collect()
    }

    fn boxed(&self, node: Node<'_>, field: &str) -> Option<Box<Expr>> {
        node.child_by_field_name(field).map(|child| Box::new(self.expr(child)))
    }

    fn other(&self, node: Node<'_>) -> Expr {
        Expr::Other(self.text(node).to_owned(), self.all(node))
    }

    /// An expression or statement in the model's shape.
    fn expr(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            kind if type_kind(kind).is_some() => Expr::Declaration,
            "class_body" => Expr::Declaration,
            "this" => Expr::This,
            "super" => Expr::Super,
            "identifier" => Expr::Name(self.text(node).to_owned()),
            "field_access" => match (self.boxed(node, "object"), self.field_text(node, "field")) {
                (Some(object), Some(name)) => Expr::Field(object, name.to_owned()),
                _ => self.other(node),
            },
            "method_invocation" => Expr::Call {
                receiver: self.boxed(node, "object"),
                name: self.field_text(node, "name").unwrap_or_default().to_owned(),
                arguments: node.child_by_field_name("arguments").map(|a| self.all(a)).unwrap_or_default(),
            },
            "object_creation_expression" => Expr::New(
                self.field_text(node, "type").unwrap_or_default().to_owned(),
                node.child_by_field_name("arguments").map(|a| self.all(a)).unwrap_or_default(),
            ),
            "method_reference" => {
                let parts = crate::syntax::children(node);
                let receiver = parts.first().filter(|p| p.kind() != "::").map(|p| Box::new(self.expr(*p)));
                Expr::Reference(receiver, parts.last().map(|n| self.text(*n)).unwrap_or_default().to_owned())
            }
            "string_literal" => Expr::Text(string(self.text(node))),
            "binary_expression" if self.field_text(node, "operator") == Some("+") => {
                let parts: Vec<Expr> = self
                    .boxed(node, "left")
                    .into_iter()
                    .chain(self.boxed(node, "right"))
                    .map(|b| *b)
                    .collect();
                if parts.iter().any(|p| matches!(p, Expr::Text(_) | Expr::Concat(_))) {
                    Expr::Concat(
                        parts
                            .into_iter()
                            .flat_map(|p| if let Expr::Concat(inner) = p { inner } else { vec![p] })
                            .collect(),
                    )
                } else {
                    Expr::Other(self.text(node).to_owned(), parts)
                }
            }
            "parenthesized_expression" => named(node).first().map_or_else(|| self.other(node), |inner| self.expr(*inner)),
            "cast_expression" => match self.boxed(node, "value") {
                Some(value) => Expr::Cast(value, self.field_text(node, "type").unwrap_or_default().to_owned()),
                None => self.other(node),
            },
            "assignment_expression" => match (self.boxed(node, "left"), self.boxed(node, "right")) {
                (Some(left), Some(right)) => Expr::Assign(left, right),
                _ => self.other(node),
            },
            "update_expression" => named(node)
                .first()
                .map_or_else(|| self.other(node), |n| Expr::Update(Box::new(self.expr(*n)))),
            "local_variable_declaration" => {
                let type_text = self.field_text(node, "type").filter(|t| *t != "var").map(str::to_owned);
                let locals = fields(node, "declarator")
                    .into_iter()
                    .map(|d| Expr::Local {
                        name: self.field_text(d, "name").unwrap_or_default().to_owned(),
                        type_text: type_text.clone(),
                        initializer: self.boxed(d, "value"),
                    })
                    .collect();
                Expr::Other(String::new(), locals)
            }
            "resource" | "enhanced_for_statement" | "catch_formal_parameter" => {
                let name = node.child_by_field_name("name");
                let local = Expr::Local {
                    name: name.map(|n| self.text(n)).unwrap_or_default().to_owned(),
                    type_text: self.field_text(node, "type").filter(|t| *t != "var").map(str::to_owned),
                    initializer: if node.kind() == "resource" {
                        self.boxed(node, "value")
                    } else {
                        None
                    },
                };
                let rest = named(node).into_iter().filter(|n| Some(*n) != name).map(|n| self.expr(n));
                Expr::Other(String::new(), std::iter::once(local).chain(rest).collect())
            }
            "lambda_expression" => {
                let parameters = node.child_by_field_name("parameters").map_or_else(Vec::new, |p| {
                    if p.kind() == "identifier" {
                        vec![self.text(p).to_owned()]
                    } else {
                        named(p)
                            .into_iter()
                            .map(|n| self.field_text(n, "name").unwrap_or_else(|| self.text(n)).to_owned())
                            .collect()
                    }
                });
                Expr::Lambda(
                    parameters,
                    node.child_by_field_name("body").map(|b| vec![self.expr(b)]).unwrap_or_default(),
                )
            }
            "decimal_integer_literal"
            | "hex_integer_literal"
            | "octal_integer_literal"
            | "binary_integer_literal"
            | "decimal_floating_point_literal"
            | "hex_floating_point_literal"
            | "character_literal"
            | "true"
            | "false"
            | "null_literal" => Expr::Constant(self.text(node).to_owned()),
            _ => self.other(node),
        }
    }
}

/// The declarations in a type's body, and an enum's constants.
fn members(node: Node<'_>) -> Vec<Node<'_>> {
    let Some(body) = node.child_by_field_name("body") else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for child in named(body) {
        if child.kind() == "enum_body_declarations" {
            found.extend(named(child));
        } else {
            found.push(child);
        }
    }
    found
}

/// A string literal's or text block's content, with its common escapes read.
pub fn string(written: &str) -> String {
    let inner = if let Some(block) = written.strip_prefix("\"\"\"").and_then(|w| w.strip_suffix("\"\"\"")) {
        dedent_block(block.trim_start_matches([' ', '\t']).trim_start_matches(['\r', '\n']))
    } else {
        written
            .strip_prefix('"')
            .and_then(|w| w.strip_suffix('"'))
            .unwrap_or(written)
            .to_owned()
    };
    unescape(&inner)
}

/// Reads `\n`, `\t`, `\"` and the like.
pub fn unescape(inner: &str) -> String {
    let mut out = String::new();
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => {}
            Some(other) => out.push(other),
            None => out.push('\\'),
        }
    }
    out
}

/// A text block's lines without their common indentation.
pub fn dedent_block(block: &str) -> String {
    let lines: Vec<&str> = block.lines().collect();
    let indent = lines
        .iter()
        .filter(|line| !line.trim().is_empty())
        .map(|line| line.len() - line.trim_start().len())
        .min()
        .unwrap_or(0);
    lines
        .iter()
        .map(|line| line.get(indent..).unwrap_or("").trim_end())
        .collect::<Vec<_>>()
        .join("\n")
        .trim_end()
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn literals_and_text_blocks_read_as_their_content() {
        assert_eq!(string(r#""select * from \"orders\"""#), "select * from \"orders\"");
        assert_eq!(
            string("\"\"\"\n    select *\n      from orders\n    \"\"\""),
            "select *\n  from orders"
        );
    }
}
