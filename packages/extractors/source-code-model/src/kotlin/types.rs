//! A Kotlin class, interface, object or enum: its kind, modifiers, supertypes and primary constructor, whose `val` and
//! `var` parameters are properties.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn ty(&self, node: Node<'_>) -> Option<Type> {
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

    pub(super) fn supertypes(&self, node: Node<'_>) -> Vec<Supertype> {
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
                        arguments: child_of_kind(inner, "value_arguments")
                            .map(|list| self.arguments(list).into_iter().map(|(_, value)| value).collect())
                            .unwrap_or_default(),
                    }),
                    "explicit_delegation" => named(inner).into_iter().find(|n| is_type(*n)).map(|t| Supertype {
                        written: self.text(t).to_owned(),
                        base: false,
                        arguments: Vec::new(),
                    }),
                    _ => Some(Supertype {
                        written: self.text(inner).to_owned(),
                        base: false,
                        arguments: Vec::new(),
                    }),
                }
            })
            .collect()
    }

    /// The primary constructor: a constructor taking its parameters, and a property for each `val` or `var` one.
    pub(super) fn primary(&self, ty: &mut Type, constructor: Node<'_>) {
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
            branches: None,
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
}
