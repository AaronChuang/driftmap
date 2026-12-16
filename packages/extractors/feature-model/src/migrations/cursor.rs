//! Reading a statement's tokens in order: keywords, names, parenthesized groups and comma-separated parts.

use super::sql::Token;

/// A table's name, with the schema it is in when one is named.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Name {
    pub(crate) schema: Option<String>,
    pub(crate) name: String,
}

pub(crate) struct Cursor<'t> {
    tokens: &'t [Token],
    at: usize,
}

impl<'t> Cursor<'t> {
    pub(crate) fn new(tokens: &'t [Token]) -> Self {
        Cursor { tokens, at: 0 }
    }

    pub(crate) fn done(&self) -> bool {
        self.at >= self.tokens.len()
    }

    pub(crate) fn peek(&self) -> Option<&'t Token> {
        self.tokens.get(self.at)
    }

    /// Whether the next tokens are the keywords `words`, in order; they are read when they are.
    pub(crate) fn eat(&mut self, words: &[&str]) -> bool {
        let matches = words
            .iter()
            .enumerate()
            .all(|(offset, word)| self.tokens.get(self.at + offset).is_some_and(|token| token.is(word)));
        if matches {
            self.at += words.len();
        }
        matches
    }

    /// Whether the next token is the keyword `word`, without reading it.
    pub(crate) fn sees(&self, word: &str) -> bool {
        self.peek().is_some_and(|token| token.is(word))
    }

    pub(crate) fn punct(&mut self, character: char) -> bool {
        let found = self.peek() == Some(&Token::Punct(character));
        if found {
            self.at += 1;
        }
        found
    }

    /// The next name, quoted or not.
    pub(crate) fn ident(&mut self) -> Option<String> {
        let name = self.peek()?.name()?;
        self.at += 1;
        Some(name)
    }

    /// A table's name, `schema.table` or `table` (a database in front, `db.schema.table`, is left out).
    pub(crate) fn name(&mut self) -> Option<Name> {
        let mut parts = vec![self.ident()?];
        while self.peek() == Some(&Token::Punct('.')) && self.tokens.get(self.at + 1).and_then(Token::name).is_some() {
            self.at += 1;
            parts.push(self.ident()?);
        }
        let name = parts.pop()?;
        Some(Name { schema: parts.pop(), name })
    }

    /// The tokens inside the parentheses that open next, read past their closing one.
    pub(crate) fn group(&mut self) -> Option<&'t [Token]> {
        if self.peek() != Some(&Token::Punct('(')) {
            return None;
        }
        let start = self.at + 1;
        let mut depth = 0usize;
        for index in self.at..self.tokens.len() {
            match &self.tokens[index] {
                Token::Punct('(') => depth += 1,
                Token::Punct(')') => {
                    depth -= 1;
                    if depth == 0 {
                        self.at = index + 1;
                        return Some(&self.tokens[start..index]);
                    }
                }
                _ => {}
            }
        }
        None
    }

    /// The names in the parentheses that open next: `(id, "Order")`.
    pub(crate) fn names(&mut self) -> Vec<String> {
        self.group()
            .map(|inside| parts(inside).iter().filter_map(|part| part.first().and_then(Token::name)).collect())
            .unwrap_or_default()
    }

    /// What is left of the statement.
    pub(crate) fn rest(&self) -> &'t [Token] {
        &self.tokens[self.at.min(self.tokens.len())..]
    }
}

/// Tokens split at the commas outside parentheses.
pub(crate) fn parts(tokens: &[Token]) -> Vec<&[Token]> {
    let mut found = Vec::new();
    let (mut depth, mut start) = (0usize, 0);
    for (index, token) in tokens.iter().enumerate() {
        match token {
            Token::Punct('(') => depth += 1,
            Token::Punct(')') => depth = depth.saturating_sub(1),
            Token::Punct(',') if depth == 0 => {
                found.push(&tokens[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    found.push(&tokens[start..]);
    found.into_iter().filter(|part| !part.is_empty()).collect()
}

/// Tokens as SQL writes them: words spaced apart, punctuation close to them (`NUMERIC(10, 2)`, `TEXT[]`).
pub(crate) fn written(tokens: &[Token]) -> String {
    let mut text = String::new();
    for token in tokens {
        match token {
            Token::Word(word) => {
                if text.ends_with(|c: char| c.is_alphanumeric() || c == '_' || c == ')' || c == ',') {
                    text.push(' ');
                }
                text.push_str(word);
            }
            Token::Quoted(name) => {
                if !text.is_empty() && !text.ends_with('(') {
                    text.push(' ');
                }
                text.push_str(name);
            }
            Token::Text(value) => text.push_str(&format!("'{value}'")),
            Token::Punct(character) => text.push(*character),
        }
    }
    text
}
