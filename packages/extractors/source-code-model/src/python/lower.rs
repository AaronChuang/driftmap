//! Python sources read into the model's shape (`ir`) with tree-sitter's Python grammar.

use std::collections::BTreeMap;

use anyhow::{Result, anyhow};
use tree_sitter::{Node, Parser};

use super::ir::{Argument, Class, Expr, File, Function, Imported, Parameter, Variable};
use crate::Source;
use crate::model::{dedented, digest};
use crate::syntax::span;
use crate::syntax::{fields, named, text};

mod definitions;
mod expressions;
mod strings;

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
    reader.nested_imports(&mut file, tree.root_node());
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
        let module = self.imported_module(file, from);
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

    /// The imports inside functions and methods (`from app.services.runner import runner` in a method body), as the
    /// module's: a name such an import binds means that module's definition wherever it is read. A name the module's own
    /// imports bind keeps their meaning.
    fn nested_imports(&self, file: &mut File, root: Node<'_>) {
        let mut found = Vec::new();
        nested(root, false, &mut found);
        for statement in found {
            let module = std::mem::take(&mut file.imports);
            self.import(file, statement);
            let local = std::mem::replace(&mut file.imports, module);
            for (name, imported) in local {
                file.imports.entry(name).or_insert(imported);
            }
        }
    }

    /// The module a `from … import` names, with a relative one (`from ..core import x`) resolved against the file's
    /// package.
    fn imported_module(&self, file: &File, node: Node<'_>) -> String {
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
}

enum Definition {
    Class(Class),
    Function(Function),
}

/// The import statements inside a function's body, under `node` (`inside` one already).
fn nested<'t>(node: Node<'t>, inside: bool, found: &mut Vec<Node<'t>>) {
    for child in named(node) {
        match child.kind() {
            "import_statement" | "import_from_statement" if inside => found.push(child),
            "function_definition" => nested(child, true, found),
            _ => nested(child, inside, found),
        }
    }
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

#[cfg(test)]
mod tests {
    use super::definitions::quoted;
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
    fn an_import_in_a_function_binds_its_name_for_the_module_unless_the_module_binds_it() {
        let file = file(
            "from app.core import config\nclass S:\n    async def run(self):\n        from app.services.runner import runner\n        from app.other import config\n        import json\n        return runner.start()\n",
        );
        assert!(matches!(&file.imports["runner"], Imported::Symbol(m, s) if m == "app.services.runner" && s == "runner"));
        assert!(matches!(&file.imports["config"], Imported::Symbol(m, _) if m == "app.core"));
        assert!(matches!(&file.imports["json"], Imported::Module(m) if m == "json"));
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
