//! A Kotlin type's members: properties (one or a destructuring declaration's each), functions, secondary
//! constructors, `init` blocks and enum entries, and the parameters functions take.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn member(&self, ty: &mut Type, node: Node<'_>, companion: bool) {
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
                    branches: body.map(|b| crate::branches::branches(b, &crate::branches::KOTLIN)),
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
    pub(super) fn properties(&self, node: Node<'_>) -> Vec<Field> {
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
                    .or_else(|| self.injected(node))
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
    /// The type a Koin delegate gives a property it declares no type for: `by inject<OrderService>()`,
    /// `by lazy { get<OrderService>() }`.
    pub(super) fn injected(&self, node: Node<'_>) -> Option<String> {
        let delegate = self.text(child_of_kind(node, "property_delegate")?);
        ["inject<", "get<"].iter().find_map(|marker| {
            let rest = &delegate[delegate.find(marker)? + marker.len()..];
            let mut depth = 1usize;
            for (at, character) in rest.char_indices() {
                match character {
                    '<' => depth += 1,
                    '>' => {
                        depth -= 1;
                        if depth == 0 {
                            return Some(rest[..at].trim().to_owned()).filter(|written| !written.is_empty());
                        }
                    }
                    _ => {}
                }
            }
            None
        })
    }

    pub(super) fn property_initializer(&self, node: Node<'_>) -> Option<Expr> {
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

    pub(super) fn method(&self, node: Node<'_>) -> Option<Method> {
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
            branches: body.map(|b| crate::branches::branches(b, &crate::branches::KOTLIN)),
        })
    }

    pub(super) fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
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
}
