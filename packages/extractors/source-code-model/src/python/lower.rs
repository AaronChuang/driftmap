//! Python sources read into the model's shape (`ir`) with tree-sitter's Python grammar.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use super::ir::{Argument, Class, Expr, File, Function, Imported, Parameter, Variable};
use crate::Source;
use crate::java::span;
use crate::model::{dedented, digest};
use crate::syntax::{fields, named, text};

/// Reads a Python source file as the module `module`.
pub fn lower(source: &Source, module: &str, is_package: bool) -> Result<File> {
    let mut parser = Parser::new();
    parser
        .set_language(&tree_sitter_python::LANGUAGE.into())
        .map_err(|error| anyhow!("The Python grammar could not load: {error}"))?;
    let tree = parser
        .parse(&source.text, None)
        .ok_or_else(|| anyhow!("{} could not be parsed", source.path))?;
    let package = if is_package {
        module.to_owned()
    } else {
        module.rsplit_once('.').map_or("", |(package, _)| package).to_owned()
    };
    let reader = Reader { source: &source.text };
    let mut file = File {
        path: source.path.clone(),
        module: module.to_owned(),
        package,
        project: source.project.clone(),
        imports: BTreeMap::new(),
        classes: Vec::new(),
        functions: Vec::new(),
        variables: Vec::new(),
        statements: Vec::new(),
    };
    reader.top(&mut file, tree.root_node());
    Ok(file)
}

struct Reader<'s> {
    source: &'s str,
}

impl<'s> Reader<'s> {
    fn text(&self, node: Node<'_>) -> &'s str {
        text(node, self.source)
    }

    fn name(&self, node: Node<'_>) -> String {
        node.child_by_field_name("name")
            .map(|n| self.text(n).to_owned())
            .unwrap_or_default()
    }

    /// The module's top-level statements; imports and definitions under `if` and `try` count too.
    fn top(&self, file: &mut File, node: Node<'_>) {
        for statement in named(node) {
            match statement.kind() {
                "import_statement" | "import_from_statement" => self.import(file, statement),
                "class_definition" => file.classes.push(self.class(statement)),
                "function_definition" => file.functions.push(self.function(statement, Vec::new())),
                "decorated_definition" => match self.decorated(statement) {
                    Some(Definition::Class(class)) => file.classes.push(class),
                    Some(Definition::Function(function)) => file.functions.push(function),
                    None => {}
                },
                "expression_statement" => match self.variable(statement) {
                    Some(variable) => file.variables.push(variable),
                    None => file.statements.push(self.any(statement)),
                },
                "if_statement" | "try_statement" => {
                    let before = file.imports.len();
                    for block in blocks(statement) {
                        self.top(file, block);
                    }
                    if file.imports.len() == before {
                        file.statements.push(self.any(statement));
                    }
                }
                "comment" => {}
                _ => file.statements.push(self.any(statement)),
            }
        }
    }

    fn import(&self, file: &mut File, node: Node<'_>) {
        if node.kind() == "import_statement" {
            for name in fields(node, "name") {
                if name.kind() == "aliased_import" {
                    let module = name.child_by_field_name("name").map(|n| self.text(n)).unwrap_or_default();
                    let alias = name.child_by_field_name("alias").map(|n| self.text(n)).unwrap_or_default();
                    file.imports.insert(alias.to_owned(), Imported::Module(module.to_owned()));
                } else {
                    let module = self.text(name);
                    let first = module.split('.').next().unwrap_or(module);
                    file.imports.insert(first.to_owned(), Imported::Module(first.to_owned()));
                }
            }
            return;
        }
        let Some(from) = node.child_by_field_name("module_name") else {
            return;
        };
        let module = self.from_module(file, from);
        for name in fields(node, "name") {
            let (symbol, alias) = if name.kind() == "aliased_import" {
                (
                    name.child_by_field_name("name").map(|n| self.text(n)).unwrap_or_default(),
                    name.child_by_field_name("alias").map(|n| self.text(n)).unwrap_or_default(),
                )
            } else {
                (self.text(name), self.text(name))
            };
            file.imports
                .insert(alias.to_owned(), Imported::Symbol(module.clone(), symbol.to_owned()));
        }
    }

    /// The module a `from … import` names, with a relative one (`from ..core import x`) resolved against the file's
    /// package.
    fn from_module(&self, file: &File, node: Node<'_>) -> String {
        if node.kind() != "relative_import" {
            return self.text(node).to_owned();
        }
        let written = self.text(node);
        let dots = written.chars().take_while(|c| *c == '.').count();
        let rest = written[dots..].trim();
        let mut base: Vec<&str> = file.package.split('.').filter(|p| !p.is_empty()).collect();
        for _ in 1..dots {
            base.pop();
        }
        if !rest.is_empty() {
            base.push(rest);
        }
        base.join(".")
    }

    fn decorated(&self, node: Node<'_>) -> Option<Definition> {
        let decorators: Vec<Expr> = named(node)
            .into_iter()
            .filter(|n| n.kind() == "decorator")
            .filter_map(|n| named(n).first().map(|e| self.expr(*e)))
            .collect();
        let definition = node.child_by_field_name("definition")?;
        match definition.kind() {
            "class_definition" => Some(Definition::Class(self.class(definition))),
            "function_definition" => Some(Definition::Function(self.function(definition, decorators))),
            _ => None,
        }
    }

    fn class(&self, node: Node<'_>) -> Class {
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
    fn variable(&self, statement: Node<'_>) -> Option<Variable> {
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
    fn annotation(&self, node: Node<'_>) -> Expr {
        let inner = if node.kind() == "type" {
            named(node).first().copied().unwrap_or(node)
        } else {
            node
        };
        unquoted(self.expr(inner))
    }

    fn function(&self, node: Node<'_>, decorators: Vec<Expr>) -> Function {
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
        }
    }

    fn parameters(&self, node: Node<'_>) -> Vec<Parameter> {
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

    /// A block's statements.
    fn statements(&self, block: Node<'_>) -> Vec<Expr> {
        named(block).into_iter().map(|s| self.any(s)).collect()
    }

    /// A statement or expression.
    fn any(&self, node: Node<'_>) -> Expr {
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

    fn for_statement(&self, node: Node<'_>) -> Expr {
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

    fn with_statement(&self, node: Node<'_>) -> Expr {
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
    fn bound(&self, node: Node<'_>) -> Vec<String> {
        match node.kind() {
            "identifier" => vec![self.text(node).to_owned()],
            "pattern_list" | "tuple_pattern" | "list_pattern" | "tuple" | "list" | "expression_list" => {
                named(node).into_iter().flat_map(|n| self.bound(n)).collect()
            }
            _ => Vec::new(),
        }
    }

    fn expr(&self, node: Node<'_>) -> Expr {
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
    fn assignment(&self, node: Node<'_>) -> Expr {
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
    fn value(&self, node: Node<'_>) -> Expr {
        if node.kind() == "expression_list" {
            Expr::Other(named(node).into_iter().map(|n| self.expr(n)).collect())
        } else {
            self.expr(node)
        }
    }

    fn arguments(&self, node: Node<'_>) -> Vec<Argument> {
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

    /// A string's text; an f-string's interpolations are the expressions they hold.
    fn string(&self, node: Node<'_>) -> Expr {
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
                    parts.push(Expr::Text(if raw { content } else { crate::java::unescape(&content) }));
                }
                "escape_sequence" => parts.push(Expr::Text(crate::java::unescape(self.text(part)))),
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

enum Definition {
    Class(Class),
    Function(Function),
}

/// The blocks of an `if` or `try` statement and its clauses.
fn blocks(node: Node<'_>) -> Vec<Node<'_>> {
    let mut found = Vec::new();
    for child in named(node) {
        if child.kind() == "block" {
            found.push(child);
        } else if child.kind().ends_with("_clause") {
            found.extend(blocks(child));
        }
    }
    found
}

/// Parts of a string joined: one text when nothing is interpolated.
fn concat(parts: Vec<Expr>) -> Expr {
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

/// An annotation with its string parts read as the names they hold, at any depth: `list["Item"]`.
fn unquoted(expr: Expr) -> Expr {
    match expr {
        Expr::Text(_) => quoted(expr),
        Expr::Subscript(value, index) => Expr::Subscript(value, index.into_iter().map(unquoted).collect()),
        Expr::Other(parts) => Expr::Other(parts.into_iter().map(unquoted).collect()),
        other => other,
    }
}

/// A string annotation (`"Item"`, `"list[Item]"`) as the name it holds: a dotted name, or the name before `[`.
fn quoted(expr: Expr) -> Expr {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn file(code: &str) -> File {
        let source = Source {
            path: "app/x.py".to_owned(),
            text: code.to_owned(),
            project: ".".to_owned(),
        };
        lower(&source, "app.x", false).unwrap()
    }

    #[test]
    fn imports_bind_modules_and_symbols_relative_ones_against_the_package() {
        let file = file("import os\nimport httpx as h\nfrom ..core import config\nfrom .deps import SessionDep as S\n");
        assert!(matches!(&file.imports["os"], Imported::Module(m) if m == "os"));
        assert!(matches!(&file.imports["h"], Imported::Module(m) if m == "httpx"));
        assert!(matches!(&file.imports["config"], Imported::Symbol(m, s) if m == "core" && s == "config"));
        assert!(matches!(&file.imports["S"], Imported::Symbol(m, s) if m == "app.deps" && s == "SessionDep"));
    }

    #[test]
    fn f_strings_read_as_text_and_the_names_they_interpolate() {
        let file = file("URL = f\"{BASE}/charges\"\n");
        assert_eq!(
            file.variables[0].value,
            Some(Expr::Concat(vec![Expr::Name("BASE".to_owned()), Expr::Text("/charges".to_owned())]))
        );
    }

    #[test]
    fn a_string_annotation_reads_as_the_name_it_holds() {
        assert_eq!(quoted(Expr::Text("Item".to_owned())), Expr::Name("Item".to_owned()));
    }
}
