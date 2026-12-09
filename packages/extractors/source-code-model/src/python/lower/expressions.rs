//! Python statements and expressions, as far as the model reads them: calls with their arguments, attributes,
//! assignments (`for` and `with` bind names too) and the rest by what they hold.

use super::strings::concat;
use super::*;

impl<'s> Reader<'s> {
    /// A block's statements.
    pub(super) fn statements(&self, block: Node<'_>) -> Vec<Expr> {
        named(block).into_iter().map(|s| self.any(s)).collect()
    }

    /// A statement or expression.
    pub(super) fn any(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            "block" => Expr::Other(self.statements(node)),
            "expression_statement" => Expr::Other(named(node).into_iter().map(|n| self.expr(n)).collect()),
            // A function or class defined inside a function is code of its own, not this one's.
            "function_definition" | "class_definition" | "decorated_definition" | "comment" => Expr::Other(Vec::new()),
            "for_statement" | "for_in_clause" => self.for_statement(node),
            "with_statement" => self.with_statement(node),
            _ => self.expr(node),
        }
    }

    pub(super) fn for_statement(&self, node: Node<'_>) -> Expr {
        let mut parts = Vec::new();
        if let Some(right) = node.child_by_field_name("right") {
            parts.push(self.expr(right));
        }
        if let Some(left) = node.child_by_field_name("left") {
            parts.extend(self.bound(left).into_iter().map(|name| Expr::Bind(name, None)));
        }
        for field in ["body", "alternative"] {
            if let Some(child) = node.child_by_field_name(field) {
                parts.push(self.any(child));
            }
        }
        Expr::Other(parts)
    }

    pub(super) fn with_statement(&self, node: Node<'_>) -> Expr {
        let mut parts = Vec::new();
        let clause = named(node).into_iter().find(|n| n.kind() == "with_clause");
        for item in clause.map(named).unwrap_or_default() {
            let Some(value) = item.child_by_field_name("value") else { continue };
            if value.kind() == "as_pattern" {
                let expression = named(value).first().map(|e| self.expr(*e));
                let alias = value.child_by_field_name("alias").map(|a| self.text(a).trim().to_owned());
                match (expression, alias) {
                    (Some(expression), Some(alias)) => parts.push(Expr::Bind(alias, Some(Box::new(expression)))),
                    (Some(expression), None) => parts.push(expression),
                    _ => {}
                }
            } else {
                parts.push(self.expr(value));
            }
        }
        if let Some(body) = node.child_by_field_name("body") {
            parts.push(self.any(body));
        }
        Expr::Other(parts)
    }

    /// The names a `for` target or assignment target binds.
    pub(super) fn bound(&self, node: Node<'_>) -> Vec<String> {
        match node.kind() {
            "identifier" => vec![self.text(node).to_owned()],
            "pattern_list" | "tuple_pattern" | "list_pattern" | "tuple" | "list" | "expression_list" => {
                named(node).into_iter().flat_map(|n| self.bound(n)).collect()
            }
            _ => Vec::new(),
        }
    }

    pub(super) fn expr(&self, node: Node<'_>) -> Expr {
        match node.kind() {
            "identifier" => Expr::Name(self.text(node).to_owned()),
            "attribute" => {
                let object = node.child_by_field_name("object").map_or(Expr::Other(Vec::new()), |o| self.expr(o));
                let name = node.child_by_field_name("attribute").map(|a| self.text(a)).unwrap_or_default();
                Expr::Attr(Box::new(object), name.to_owned())
            }
            "call" => {
                let function = node
                    .child_by_field_name("function")
                    .map_or(Expr::Other(Vec::new()), |f| self.expr(f));
                let arguments = node
                    .child_by_field_name("arguments")
                    .map(|a| {
                        if a.kind() == "argument_list" {
                            self.arguments(a)
                        } else {
                            vec![Argument {
                                name: None,
                                value: self.expr(a),
                            }]
                        }
                    })
                    .unwrap_or_default();
                Expr::Call(Box::new(function), arguments)
            }
            "string" => self.string(node),
            "concatenated_string" => concat(named(node).into_iter().map(|s| self.string(s)).collect()),
            "integer" | "float" | "true" | "false" | "none" => Expr::Constant(self.text(node).to_owned()),
            "await" | "parenthesized_expression" | "type" => named(node).first().map_or(Expr::Other(Vec::new()), |n| self.expr(*n)),
            "assignment" => self.assignment(node),
            "augmented_assignment" => {
                let left = node.child_by_field_name("left").map_or(Expr::Other(Vec::new()), |l| self.expr(l));
                let right = node.child_by_field_name("right").map_or(Expr::Other(Vec::new()), |r| self.expr(r));
                Expr::Update(Box::new(left), Box::new(right))
            }
            "named_expression" => {
                let name = self.name(node);
                let value = node.child_by_field_name("value").map_or(Expr::Other(Vec::new()), |v| self.expr(v));
                Expr::Assign(vec![Expr::Name(name)], None, Box::new(value))
            }
            "subscript" => {
                let value = node.child_by_field_name("value").map_or(Expr::Other(Vec::new()), |v| self.expr(v));
                let index = fields(node, "subscript").into_iter().map(|s| self.expr(s)).collect();
                Expr::Subscript(Box::new(value), index)
            }
            "lambda" => {
                let parameters = node
                    .child_by_field_name("parameters")
                    .map(|p| named(p).into_iter().map(|n| self.text(n).to_owned()).collect())
                    .unwrap_or_default();
                let body = node.child_by_field_name("body").map_or(Expr::Other(Vec::new()), |b| self.expr(b));
                Expr::Lambda(parameters, Box::new(body))
            }
            "for_in_clause" | "for_statement" | "with_statement" | "block" => self.any(node),
            _ => Expr::Other(
                named(node)
                    .into_iter()
                    .filter(|n| n.kind() != "comment")
                    .map(|n| self.any(n))
                    .collect(),
            ),
        }
    }

    /// `a = b = value`, `a, b = value`, `self.x: T = value`.
    pub(super) fn assignment(&self, node: Node<'_>) -> Expr {
        let mut targets = Vec::new();
        let mut annotation = None;
        let mut current = node;
        loop {
            if let Some(left) = current.child_by_field_name("left") {
                if matches!(left.kind(), "pattern_list" | "tuple_pattern" | "list_pattern" | "expression_list") {
                    targets.extend(named(left).into_iter().map(|n| self.expr(n)));
                } else {
                    targets.push(self.expr(left));
                }
            }
            if annotation.is_none() {
                annotation = current.child_by_field_name("type").map(|t| Box::new(self.annotation(t)));
            }
            match current.child_by_field_name("right") {
                Some(right) if right.kind() == "assignment" => current = right,
                Some(right) => return Expr::Assign(targets, annotation, Box::new(self.value(right))),
                // `x: int` declares without assigning.
                None => return Expr::Other(Vec::new()),
            }
        }
    }

    /// An assignment's value: `a, b = 1, 2` is a tuple, read as its parts.
    pub(super) fn value(&self, node: Node<'_>) -> Expr {
        if node.kind() == "expression_list" {
            Expr::Other(named(node).into_iter().map(|n| self.expr(n)).collect())
        } else {
            self.expr(node)
        }
    }

    pub(super) fn arguments(&self, node: Node<'_>) -> Vec<Argument> {
        named(node)
            .into_iter()
            .filter(|n| n.kind() != "comment")
            .map(|argument| {
                if argument.kind() == "keyword_argument" {
                    Argument {
                        name: Some(self.name(argument)),
                        value: argument
                            .child_by_field_name("value")
                            .map_or(Expr::Other(Vec::new()), |v| self.expr(v)),
                    }
                } else {
                    Argument {
                        name: None,
                        value: self.expr(argument),
                    }
                }
            })
            .collect()
    }
}
