//! Go sources read into the model's shape (`ir`) with tree-sitter's Go grammar.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use super::ir::{Expr, Field, File, Function, Kind, MethodSpec, Parameter, TypeDecl, TypeRef, Variable};
use crate::Source;
use crate::java::span;
use crate::model::{dedented, digest};
use crate::syntax::{fields, named, text};

/// Reads a Go source file of the package `package` (its import path), in the directory `namespace` of its module.
pub fn lower(source: &Source, package: &str, namespace: &str) -> Result<File> {
    let mut parser = Parser::new();
    parser
        .set_language(&tree_sitter_go::LANGUAGE.into())
        .map_err(|error| anyhow!("The Go grammar could not load: {error}"))?;
    let tree = parser
        .parse(&source.text, None)
        .ok_or_else(|| anyhow!("{} could not be parsed", source.path))?;
    let reader = Reader { source: &source.text };
    let mut file = File {
        path: source.path.clone(),
        package: package.to_owned(),
        name: String::new(),
        namespace: namespace.to_owned(),
        project: source.project.clone(),
        imports: BTreeMap::new(),
        types: Vec::new(),
        functions: Vec::new(),
        variables: Vec::new(),
    };
    for node in named(tree.root_node()) {
        match node.kind() {
            "package_clause" => file.name = named(node).first().map(|n| reader.text(*n).to_owned()).unwrap_or_default(),
            "import_declaration" => reader.imports(&mut file, node),
            "function_declaration" | "method_declaration" => file.functions.push(reader.function(node)),
            "type_declaration" => {
                for spec in named(node).into_iter().filter(|n| matches!(n.kind(), "type_spec" | "type_alias")) {
                    file.types.push(reader.type_decl(spec));
                }
            }
            "var_declaration" | "const_declaration" => file.variables.extend(reader.variables(node)),
            _ => {}
        }
    }
    if file.namespace.is_empty() {
        file.namespace = file.name.clone();
    }
    Ok(file)
}

/// The name a package is used by when an import doesn't name it: its path's last element, without a major version
/// (`/v5`) or a `go-` prefix.
pub fn default_name(path: &str) -> String {
    let parts: Vec<&str> = path.split('/').collect();
    let mut last = parts.last().copied().unwrap_or(path);
    let is_version = |part: &str| part.len() > 1 && part.starts_with('v') && part[1..].chars().all(|c| c.is_ascii_digit());
    if is_version(last) && parts.len() > 1 {
        last = parts[parts.len() - 2];
    }
    let last = last.split('.').next().unwrap_or(last);
    last.trim_start_matches("go-").trim_end_matches("-go").replace('-', "_")
}

struct Reader<'s> {
    source: &'s str,
}

impl<'s> Reader<'s> {
    fn text(&self, node: Node<'_>) -> &'s str {
        text(node, self.source)
    }

    fn field(&self, node: Node<'_>, field: &str) -> Option<&'s str> {
        node.child_by_field_name(field).map(|n| self.text(n))
    }

    fn imports(&self, file: &mut File, node: Node<'_>) {
        let specs: Vec<Node<'_>> = named(node)
            .into_iter()
            .flat_map(|n| if n.kind() == "import_spec_list" { named(n) } else { vec![n] })
            .filter(|n| n.kind() == "import_spec")
            .collect();
        for spec in specs {
            let Some(path) = spec.child_by_field_name("path") else { continue };
            let path = self.text(path).trim_matches(['"', '`']).to_owned();
            let name = match self.field(spec, "name") {
                Some("_") => continue,
                Some(".") => ".".to_owned(),
                Some(alias) => alias.to_owned(),
                None => default_name(&path),
            };
            file.imports.insert(name, path);
        }
    }

    fn type_decl(&self, spec: Node<'_>) -> TypeDecl {
        let name = self.field(spec, "name").unwrap_or_default().to_owned();
        let ty = spec.child_by_field_name("type");
        let mut decl = TypeDecl {
            name,
            kind: Kind::Other,
            fields: Vec::new(),
            methods: Vec::new(),
            span: span(spec),
        };
        let Some(ty) = ty else { return decl };
        match ty.kind() {
            "struct_type" => {
                decl.kind = Kind::Struct;
                let list = named(ty).into_iter().find(|n| n.kind() == "field_declaration_list");
                for field in list.map(named).unwrap_or_default() {
                    if field.kind() != "field_declaration" {
                        continue;
                    }
                    let Some(type_node) = field.child_by_field_name("type") else {
                        continue;
                    };
                    let type_ref = self.type_ref(type_node);
                    let type_text = self.text(type_node).to_owned();
                    let names = fields(field, "name");
                    if names.is_empty() {
                        let name = type_ref.base().named().first().map(|(_, n)| (*n).to_owned()).unwrap_or_default();
                        decl.fields.push(Field {
                            name,
                            ty: type_ref,
                            text: type_text,
                            embedded: true,
                            span: span(field),
                        });
                    } else {
                        for name in names {
                            decl.fields.push(Field {
                                name: self.text(name).to_owned(),
                                ty: type_ref.clone(),
                                text: type_text.clone(),
                                embedded: false,
                                span: span(field),
                            });
                        }
                    }
                }
            }
            "interface_type" => {
                decl.kind = Kind::Interface;
                for element in named(ty).into_iter().filter(|n| n.kind() == "method_elem") {
                    let name = self.field(element, "name").unwrap_or_default().to_owned();
                    let result = element.child_by_field_name("result");
                    decl.methods.push(MethodSpec {
                        signature: self.signature(&name, element.child_by_field_name("parameters")),
                        name,
                        results: result.map(|r| self.results(r)).unwrap_or_default(),
                        results_text: result.map(|r| self.text(r).to_owned()),
                        span: span(element),
                    });
                }
            }
            _ => {}
        }
        decl
    }

    fn function(&self, node: Node<'_>) -> Function {
        let name = self.field(node, "name").unwrap_or_default().to_owned();
        let receiver = node.child_by_field_name("receiver").and_then(|list| {
            let declaration = named(list).into_iter().find(|n| n.kind() == "parameter_declaration")?;
            let variable = self.field(declaration, "name").unwrap_or("_").to_owned();
            let ty = self.type_ref(declaration.child_by_field_name("type")?);
            let type_name = ty.base().named().first().map(|(_, n)| (*n).to_owned())?;
            Some((variable, type_name))
        });
        let parameters_node = node.child_by_field_name("parameters");
        let result = node.child_by_field_name("result");
        Function {
            signature: self.signature(&name, parameters_node),
            name,
            receiver,
            parameters: parameters_node.map(|p| self.parameters(p)).unwrap_or_default(),
            results: result.map(|r| self.results(r)).unwrap_or_default(),
            results_text: result.map(|r| self.text(r).to_owned()),
            body: node.child_by_field_name("body").map(|b| self.block(b)).unwrap_or_default(),
            span: span(node),
            hash: digest(&dedented(node, self.source)),
        }
    }

    /// `Name(a int, b string)`, as UML writes parameters: `name: Type`.
    fn signature(&self, name: &str, parameters: Option<Node<'_>>) -> String {
        let written: Vec<String> = parameters
            .map(named)
            .unwrap_or_default()
            .into_iter()
            .flat_map(|declaration| {
                let ty = declaration.child_by_field_name("type").map(|t| self.text(t)).unwrap_or_default();
                let ty = if declaration.kind() == "variadic_parameter_declaration" {
                    format!("...{ty}")
                } else {
                    ty.to_owned()
                };
                let names: Vec<String> = fields(declaration, "name").into_iter().map(|n| self.text(n).to_owned()).collect();
                if names.is_empty() {
                    vec![ty]
                } else {
                    names.into_iter().map(|n| format!("{n}: {ty}")).collect()
                }
            })
            .collect();
        format!("{name}({})", written.join(", "))
    }

    fn parameters(&self, list: Node<'_>) -> Vec<Parameter> {
        let mut found = Vec::new();
        for declaration in named(list) {
            let Some(type_node) = declaration.child_by_field_name("type") else {
                continue;
            };
            let mut ty = self.type_ref(type_node);
            if declaration.kind() == "variadic_parameter_declaration" {
                ty = TypeRef::Slice(Box::new(ty));
            }
            let names = fields(declaration, "name");
            if names.is_empty() {
                found.push(Parameter { name: "_".to_owned(), ty });
            } else {
                for name in names {
                    found.push(Parameter {
                        name: self.text(name).to_owned(),
                        ty: ty.clone(),
                    });
                }
            }
        }
        found
    }

    /// A function's result types: one type, or a list of them.
    fn results(&self, node: Node<'_>) -> Vec<TypeRef> {
        if node.kind() == "parameter_list" {
            self.parameters(node).into_iter().map(|p| p.ty).collect()
        } else {
            vec![self.type_ref(node)]
        }
    }

    pub fn type_ref(&self, node: Node<'_>) -> TypeRef {
        match node.kind() {
            "type_identifier" => TypeRef::Named(None, self.text(node).to_owned()),
            "qualified_type" => TypeRef::Named(
                self.field(node, "package").map(str::to_owned),
                self.field(node, "name").unwrap_or_default().to_owned(),
            ),
            "pointer_type" => named(node)
                .first()
                .map_or(TypeRef::Other, |inner| TypeRef::Pointer(Box::new(self.type_ref(*inner)))),
            "slice_type" | "array_type" | "implicit_length_array_type" => node
                .child_by_field_name("element")
                .map_or(TypeRef::Other, |element| TypeRef::Slice(Box::new(self.type_ref(element)))),
            "map_type" => node
                .child_by_field_name("value")
                .map_or(TypeRef::Other, |value| TypeRef::Map(Box::new(self.type_ref(value)))),
            "generic_type" => node.child_by_field_name("type").map_or(TypeRef::Other, |t| self.type_ref(t)),
            "parenthesized_type" => named(node).first().map_or(TypeRef::Other, |t| self.type_ref(*t)),
            _ => TypeRef::Other,
        }
    }

    fn variables(&self, node: Node<'_>) -> Vec<Variable> {
        let constant = node.kind() == "const_declaration";
        let specs: Vec<Node<'_>> = named(node)
            .into_iter()
            .flat_map(|n| if n.kind().ends_with("_spec_list") { named(n) } else { vec![n] })
            .filter(|n| matches!(n.kind(), "var_spec" | "const_spec"))
            .collect();
        let mut found = Vec::new();
        for spec in specs {
            let type_node = spec.child_by_field_name("type");
            let values: Vec<Expr> = spec
                .child_by_field_name("value")
                .map(|list| named(list).into_iter().map(|v| self.expr(v)).collect())
                .unwrap_or_default();
            for (at, name) in fields(spec, "name").into_iter().filter(|n| n.kind() == "identifier").enumerate() {
                found.push(Variable {
                    name: self.text(name).to_owned(),
                    ty: type_node.map(|t| self.type_ref(t)),
                    text: type_node.map(|t| self.text(t).to_owned()),
                    value: values.get(at).cloned(),
                    constant,
                    span: span(spec),
                    hash: values.get(at).map(|_| digest(&dedented(spec, self.source))),
                });
            }
        }
        found
    }

    fn block(&self, node: Node<'_>) -> Vec<Expr> {
        named(node)
            .into_iter()
            .flat_map(|n| if n.kind() == "statement_list" { named(n) } else { vec![n] })
            .filter(|n| n.kind() != "comment")
            .map(|s| self.statement(s))
            .collect()
    }

    fn statement(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            "block" => Expr::Other(self.block(node)),
            "short_var_declaration" => {
                let names = node
                    .child_by_field_name("left")
                    .map(|l| named(l).into_iter().map(|n| self.text(n).to_owned()).collect())
                    .unwrap_or_default();
                Expr::Define(names, None, self.list(node.child_by_field_name("right")))
            }
            "var_declaration" | "const_declaration" => Expr::Other(
                self.variables(node)
                    .into_iter()
                    .map(|v| Expr::Define(vec![v.name], v.ty, v.value.into_iter().collect()))
                    .collect(),
            ),
            "assignment_statement" => {
                let operator = node.child_by_field_name("operator").map(|o| self.text(o)).unwrap_or("=");
                let targets = self.list(node.child_by_field_name("left"));
                let values = self.list(node.child_by_field_name("right"));
                if operator == "=" {
                    Expr::Assign(targets, values)
                } else {
                    Expr::Other(
                        values
                            .into_iter()
                            .chain(targets.into_iter().map(|t| Expr::Update(Box::new(t))))
                            .collect(),
                    )
                }
            }
            "inc_statement" | "dec_statement" => named(node)
                .first()
                .map_or(Expr::Other(Vec::new()), |t| Expr::Update(Box::new(self.expr(*t)))),
            "for_statement" => {
                let mut parts = Vec::new();
                for child in named(node) {
                    if child.kind() == "range_clause" {
                        let names = child
                            .child_by_field_name("left")
                            .map(|l| named(l).into_iter().map(|n| self.text(n).to_owned()).collect())
                            .unwrap_or_default();
                        let value = child.child_by_field_name("right").map_or(Expr::Other(Vec::new()), |r| self.expr(r));
                        parts.push(Expr::Range(names, Box::new(value)));
                    } else {
                        parts.push(self.statement(child));
                    }
                }
                Expr::Other(parts)
            }
            "expression_statement" | "defer_statement" | "go_statement" | "return_statement" | "expression_list" => {
                Expr::Other(named(node).into_iter().map(|n| self.statement(n)).collect())
            }
            kind if kind.ends_with("_statement") || kind.ends_with("_clause") || kind.ends_with("_case") || kind == "statement_list" => {
                Expr::Other(
                    named(node)
                        .into_iter()
                        .filter(|n| n.kind() != "comment")
                        .map(|n| self.statement(n))
                        .collect(),
                )
            }
            _ => self.expr(node),
        }
    }

    fn list(&self, node: Option<Node<'_>>) -> Vec<Expr> {
        node.map(|list| named(list).into_iter().map(|n| self.expr(n)).collect())
            .unwrap_or_default()
    }

    fn expr(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            "identifier" | "field_identifier" | "package_identifier" => Expr::Name(self.text(node).to_owned()),
            "selector_expression" => {
                let operand = node
                    .child_by_field_name("operand")
                    .map_or(Expr::Other(Vec::new()), |o| self.expr(o));
                Expr::Select(Box::new(operand), self.field(node, "field").unwrap_or_default().to_owned())
            }
            "call_expression" => {
                let function = node
                    .child_by_field_name("function")
                    .map_or(Expr::Other(Vec::new()), |f| self.expr(f));
                let arguments = node
                    .child_by_field_name("arguments")
                    .map(|a| named(a).into_iter().map(|n| self.argument(n)).collect())
                    .unwrap_or_default();
                Expr::Call(Box::new(function), arguments)
            }
            "interpreted_string_literal" => {
                let inner = self.text(node);
                Expr::Text(crate::java::unescape(
                    inner.strip_prefix('"').and_then(|t| t.strip_suffix('"')).unwrap_or(inner),
                ))
            }
            "raw_string_literal" => Expr::Text(self.text(node).trim_matches('`').to_owned()),
            "int_literal" | "float_literal" | "imaginary_literal" | "rune_literal" | "true" | "false" | "nil" | "iota" => {
                Expr::Constant(self.text(node).to_owned())
            }
            "composite_literal" => {
                let ty = node.child_by_field_name("type").map_or(TypeRef::Other, |t| self.type_ref(t));
                let elements = node.child_by_field_name("body").map(|b| self.elements(b)).unwrap_or_default();
                Expr::Composite(ty, elements)
            }
            "unary_expression" => node.child_by_field_name("operand").map_or(Expr::Other(Vec::new()), |o| {
                let operand = self.expr(o);
                let operator = self.field(node, "operator").unwrap_or_default();
                if matches!(operator, "&" | "*") {
                    operand
                } else {
                    Expr::Other(vec![operand])
                }
            }),
            "binary_expression" => {
                let left = node.child_by_field_name("left").map_or(Expr::Other(Vec::new()), |l| self.expr(l));
                let right = node.child_by_field_name("right").map_or(Expr::Other(Vec::new()), |r| self.expr(r));
                if self.field(node, "operator") == Some("+") {
                    let mut parts = Vec::new();
                    for part in [left, right] {
                        match part {
                            Expr::Concat(inner) => parts.extend(inner),
                            other => parts.push(other),
                        }
                    }
                    Expr::Concat(parts)
                } else {
                    Expr::Other(vec![left, right])
                }
            }
            "parenthesized_expression" => named(node).first().map_or(Expr::Other(Vec::new()), |n| self.expr(*n)),
            "func_literal" => {
                let parameters = node
                    .child_by_field_name("parameters")
                    .map(|p| self.parameters(p))
                    .unwrap_or_default();
                let body = node.child_by_field_name("body").map(|b| self.block(b)).unwrap_or_default();
                Expr::Func(parameters, body)
            }
            "type_assertion_expression" => {
                let operand = node
                    .child_by_field_name("operand")
                    .map_or(Expr::Other(Vec::new()), |o| self.expr(o));
                let ty = node.child_by_field_name("type").map_or(TypeRef::Other, |t| self.type_ref(t));
                Expr::Assert(Box::new(operand), ty)
            }
            "type_conversion_expression" => {
                let operand = node
                    .child_by_field_name("operand")
                    .map_or(Expr::Other(Vec::new()), |o| self.expr(o));
                let ty = node.child_by_field_name("type").map_or(TypeRef::Other, |t| self.type_ref(t));
                Expr::Composite(ty, vec![operand])
            }
            kind if kind.ends_with("_type") || kind == "type_identifier" || kind == "qualified_type" => Expr::Type(self.type_ref(node)),
            _ => Expr::Other(
                named(node)
                    .into_iter()
                    .filter(|n| n.kind() != "comment")
                    .map(|n| self.statement(n))
                    .collect(),
            ),
        }
    }

    /// An argument: an expression, or a type (`new(T)`, `make([]T, n)`).
    fn argument(&self, node: Node<'_>) -> Expr {
        if node.kind() == "variadic_argument" {
            return named(node).first().map_or(Expr::Other(Vec::new()), |n| self.expr(*n));
        }
        self.expr(node)
    }

    /// A composite literal's element values; keys name fields, so they are left out.
    fn elements(&self, body: Node<'_>) -> Vec<Expr> {
        named(body)
            .into_iter()
            .filter_map(|element| match element.kind() {
                "keyed_element" => element.child_by_field_name("value").map(|v| self.element(v)),
                "literal_element" => Some(self.element(element)),
                _ => None,
            })
            .collect()
    }

    fn element(&self, node: Node<'_>) -> Expr {
        match named(node).first() {
            Some(inner) if inner.kind() == "literal_value" => Expr::Other(self.elements(*inner)),
            Some(inner) => self.expr(*inner),
            None => Expr::Other(Vec::new()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_import_is_named_by_its_last_element_without_its_version() {
        assert_eq!(default_name("github.com/go-chi/chi/v5"), "chi");
        assert_eq!(default_name("gorm.io/gorm"), "gorm");
        assert_eq!(default_name("net/http"), "http");
        assert_eq!(default_name("gopkg.in/yaml.v3"), "yaml");
    }
}
