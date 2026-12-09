//! Python string literals: their text, f-strings as the text and the names they interpolate, and concatenations.

use super::*;

impl<'s> Reader<'s> {
    /// A string's text; an f-string's interpolations are the expressions they hold.
    pub(super) fn string(&self, node: Node<'_>) -> Expr {
        let start = named(node)
            .into_iter()
            .find(|n| n.kind() == "string_start")
            .map(|n| self.text(n))
            .unwrap_or("\"");
        let prefix = start.trim_end_matches(['"', '\'']).to_ascii_lowercase();
        let raw = prefix.contains('r');
        let formatted = prefix.contains('f');
        let mut parts = Vec::new();
        for part in named(node) {
            match part.kind() {
                "string_content" => {
                    let mut content = self.text(part).to_owned();
                    if formatted {
                        content = content.replace("{{", "{").replace("}}", "}");
                    }
                    parts.push(Expr::Text(if raw { content } else { crate::syntax::unescape(&content) }));
                }
                "escape_sequence" => parts.push(Expr::Text(crate::syntax::unescape(self.text(part)))),
                "interpolation" => {
                    if let Some(expression) = part.child_by_field_name("expression") {
                        parts.push(self.expr(expression));
                    }
                }
                _ => {}
            }
        }
        concat(parts)
    }
}

/// Parts of a string joined: one text when nothing is interpolated.
pub(super) fn concat(parts: Vec<Expr>) -> Expr {
    let mut merged: Vec<Expr> = Vec::new();
    for part in parts {
        match (merged.last_mut(), part) {
            (Some(Expr::Text(last)), Expr::Text(next)) => last.push_str(&next),
            (_, Expr::Concat(inner)) => merged.extend(inner),
            (_, part) => merged.push(part),
        }
    }
    match merged.len() {
        0 => Expr::Text(String::new()),
        1 if matches!(merged[0], Expr::Text(_)) => merged.remove(0),
        _ => Expr::Concat(merged),
    }
}
