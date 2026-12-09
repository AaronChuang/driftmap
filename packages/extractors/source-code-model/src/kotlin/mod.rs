//! Kotlin sources read into the JVM model's shape (`jvm::ir`) with tree-sitter's Kotlin grammar. A file's top-level
//! functions and properties are the members of its facade class (`OrdersKt`), as the compiler makes them; a companion
//! object's members are its class's static members; a data class is a record.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use crate::Source;
use crate::java::{span, unescape};
use crate::jvm::ir::{Annotation, Expr, Field, File, Method, Parameter, Supertype, Type};
use crate::model::{dedented, digest};
use crate::syntax::{child_of_kind, children, named, text};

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
        let alias = named(node).into_iter().filter(|n| n.kind() == "identifier" && *n != name).last();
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

    fn ty(&self, node: Node<'_>) -> Option<Type> {
        let name = node.child_by_field_name("name").map(|n| self.text(n))?.to_owned();
        let modifiers = self.modifiers(node);
        let keyword = |word: &str| children(node).iter().any(|c| c.kind() == word);
        let kind = if node.kind() == "object_declaration" {
            "object"
        } else if keyword("interface") {
            "interface"
        } else if modifiers.contains(&"enum") {
            "enum"
        } else if modifiers.contains(&"annotation") {
            "annotation"
        } else if modifiers.contains(&"data") {
            "record"
        } else {
            "class"
        };
        let open = modifiers.iter().any(|m| matches!(*m, "open" | "abstract" | "sealed"));
        let mut ty = self.empty(&name, kind, node);
        ty.type_parameters = child_of_kind(node, "type_parameters")
            .map(|t| self.text(t).to_owned())
            .unwrap_or_default();
        ty.supertypes = self.supertypes(node);
        ty.annotations = self.annotations(node);
        ty.accessibility = self.accessibility(node);
        ty.is_abstract = modifiers.contains(&"abstract");
        ty.is_final = matches!(kind, "class" | "record" | "object") && !open;
        if let Some(constructor) = child_of_kind(node, "primary_constructor") {
            self.primary(&mut ty, constructor);
        }
        let body = child_of_kind(node, "class_body").or_else(|| child_of_kind(node, "enum_class_body"));
        for member in body.map(named).unwrap_or_default() {
            self.member(&mut ty, member, false);
        }
        Some(ty)
    }

    fn supertypes(&self, node: Node<'_>) -> Vec<Supertype> {
        let Some(list) = child_of_kind(node, "delegation_specifiers") else {
            return Vec::new();
        };
        named(list)
            .into_iter()
            .filter_map(|specifier| {
                let inner = named(specifier).into_iter().find(|n| n.kind() != "annotation")?;
                match inner.kind() {
                    "constructor_invocation" => named(inner).into_iter().find(|n| is_type(*n)).map(|t| Supertype {
                        written: self.text(t).to_owned(),
                        base: true,
                    }),
                    "explicit_delegation" => named(inner).into_iter().find(|n| is_type(*n)).map(|t| Supertype {
                        written: self.text(t).to_owned(),
                        base: false,
                    }),
                    _ => Some(Supertype {
                        written: self.text(inner).to_owned(),
                        base: false,
                    }),
                }
            })
            .collect()
    }

    /// The primary constructor: a constructor taking its parameters, and a property for each `val` or `var` one.
    fn primary(&self, ty: &mut Type, constructor: Node<'_>) {
        let parameters: Vec<Node<'_>> = child_of_kind(constructor, "class_parameters").map(named).unwrap_or_default();
        let mut method = Method {
            name: "<init>".to_owned(),
            parameters: Vec::new(),
            returns: None,
            accessibility: self.accessibility(constructor),
            is_static: false,
            annotations: self.annotations(constructor),
            body: None,
            span: span(constructor),
            hash: None,
            signature: String::new(),
        };
        for parameter in parameters.into_iter().filter(|p| p.kind() == "class_parameter") {
            let Some(name) = child_of_kind(parameter, "identifier").map(|n| self.text(n)) else {
                continue;
            };
            let type_text = named(parameter)
                .into_iter()
                .find(|n| is_type(*n))
                .map(|t| self.text(t))
                .unwrap_or_default();
            method.parameters.push(Parameter {
                type_text: type_text.to_owned(),
                name: name.to_owned(),
                variadic: false,
            });
            let property = children(parameter).iter().any(|c| matches!(c.kind(), "val" | "var"));
            if property {
                ty.fields.push(Field {
                    name: name.to_owned(),
                    type_text: type_text.to_owned(),
                    kind: "property",
                    accessibility: self.accessibility(parameter),
                    is_static: false,
                    constant: false,
                    initializer: None,
                    span: span(parameter),
                    hash: None,
                    signature: format!("{name}: {type_text}"),
                    annotations: self.annotations(parameter),
                });
            }
        }
        let written: Vec<String> = method.parameters.iter().map(|p| format!("{}: {}", p.name, p.type_text)).collect();
        method.signature = format!("{}({})", ty.name, written.join(", "));
        ty.methods.push(method);
    }

    fn member(&self, ty: &mut Type, node: Node<'_>, companion: bool) {
        match node.kind() {
            "class_declaration" | "object_declaration" => {
                if let Some(nested) = self.ty(node) {
                    ty.nested.push(nested);
                }
            }
            "companion_object" => {
                for member in child_of_kind(node, "class_body").map(named).unwrap_or_default() {
                    self.member(ty, member, true);
                }
            }
            "property_declaration" => {
                for mut field in self.properties(node) {
                    field.is_static |= companion || ty.kind == "object";
                    ty.fields.push(field);
                }
            }
            "function_declaration" => {
                if let Some(mut method) = self.method(node) {
                    method.is_static |= companion || ty.kind == "object";
                    ty.methods.push(method);
                }
            }
            "secondary_constructor" => {
                let parameters = self.parameters(node);
                let written: Vec<String> = parameters.iter().map(|p| format!("{}: {}", p.name, p.type_text)).collect();
                let body = child_of_kind(node, "block");
                ty.methods.push(Method {
                    name: "<init>".to_owned(),
                    signature: format!("{}({})", ty.name, written.join(", ")),
                    parameters,
                    returns: None,
                    accessibility: self.accessibility(node),
                    is_static: false,
                    annotations: self.annotations(node),
                    body: body.map(|b| self.all(b)),
                    span: span(node),
                    hash: body.map(|_| digest(&dedented(node, self.source))),
                });
            }
            "anonymous_initializer" => {
                // An `init` block runs with the primary constructor.
                let statements = child_of_kind(node, "block").map(|b| self.all(b)).unwrap_or_default();
                if let Some(constructor) = ty.methods.iter_mut().find(|m| m.name == "<init>") {
                    constructor.body.get_or_insert_with(Vec::new).extend(statements);
                }
            }
            "enum_entry" => {
                if let Some(name) = child_of_kind(node, "identifier").map(|n| self.text(n)) {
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
            _ => {}
        }
    }

    /// The properties a declaration declares: one, or each of a destructuring one's.
    fn properties(&self, node: Node<'_>) -> Vec<Field> {
        let modifiers = self.modifiers(node);
        let declarations: Vec<Node<'_>> = match child_of_kind(node, "variable_declaration") {
            Some(one) => vec![one],
            None => child_of_kind(node, "multi_variable_declaration").map(named).unwrap_or_default(),
        };
        let initializer = self.property_initializer(node);
        let constant = modifiers.contains(&"const");
        declarations
            .into_iter()
            .filter_map(|declaration| {
                let name = child_of_kind(declaration, "identifier").map(|n| self.text(n))?;
                let declared = named(declaration)
                    .into_iter()
                    .find(|n| is_type(*n))
                    .map(|t| self.text(t).to_owned());
                // `val rest = RestTemplate()`: a property without a declared type has its constructor call's.
                let type_text = declared
                    .or_else(|| match &initializer {
                        Some(Expr::Call { receiver: None, name, .. }) if name.starts_with(char::is_uppercase) => Some(name.clone()),
                        _ => None,
                    })
                    .unwrap_or_default();
                Some(Field {
                    name: name.to_owned(),
                    type_text: type_text.clone(),
                    kind: "property",
                    accessibility: self.accessibility(node),
                    is_static: false,
                    constant,
                    hash: initializer.as_ref().map(|_| digest(&dedented(node, self.source))),
                    initializer: initializer.clone(),
                    span: span(node),
                    signature: if type_text.is_empty() {
                        name.to_owned()
                    } else {
                        format!("{name}: {type_text}")
                    },
                    annotations: self.annotations(node),
                })
            })
            .collect()
    }

    /// A property's code: its initializer, delegate, and accessors' bodies.
    fn property_initializer(&self, node: Node<'_>) -> Option<Expr> {
        let code: Vec<Expr> = named(node)
            .into_iter()
            .filter(|n| {
                !matches!(
                    n.kind(),
                    "modifiers" | "variable_declaration" | "multi_variable_declaration" | "type_constraints" | "type_parameters"
                )
            })
            .filter(|n| !is_type(*n))
            .map(|n| match n.kind() {
                "getter" | "setter" | "property_delegate" => Expr::Other(String::new(), self.all(n)),
                _ => self.expr(n),
            })
            .collect();
        match code.len() {
            0 => None,
            1 => code.into_iter().next(),
            _ => Some(Expr::Other(String::new(), code)),
        }
    }

    fn method(&self, node: Node<'_>) -> Option<Method> {
        let name = node.child_by_field_name("name").map(|n| self.text(n))?.to_owned();
        let parameters = self.parameters(node);
        let after_parameters = children(node)
            .into_iter()
            .skip_while(|c| c.kind() != "function_value_parameters")
            .skip(1);
        let returns = after_parameters
            .take_while(|c| c.kind() != "function_body")
            .find(|c| is_type(*c))
            .map(|t| self.text(t).to_owned());
        let body = child_of_kind(node, "function_body");
        let written: Vec<String> = parameters
            .iter()
            .map(|p| format!("{}{}: {}", if p.variadic { "vararg " } else { "" }, p.name, p.type_text))
            .collect();
        Some(Method {
            signature: format!(
                "{name}({}){}",
                written.join(", "),
                returns.as_deref().map(|r| format!(": {r}")).unwrap_or_default()
            ),
            returns: Some(returns.unwrap_or_else(|| "Unit".to_owned())),
            name,
            parameters,
            accessibility: self.accessibility(node),
            is_static: false,
            annotations: self.annotations(node),
            body: body.map(|b| child_of_kind(b, "block").map_or_else(|| self.all(b), |block| self.all(block))),
            span: span(node),
            hash: body.map(|_| digest(&dedented(node, self.source))),
        })
    }

    fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
        let Some(list) = child_of_kind(node, "function_value_parameters") else {
            return Vec::new();
        };
        let mut found = Vec::new();
        let mut variadic = false;
        for child in named(list) {
            match child.kind() {
                "parameter_modifiers" => variadic = self.text(child).split_whitespace().any(|w| w == "vararg"),
                "parameter" => {
                    let name = child_of_kind(child, "identifier").map(|n| self.text(n)).unwrap_or_default();
                    let type_text = named(child)
                        .into_iter()
                        .find(|n| is_type(*n))
                        .map(|t| self.text(t))
                        .unwrap_or_default();
                    found.push(Parameter {
                        type_text: type_text.to_owned(),
                        name: name.to_owned(),
                        variadic,
                    });
                    variadic = false;
                }
                _ => {}
            }
        }
        found
    }

    fn all(&self, node: Node<'_>) -> Vec<Expr> {
        named(node).into_iter().map(|child| self.expr(child)).collect()
    }

    fn other(&self, node: Node<'_>) -> Expr {
        Expr::Other(self.text(node).to_owned(), self.all(node))
    }

    /// An expression or statement in the model's shape.
    fn expr(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            "class_declaration" | "object_declaration" | "object_literal" | "function_declaration" => Expr::Declaration,
            "this_expression" => Expr::This,
            "super_expression" => Expr::Super,
            "identifier" => Expr::Name(self.text(node).to_owned()),
            "navigation_expression" => {
                let parts = named(node);
                match (parts.first(), parts.last()) {
                    (Some(object), Some(member)) if parts.len() == 2 && member.kind() == "identifier" => {
                        Expr::Field(Box::new(self.expr(*object)), self.text(*member).to_owned())
                    }
                    _ => self.other(node),
                }
            }
            "call_expression" => self.call(node),
            "callable_reference" => {
                let name = named(node)
                    .into_iter()
                    .filter(|n| n.kind() == "identifier")
                    .last()
                    .map(|n| self.text(n))
                    .unwrap_or_default();
                let receiver = named(node)
                    .into_iter()
                    .find(|n| is_type(*n))
                    .map(|t| Box::new(Expr::Name(self.text(t).to_owned())));
                Expr::Reference(receiver, name.to_owned())
            }
            "string_literal" | "multiline_string_literal" => self.string(node),
            "binary_expression" if node.child_by_field_name("operator").is_some_and(|op| self.text(op) == "+") => {
                let parts: Vec<Expr> = ["left", "right"]
                    .iter()
                    .filter_map(|f| node.child_by_field_name(f))
                    .map(|n| self.expr(n))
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
            "as_expression" => match (node.child_by_field_name("left"), node.child_by_field_name("right")) {
                (Some(value), Some(ty)) => Expr::Cast(Box::new(self.expr(value)), self.text(ty).to_owned()),
                _ => self.other(node),
            },
            "assignment" => match (node.child_by_field_name("left"), node.child_by_field_name("right")) {
                (Some(left), Some(right)) => Expr::Assign(Box::new(self.expr(left)), Box::new(self.expr(right))),
                _ => self.other(node),
            },
            "unary_expression"
                if node
                    .child_by_field_name("operator")
                    .is_some_and(|op| matches!(self.text(op), "++" | "--")) =>
            {
                node.child_by_field_name("argument")
                    .map_or_else(|| self.other(node), |a| Expr::Update(Box::new(self.expr(a))))
            }
            "property_declaration" => {
                let initializer = self.property_initializer(node).map(Box::new);
                let declarations: Vec<Node<'_>> = match child_of_kind(node, "variable_declaration") {
                    Some(one) => vec![one],
                    None => child_of_kind(node, "multi_variable_declaration").map(named).unwrap_or_default(),
                };
                let one = declarations.len() == 1;
                let locals = declarations
                    .into_iter()
                    .map(|declaration| Expr::Local {
                        name: child_of_kind(declaration, "identifier")
                            .map(|n| self.text(n))
                            .unwrap_or_default()
                            .to_owned(),
                        type_text: named(declaration)
                            .into_iter()
                            .find(|n| is_type(*n))
                            .map(|t| self.text(t).to_owned()),
                        initializer: if one { initializer.clone() } else { None },
                    })
                    .collect::<Vec<_>>();
                let rest = if one { None } else { initializer.map(|i| *i) };
                Expr::Other(String::new(), locals.into_iter().chain(rest).collect())
            }
            "for_statement" | "catch_block" => {
                let mut parts = Vec::new();
                for child in named(node) {
                    match child.kind() {
                        "variable_declaration" => parts.push(Expr::Local {
                            name: child_of_kind(child, "identifier")
                                .map(|n| self.text(n))
                                .unwrap_or_default()
                                .to_owned(),
                            type_text: named(child).into_iter().find(|n| is_type(*n)).map(|t| self.text(t).to_owned()),
                            initializer: None,
                        }),
                        "identifier" if node.kind() == "catch_block" => parts.push(Expr::Local {
                            name: self.text(child).to_owned(),
                            type_text: named(node).into_iter().find(|n| is_type(*n)).map(|t| self.text(t).to_owned()),
                            initializer: None,
                        }),
                        _ => parts.push(self.expr(child)),
                    }
                }
                Expr::Other(String::new(), parts)
            }
            "lambda_literal" => {
                let parameters: Vec<String> = child_of_kind(node, "lambda_parameters")
                    .map(|p| {
                        named(p)
                            .into_iter()
                            .flat_map(|d| {
                                if d.kind() == "multi_variable_declaration" {
                                    named(d)
                                } else {
                                    vec![d]
                                }
                            })
                            .filter_map(|d| child_of_kind(d, "identifier").map(|n| self.text(n).to_owned()))
                            .collect()
                    })
                    .unwrap_or_else(|| vec!["it".to_owned()]);
                let body = named(node)
                    .into_iter()
                    .filter(|n| n.kind() != "lambda_parameters")
                    .map(|n| self.expr(n))
                    .collect();
                Expr::Lambda(parameters, body)
            }
            "number_literal" | "float_literal" | "character_literal" | "true" | "false" | "null" => {
                Expr::Constant(self.text(node).to_owned())
            }
            _ => self.other(node),
        }
    }

    fn call(&self, node: Node<'_>) -> Expr {
        let parts = named(node);
        let Some(callee) = parts.first() else { return self.other(node) };
        let mut arguments: Vec<Expr> = Vec::new();
        for part in &parts[1..] {
            match part.kind() {
                "value_arguments" => arguments.extend(self.arguments(*part).into_iter().map(|(_, value)| value)),
                "annotated_lambda" => arguments.extend(child_of_kind(*part, "lambda_literal").map(|l| self.expr(l))),
                _ => {}
            }
        }
        match callee.kind() {
            "identifier" => Expr::Call {
                receiver: None,
                name: self.text(*callee).to_owned(),
                arguments,
            },
            "navigation_expression" => {
                let inner = named(*callee);
                match (inner.first(), inner.last()) {
                    (Some(object), Some(member)) if inner.len() == 2 && member.kind() == "identifier" => Expr::Call {
                        receiver: Some(Box::new(self.expr(*object))),
                        name: self.text(*member).to_owned(),
                        arguments,
                    },
                    _ => Expr::Other(
                        self.text(node).to_owned(),
                        std::iter::once(self.expr(*callee)).chain(arguments).collect(),
                    ),
                }
            }
            _ => Expr::Other(
                self.text(node).to_owned(),
                std::iter::once(self.expr(*callee)).chain(arguments).collect(),
            ),
        }
    }

    /// A string or template: its literal parts as text, `${…}` as the expression it holds.
    fn string(&self, node: Node<'_>) -> Expr {
        let multiline = node.kind() == "multiline_string_literal";
        let mut parts: Vec<Expr> = Vec::new();
        // Raw content waiting to be scanned for `$name`; the grammar can leave `$name` inside string content.
        let mut pending = String::new();
        for part in named(node) {
            match part.kind() {
                "string_content" => pending.push_str(self.text(part)),
                "escape_sequence" => {
                    templated(&mut pending, multiline, &mut parts);
                    parts.push(Expr::Text(unescape(self.text(part))));
                }
                "interpolation" => {
                    templated(&mut pending, multiline, &mut parts);
                    parts.extend(named(part).into_iter().map(|n| self.expr(n)));
                }
                _ => {}
            }
        }
        templated(&mut pending, multiline, &mut parts);
        let mut merged: Vec<Expr> = Vec::new();
        for part in parts {
            match (merged.last_mut(), part) {
                (Some(Expr::Text(last)), Expr::Text(next)) => last.push_str(&next),
                (_, part) => merged.push(part),
            }
        }
        let mut parts = merged;
        if multiline && let Some(Expr::Text(first)) = parts.first_mut() {
            *first = crate::java::dedent_block(first.trim_start_matches(['\r', '\n']));
        }
        match parts.len() {
            0 => Expr::Text(String::new()),
            1 if matches!(parts[0], Expr::Text(_)) => parts.remove(0),
            _ => Expr::Concat(parts),
        }
    }
}

/// Splits raw string content into text and `$name` references, then clears it.
fn templated(pending: &mut String, multiline: bool, parts: &mut Vec<Expr>) {
    let content = std::mem::take(pending);
    let mut text = String::new();
    let mut rest = content.as_str();
    while let Some(at) = rest.find('$') {
        text.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let length = after
            .char_indices()
            .find(|(i, c)| !(c.is_alphanumeric() || *c == '_') || (*i == 0 && c.is_numeric()))
            .map_or(after.len(), |(i, _)| i);
        if length == 0 {
            text.push('$');
        } else {
            flush(&mut text, multiline, parts);
            parts.push(Expr::Name(after[..length].to_owned()));
        }
        rest = &after[length..];
    }
    text.push_str(rest);
    flush(&mut text, multiline, parts);
}

fn flush(text: &mut String, multiline: bool, parts: &mut Vec<Expr>) {
    if !text.is_empty() {
        let content = std::mem::take(text);
        parts.push(Expr::Text(if multiline { content } else { unescape(&content) }));
    }
}
