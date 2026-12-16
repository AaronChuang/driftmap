//! The services and RPCs a `.proto` file declares, read from its tokens: its `package`, each `service` and each `rpc`
//! in one. Messages, options and imports are passed over.

/// An RPC of a service: `SubmitTask` of `fibon.BrainService`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Rpc {
    /// The service's name, as code that generates from it names it: `BrainService`.
    pub(crate) service: String,
    pub(crate) method: String,
    /// The service's name with its package: `fibon.BrainService`.
    pub(crate) full: String,
    /// The name of the file declaring it, without `.proto`: generated Python modules are named after it
    /// (`brain_service_pb2`).
    pub(crate) file: String,
}

impl Rpc {
    /// The RPC as its service names it: `fibon.BrainService/SubmitTask`.
    pub(crate) fn name(&self) -> String {
        format!("{}/{}", self.full, self.method)
    }
}

/// The RPCs a `.proto` file declares; `file` is its path.
pub(crate) fn rpcs(file: &str, text: &str) -> Vec<Rpc> {
    let stem = file.rsplit('/').next().unwrap_or(file).trim_end_matches(".proto");
    let tokens = tokens(text);
    let mut package = String::new();
    let mut found = Vec::new();
    let mut depth = 0usize;
    // The service whose body is open, and the depth its body is at.
    let mut service: Option<(String, usize)> = None;
    let mut pending: Option<String> = None;
    let mut at = 0;
    while at < tokens.len() {
        let token = tokens[at].as_str();
        let next = tokens.get(at + 1).map(String::as_str);
        match token {
            "{" => {
                depth += 1;
                if let Some(name) = pending.take() {
                    service = Some((name, depth));
                }
            }
            "}" => {
                if service.as_ref().is_some_and(|(_, body)| *body == depth) {
                    service = None;
                }
                depth = depth.saturating_sub(1);
            }
            "package" if depth == 0 => package = next.unwrap_or_default().to_owned(),
            "service" if depth == 0 => pending = next.map(str::to_owned),
            "rpc" => {
                if let (Some((name, body)), Some(method)) = (&service, next)
                    && *body == depth
                {
                    let full = if package.is_empty() {
                        name.clone()
                    } else {
                        format!("{package}.{name}")
                    };
                    found.push(Rpc {
                        service: name.clone(),
                        method: method.to_owned(),
                        full,
                        file: stem.to_owned(),
                    });
                }
            }
            _ => {}
        }
        at += 1;
    }
    found
}

/// A file's words (names, dotted ones whole) and its other characters one by one, without comments or strings.
fn tokens(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut word = String::new();
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        if character.is_alphanumeric() || character == '_' || character == '.' {
            word.push(character);
            continue;
        }
        if !word.is_empty() {
            tokens.push(std::mem::take(&mut word));
        }
        match character {
            '/' if characters.peek() == Some(&'/') => {
                for skipped in characters.by_ref() {
                    if skipped == '\n' {
                        break;
                    }
                }
            }
            '/' if characters.peek() == Some(&'*') => {
                characters.next();
                let mut star = false;
                for skipped in characters.by_ref() {
                    if star && skipped == '/' {
                        break;
                    }
                    star = skipped == '*';
                }
            }
            '"' | '\'' => {
                let mut escaped = false;
                for skipped in characters.by_ref() {
                    if !escaped && skipped == character {
                        break;
                    }
                    escaped = !escaped && skipped == '\\';
                }
            }
            character if character.is_whitespace() => {}
            character => tokens.push(character.to_string()),
        }
    }
    if !word.is_empty() {
        tokens.push(word);
    }
    tokens
}
