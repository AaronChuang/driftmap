//! Go statements and expressions, as far as the model reads them: calls, selectors, composite literals, definitions,
//! assignments, `range`, function literals and the rest by what they hold.

use super::*;

impl<'s> Reader<'s> {
    pub(super) fn block(&self, node: Node<'_>) -> Vec<Expr> {
        named(node)
            .into_iter()
            .flat_map(|n| if n.kind() == "statement_list" { named(n) } else { vec![n] })
            .filter(|n| n.kind() != "comment")
            .map(|s| self.statement(s))
            .collect()
    }

    pub(super) fn statement(&self, node: Node<'_>) -> Expr {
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

    pub(super) fn list(&self, node: Option<Node<'_>>) -> Vec<Expr> {
        node.map(|list| named(list).into_iter().map(|n| self.expr(n)).collect())
            .unwrap_or_default()
    }

    pub(super) fn expr(&self, node: Node<'_>) -> Expr {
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
                Expr::Text(crate::syntax::unescape(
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
    pub(super) fn argument(&self, node: Node<'_>) -> Expr {
        if node.kind() == "variadic_argument" {
            return named(node).first().map_or(Expr::Other(Vec::new()), |n| self.expr(*n));
        }
        self.expr(node)
    }

    /// A composite literal's element values; keys name fields, so they are left out.
    pub(super) fn elements(&self, body: Node<'_>) -> Vec<Expr> {
        named(body)
            .into_iter()
            .filter_map(|element| match element.kind() {
                "keyed_element" => element.child_by_field_name("value").map(|v| self.element(v)),
                "literal_element" => Some(self.element(element)),
                _ => None,
            })
            .collect()
    }

    pub(super) fn element(&self, node: Node<'_>) -> Expr {
        match named(node).first() {
            Some(inner) if inner.kind() == "literal_value" => Expr::Other(self.elements(*inner)),
            Some(inner) => self.expr(*inner),
            None => Expr::Other(Vec::new()),
        }
    }
}
