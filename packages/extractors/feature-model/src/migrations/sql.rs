//! SQL text as statements of tokens: names (quoted or not), strings, numbers and punctuation, without comments, split
//! at the semicolons outside strings, quoted names and dollar-quoted bodies (`$$ … $$`, which hold whole functions).

/// A token of a statement.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Token {
    /// An unquoted name, keyword or number, as written.
    Word(String),
    /// A quoted name (`"Order"`, `` `order` ``, `[order]`), without its quotes.
    Quoted(String),
    /// A string or a dollar-quoted body.
    Text(String),
    Punct(char),
}

impl Token {
    /// Whether it is the keyword `word`, in any case.
    pub(crate) fn is(&self, word: &str) -> bool {
        matches!(self, Token::Word(written) if written.eq_ignore_ascii_case(word))
    }

    /// The name it is: an unquoted one folded to lower case, as PostgreSQL and most databases fold it.
    pub(crate) fn name(&self) -> Option<String> {
        match self {
            Token::Word(written) => Some(written.to_ascii_lowercase()),
            Token::Quoted(written) => Some(written.clone()),
            _ => None,
        }
    }
}

/// The statements of a SQL file, each as its tokens.
pub(crate) fn statements(text: &str) -> Vec<Vec<Token>> {
    let characters: Vec<char> = text.chars().collect();
    let mut statements = Vec::new();
    let mut current = Vec::new();
    let mut at = 0;
    while at < characters.len() {
        let character = characters[at];
        let next = characters.get(at + 1).copied();
        if character.is_whitespace() {
            at += 1;
        } else if character == '-' && next == Some('-') {
            at = until(&characters, at, "\n").unwrap_or(characters.len());
        } else if character == '/' && next == Some('*') {
            at = until(&characters, at + 2, "*/").map_or(characters.len(), |end| end + 1);
        } else if character == ';' {
            if !current.is_empty() {
                statements.push(std::mem::take(&mut current));
            }
            at += 1;
        } else if let Some((token, end)) = quoted(&characters, at) {
            current.push(token);
            at = end;
        } else if character.is_alphanumeric() || character == '_' {
            let start = at;
            while at < characters.len() && (characters[at].is_alphanumeric() || characters[at] == '_' || characters[at] == '$') {
                at += 1;
            }
            current.push(Token::Word(characters[start..at].iter().collect()));
        } else {
            current.push(Token::Punct(character));
            at += 1;
        }
    }
    if !current.is_empty() {
        statements.push(current);
    }
    statements
}

/// Where `ending` next starts at or after `from`.
fn until(characters: &[char], from: usize, ending: &str) -> Option<usize> {
    let ending: Vec<char> = ending.chars().collect();
    (from..characters.len()).find(|at| characters[*at..].starts_with(&ending))
}

/// A string, quoted name or dollar-quoted body starting at `at`, and where it ends.
fn quoted(characters: &[char], at: usize) -> Option<(Token, usize)> {
    let (close, make): (char, fn(String) -> Token) = match characters[at] {
        '\'' => ('\'', Token::Text),
        '"' => ('"', Token::Quoted),
        '`' => ('`', Token::Quoted),
        '[' if characters.get(at + 1).is_some_and(|c| c.is_alphabetic() || *c == '_') => (']', Token::Quoted),
        '$' => return dollar(characters, at),
        _ => return None,
    };
    let mut text = String::new();
    let mut index = at + 1;
    while index < characters.len() {
        if characters[index] == close {
            // A doubled quote stands for itself.
            if characters.get(index + 1) == Some(&close) && close != ']' {
                text.push(close);
                index += 2;
                continue;
            }
            return Some((make(text), index + 1));
        }
        text.push(characters[index]);
        index += 1;
    }
    Some((make(text), characters.len()))
}

/// A dollar-quoted body (`$$ … $$`, `$fn$ … $fn$`) starting at `at`.
fn dollar(characters: &[char], at: usize) -> Option<(Token, usize)> {
    let mut end = at + 1;
    while end < characters.len() && (characters[end].is_alphanumeric() || characters[end] == '_') {
        end += 1;
    }
    if characters.get(end) != Some(&'$') {
        return None;
    }
    let tag: String = characters[at..=end].iter().collect();
    let body = end + 1;
    let close = until(characters, body, &tag).unwrap_or(characters.len());
    let text = characters[body..close.min(characters.len())].iter().collect();
    Some((Token::Text(text), (close + tag.chars().count()).min(characters.len())))
}
