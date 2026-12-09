//! Kotlin string literals: their text, with `$name` and `${…}` templates as the expressions they hold.

use super::*;

impl<'s> Reader<'s> {
    /// A string or template: its literal parts as text, `${…}` as the expression it holds.
    pub(super) fn string(&self, node: Node<'_>) -> Expr {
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
            *first = crate::syntax::dedent_block(first.trim_start_matches(['\r', '\n']));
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
