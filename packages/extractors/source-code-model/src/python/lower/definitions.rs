//! Python classes, variables and functions as the model reads them: bases and keywords, annotations (a string one as
//! the name it holds), decorators and parameters.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn class(&self, node: Node<'_>) -> Class {
        let mut class = Class {
            name: self.name(node),
            bases: Vec::new(),
            keywords: Vec::new(),
            variables: Vec::new(),
            functions: Vec::new(),
            nested: Vec::new(),
            span: span(node),
        };
        if let Some(superclasses) = node.child_by_field_name("superclasses") {
            for argument in self.arguments(superclasses) {
                match argument.name {
                    Some(name) => class.keywords.push((name, argument.value)),
                    None => class.bases.push(argument.value),
                }
            }
        }
        let Some(body) = node.child_by_field_name("body") else {
            return class;
        };
        for statement in named(body) {
            match statement.kind() {
                "class_definition" => class.nested.push(self.class(statement)),
                "function_definition" => class.functions.push(self.function(statement, Vec::new())),
                "decorated_definition" => match self.decorated(statement) {
                    Some(Definition::Class(nested)) => class.nested.push(nested),
                    Some(Definition::Function(function)) => class.functions.push(function),
                    None => {}
                },
                "expression_statement" => class.variables.extend(self.variable(statement)),
                _ => {}
            }
        }
        class
    }

    /// The variable an assignment to a single name declares: `x = 1`, `x: int = 1`, `x: int`.
    pub(super) fn variable(&self, statement: Node<'_>) -> Option<Variable> {
        let assignment = named(statement).into_iter().find(|n| n.kind() == "assignment")?;
        let left = assignment.child_by_field_name("left")?;
        if left.kind() != "identifier" {
            return None;
        }
        let annotation = assignment.child_by_field_name("type");
        let value = assignment.child_by_field_name("right");
        Some(Variable {
            name: self.text(left).to_owned(),
            annotation: annotation.map(|t| self.annotation(t)),
            annotation_text: annotation.map(|t| self.text(t).to_owned()),
            value: value.map(|v| self.value(v)),
            span: span(assignment),
            hash: value.map(|_| digest(&dedented(assignment, self.source))),
        })
    }

    /// A type annotation; a string one (`"Item"`) reads as the expression it holds.
    pub(super) fn annotation(&self, node: Node<'_>) -> Expr {
        let inner = if node.kind() == "type" {
            named(node).first().copied().unwrap_or(node)
        } else {
            node
        };
        unquoted(self.expr(inner))
    }

    pub(super) fn function(&self, node: Node<'_>, decorators: Vec<Expr>) -> Function {
        let name = self.name(node);
        let parameters = node
            .child_by_field_name("parameters")
            .map(|p| self.parameters(p))
            .unwrap_or_default();
        let returns = node.child_by_field_name("return_type");
        let written: Vec<String> = node
            .child_by_field_name("parameters")
            .map(named)
            .unwrap_or_default()
            .into_iter()
            .map(|p| self.text(p).split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|p| p != "self" && p != "cls")
            .collect();
        let body = node.child_by_field_name("body").map(|b| self.statements(b)).unwrap_or_default();
        Function {
            signature: format!("{name}({})", written.join(", ")),
            name,
            parameters,
            returns: returns.map(|r| self.annotation(r)),
            returns_text: returns.map(|r| self.text(r).to_owned()),
            decorators,
            body,
            span: span(node),
            hash: digest(&dedented(node, self.source)),
            branches: node
                .child_by_field_name("body")
                .map_or(1, |b| crate::branches::branches(b, &crate::branches::PYTHON)),
        }
    }

    pub(super) fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
        let mut found = Vec::new();
        for parameter in named(node) {
            let (name, annotation, default) = match parameter.kind() {
                "identifier" => (self.text(parameter).to_owned(), None, None),
                "typed_parameter" => {
                    let name = named(parameter)
                        .into_iter()
                        .find(|n| n.kind() != "type")
                        .map(|n| self.text(n).trim_start_matches('*').to_owned())
                        .unwrap_or_default();
                    (name, parameter.child_by_field_name("type"), None)
                }
                "default_parameter" | "typed_default_parameter" => (
                    self.name(parameter),
                    parameter.child_by_field_name("type"),
                    parameter.child_by_field_name("value"),
                ),
                "list_splat_pattern" | "dictionary_splat_pattern" => (self.text(parameter).trim_start_matches('*').to_owned(), None, None),
                _ => continue,
            };
            found.push(Parameter {
                name,
                annotation: annotation.map(|a| self.annotation(a)),
                default: default.map(|d| self.expr(d)),
            });
        }
        found
    }
}

/// An annotation with its string parts read as the names they hold, at any depth: `list["Item"]`.
pub(super) fn unquoted(expr: Expr) -> Expr {
    match expr {
        Expr::Text(_) => quoted(expr),
        Expr::Subscript(value, index) => Expr::Subscript(value, index.into_iter().map(unquoted).collect()),
        Expr::Other(parts) => Expr::Other(parts.into_iter().map(unquoted).collect()),
        other => other,
    }
}

/// A string annotation (`"Item"`, `"list[Item]"`) as the name it holds: a dotted name, or the name before `[`.
pub(super) fn quoted(expr: Expr) -> Expr {
    let Expr::Text(text) = &expr else { return expr };
    let head = text.split('[').next().unwrap_or(text).trim();
    if head.is_empty() || !head.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.') {
        return expr;
    }
    let mut parts = head.split('.');
    let first = Expr::Name(parts.next().unwrap_or_default().to_owned());
    let named = parts.fold(first, |object, name| Expr::Attr(Box::new(object), name.to_owned()));
    match text.split_once('[') {
        Some((_, inner)) => Expr::Subscript(
            Box::new(named),
            inner
                .trim_end_matches(']')
                .split(',')
                .map(|part| quoted(Expr::Text(part.trim().to_owned())))
                .collect(),
        ),
        None => named,
    }
}
