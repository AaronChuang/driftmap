//! A Java class, interface, enum, record or annotation type: its kind, modifiers, supertypes and members (fields,
//! enum constants, record components, methods and constructors), with the parameters they take.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn ty(&self, node: Node<'_>, in_interface: bool) -> Option<Type> {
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

    pub(super) fn supertypes(&self, node: Node<'_>) -> Vec<Supertype> {
        let mut found = Vec::new();
        if let Some(superclass) = node.child_by_field_name("superclass") {
            found.extend(named(superclass).into_iter().map(|n| Supertype {
                written: self.text(n).to_owned(),
                base: true,
                arguments: Vec::new(),
            }));
        }
        for clause in named(node) {
            if matches!(clause.kind(), "super_interfaces" | "extends_interfaces") {
                for list in named(clause) {
                    found.extend(named(list).into_iter().map(|n| Supertype {
                        written: self.text(n).to_owned(),
                        base: false,
                        arguments: Vec::new(),
                    }));
                }
            }
        }
        found
    }

    pub(super) fn member(&self, ty: &mut Type, node: Node<'_>, interface: bool) {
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

    pub(super) fn fields(&self, ty: &mut Type, node: Node<'_>, interface: bool) {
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

    pub(super) fn method(&self, node: Node<'_>, owner: &str, interface: bool) -> Option<Method> {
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
            branches: body.map(|b| crate::branches::branches(b, &crate::branches::JAVA)),
        })
    }

    pub(super) fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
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
