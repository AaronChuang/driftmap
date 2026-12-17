//! Kotlin expressions and statements, as far as the model reads them: calls (a constructor call is one named for its
//! type), references, assignments, locals, lambdas and the rest by what they hold.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn all(&self, node: Node<'_>) -> Vec<Expr> {
        named(node).into_iter().map(|child| self.expr(child)).collect()
    }

    pub(super) fn other(&self, node: Node<'_>) -> Expr {
        Expr::Other(self.text(node).to_owned(), self.all(node))
    }

    /// An expression or statement in the model's shape.
    pub(super) fn expr(&self, node: Node<'_>) -> Expr {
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
                    .rev()
                    .find(|n| n.kind() == "identifier")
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
                            .map(|t| self.text(t).to_owned())
                            .or_else(|| self.injected(node).filter(|_| one)),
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
                let code = Code {
                    span: span(node),
                    hash: digest(&dedented(node, self.source)),
                    branches: crate::branches::branches(node, &crate::branches::KOTLIN),
                };
                Expr::Lambda(parameters, body, Some(code))
            }
            "number_literal" | "float_literal" | "character_literal" | "true" | "false" | "null" => {
                Expr::Constant(self.text(node).to_owned())
            }
            _ => self.other(node),
        }
    }

    pub(super) fn call(&self, node: Node<'_>) -> Expr {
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
            // `get("/p") { … }`: the grammar reads a trailing lambda after arguments as a call of the call before it;
            // the lambda is that call's last argument.
            "call_expression" if !arguments.is_empty() => match self.call(*callee) {
                Expr::Call {
                    receiver,
                    name,
                    arguments: mut leading,
                } => {
                    leading.extend(arguments);
                    Expr::Call {
                        receiver,
                        name,
                        arguments: leading,
                    }
                }
                inner => Expr::Other(self.text(node).to_owned(), std::iter::once(inner).chain(arguments).collect()),
            },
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
}
