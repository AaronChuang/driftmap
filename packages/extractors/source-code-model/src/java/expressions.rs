//! Java expressions and statements, as far as the model reads them: calls, `new`, references, assignments, locals,
//! lambdas, string literals and text blocks, and the rest by what they hold.

use super::*;
use crate::syntax::{dedent_block, unescape};

impl<'s> Reader<'s> {
    pub(super) fn all(&self, node: Node<'_>) -> Vec<Expr> {
        named(node).into_iter().map(|child| self.expr(child)).collect()
    }

    pub(super) fn boxed(&self, node: Node<'_>, field: &str) -> Option<Box<Expr>> {
        node.child_by_field_name(field).map(|child| Box::new(self.expr(child)))
    }

    pub(super) fn other(&self, node: Node<'_>) -> Expr {
        Expr::Other(self.text(node).to_owned(), self.all(node))
    }

    /// An expression or statement in the model's shape.
    pub(super) fn expr(&self, node: Node<'_>) -> Expr {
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
                    None,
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
