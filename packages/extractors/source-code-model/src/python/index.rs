//! Every own module and class of a repository's Python sources, read before any body is, so a name in any file
//! resolves to the module, class, function or variable it means by Python's import rules.

use std::collections::BTreeMap;

use super::ir::{Class, Expr, File, Function};

pub struct FnInfo<'a> {
    pub id: String,
    pub function: &'a Function,
}

/// A module variable, a class attribute, or an instance attribute an `__init__` assigns.
pub struct FieldInfo<'a> {
    pub id: String,
    pub annotation: Option<&'a Expr>,
    pub value: Option<&'a Expr>,
}

pub struct ClassInfo<'a> {
    pub class: &'a Class,
    pub id: String,
    pub module: usize,
    pub outer: Option<usize>,
    pub fields: BTreeMap<&'a str, FieldInfo<'a>>,
    pub methods: BTreeMap<&'a str, FnInfo<'a>>,
    /// Its own classes among its bases, in order.
    pub bases: Vec<usize>,
}

pub struct ModuleInfo<'a> {
    pub file: &'a File,
    pub id: String,
    pub functions: BTreeMap<&'a str, FnInfo<'a>>,
    pub variables: BTreeMap<&'a str, FieldInfo<'a>>,
    pub classes: BTreeMap<&'a str, usize>,
}

/// Where a function or variable is declared.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    Module(usize),
    Class(usize),
}

/// What a name means.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Symbol {
    Class(usize),
    Module(usize),
    Function(Scope, String),
    Variable(Scope, String),
    /// A name of a package or the standard library, dotted: `sqlmodel.Session`.
    Foreign(String),
    Missing,
}

pub struct Index<'a> {
    pub modules: Vec<ModuleInfo<'a>>,
    pub classes: Vec<ClassInfo<'a>>,
    by_module: BTreeMap<&'a str, usize>,
}

const DEPTH: usize = 8;

pub fn type_id(qualified: &str) -> String {
    format!("py:T:{qualified}")
}

pub fn function_id(owner: &str, name: &str) -> String {
    format!("py:M:{owner}.{name}")
}

pub fn field_id(owner: &str, name: &str) -> String {
    format!("py:P:{owner}.{name}")
}

impl<'a> Index<'a> {
    pub fn new(files: &'a [File]) -> Index<'a> {
        let mut index = Index {
            modules: Vec::new(),
            classes: Vec::new(),
            by_module: BTreeMap::new(),
        };
        for file in files {
            let at = index.modules.len();
            let mut module = ModuleInfo {
                file,
                id: type_id(&file.module),
                functions: file
                    .functions
                    .iter()
                    .map(|f| {
                        (
                            f.name.as_str(),
                            FnInfo {
                                id: function_id(&file.module, &f.name),
                                function: f,
                            },
                        )
                    })
                    .collect(),
                variables: file
                    .variables
                    .iter()
                    .map(|v| {
                        let info = FieldInfo {
                            id: field_id(&file.module, &v.name),
                            annotation: v.annotation.as_ref(),
                            value: v.value.as_ref(),
                        };
                        (v.name.as_str(), info)
                    })
                    .collect(),
                classes: BTreeMap::new(),
            };
            for class in &file.classes {
                let id = index.add_class(class, at, None, &file.module);
                module.classes.insert(class.name.as_str(), id);
            }
            index.modules.push(module);
            index.by_module.insert(file.module.as_str(), at);
        }
        for at in 0..index.classes.len() {
            let info = &index.classes[at];
            let bases: Vec<usize> = info
                .class
                .bases
                .iter()
                .filter_map(|base| match index.resolve(info.module, base) {
                    Symbol::Class(own) if own != at => Some(own),
                    _ => None,
                })
                .collect();
            index.classes[at].bases = bases;
        }
        index
    }

    fn add_class(&mut self, class: &'a Class, module: usize, outer: Option<usize>, owner: &str) -> usize {
        let qualified = format!("{owner}.{}", class.name);
        let at = self.classes.len();
        let mut fields: BTreeMap<&'a str, FieldInfo<'a>> = BTreeMap::new();
        for variable in &class.variables {
            fields.insert(
                variable.name.as_str(),
                FieldInfo {
                    id: field_id(&qualified, &variable.name),
                    annotation: variable.annotation.as_ref(),
                    value: variable.value.as_ref(),
                },
            );
        }
        if let Some(init) = class.functions.iter().find(|f| f.name == "__init__") {
            for (name, annotation, value) in instance_attributes(init) {
                fields.entry(name).or_insert_with(|| FieldInfo {
                    id: field_id(&qualified, name),
                    annotation,
                    value,
                });
            }
        }
        let methods = class
            .functions
            .iter()
            .map(|f| {
                (
                    f.name.as_str(),
                    FnInfo {
                        id: function_id(&qualified, &f.name),
                        function: f,
                    },
                )
            })
            .collect();
        self.classes.push(ClassInfo {
            class,
            id: type_id(&qualified),
            module,
            outer,
            fields,
            methods,
            bases: Vec::new(),
        });
        for nested in &class.nested {
            self.add_class(nested, module, Some(at), &qualified);
        }
        at
    }

    pub fn module(&self, name: &str) -> Option<usize> {
        self.by_module.get(name).copied()
    }

    /// What a name means at the top of the module `at`: its own definitions, then its imports.
    pub fn symbol(&self, at: usize, name: &str) -> Symbol {
        self.symbol_at(at, name, 0)
    }

    fn symbol_at(&self, at: usize, name: &str, depth: usize) -> Symbol {
        let module = &self.modules[at];
        if let Some(class) = module.classes.get(name) {
            return Symbol::Class(*class);
        }
        if module.functions.contains_key(name) {
            return Symbol::Function(Scope::Module(at), name.to_owned());
        }
        if module.variables.contains_key(name) {
            return Symbol::Variable(Scope::Module(at), name.to_owned());
        }
        match module.file.imports.get(name) {
            Some(super::ir::Imported::Module(qualified)) => match self.module(qualified) {
                Some(own) => Symbol::Module(own),
                None => Symbol::Foreign(qualified.clone()),
            },
            Some(super::ir::Imported::Symbol(from, symbol)) => self.member_at(from, symbol, depth),
            None => Symbol::Missing,
        }
    }

    /// `name` of the module `from`, as an import names it: a submodule, a definition, or a name it imports in turn.
    fn member_at(&self, from: &str, name: &str, depth: usize) -> Symbol {
        if let Some(own) = self.module(&format!("{from}.{name}")) {
            return Symbol::Module(own);
        }
        match self.module(from) {
            Some(own) if depth < DEPTH => match self.symbol_at(own, name, depth + 1) {
                Symbol::Missing => Symbol::Foreign(format!("{from}.{name}")),
                found => found,
            },
            _ => Symbol::Foreign(format!("{from}.{name}")),
        }
    }

    /// What a dotted expression (`crud.get_order`, `app.core.config.settings`) means in the module `at`.
    pub fn resolve(&self, at: usize, expr: &Expr) -> Symbol {
        match expr {
            Expr::Name(name) => self.symbol(at, name),
            Expr::Attr(object, name) => self.attribute(&self.resolve(at, object), name),
            _ => Symbol::Missing,
        }
    }

    /// `name` of what a symbol means, when that is a module, class or foreign name.
    pub fn attribute(&self, of: &Symbol, name: &str) -> Symbol {
        match of {
            Symbol::Module(module) => {
                let qualified = format!("{}.{name}", self.modules[*module].file.module);
                match self.symbol(*module, name) {
                    Symbol::Missing => self.module(&qualified).map_or(Symbol::Missing, Symbol::Module),
                    found => found,
                }
            }
            Symbol::Class(class) => {
                if let Some(nested) = self.nested(*class, name) {
                    return Symbol::Class(nested);
                }
                match (self.method(*class, name), self.field(*class, name)) {
                    (Some((owner, _)), _) => Symbol::Function(Scope::Class(owner), name.to_owned()),
                    (None, Some((owner, _))) => Symbol::Variable(Scope::Class(owner), name.to_owned()),
                    _ => Symbol::Missing,
                }
            }
            Symbol::Foreign(qualified) => Symbol::Foreign(format!("{qualified}.{name}")),
            _ => Symbol::Missing,
        }
    }

    fn nested(&self, class: usize, name: &str) -> Option<usize> {
        self.classes
            .iter()
            .position(|info| info.outer == Some(class) && info.class.name == name)
    }

    /// The class itself, then its own bases, depth first.
    pub fn lineage(&self, class: usize) -> Vec<usize> {
        let mut found = vec![class];
        let mut at = 0;
        while at < found.len() && found.len() < 32 {
            for base in &self.classes[found[at]].bases {
                if !found.contains(base) {
                    found.push(*base);
                }
            }
            at += 1;
        }
        found
    }

    /// A method of a class or one it inherits, with the class that declares it.
    pub fn method(&self, class: usize, name: &str) -> Option<(usize, &FnInfo<'a>)> {
        self.lineage(class)
            .into_iter()
            .find_map(|at| self.classes[at].methods.get(name).map(|m| (at, m)))
    }

    /// An attribute of a class or one it inherits, with the class that declares it.
    pub fn field(&self, class: usize, name: &str) -> Option<(usize, &FieldInfo<'a>)> {
        self.lineage(class)
            .into_iter()
            .find_map(|at| self.classes[at].fields.get(name).map(|f| (at, f)))
    }

    pub fn function(&self, scope: Scope, name: &str) -> Option<&FnInfo<'a>> {
        match scope {
            Scope::Module(at) => self.modules[at].functions.get(name),
            Scope::Class(at) => self.method(at, name).map(|(_, f)| f),
        }
    }

    pub fn variable(&self, scope: Scope, name: &str) -> Option<&FieldInfo<'a>> {
        match scope {
            Scope::Module(at) => self.modules[at].variables.get(name),
            Scope::Class(at) => self.field(at, name).map(|(_, f)| f),
        }
    }

    /// The module a scope's code is written in.
    pub fn module_of(&self, scope: Scope) -> usize {
        match scope {
            Scope::Module(at) => at,
            Scope::Class(at) => self.classes[at].module,
        }
    }
}

/// The attributes `__init__` assigns to `self`, each with its annotation (or, for `self.x = x`, the parameter's) and
/// value.
fn instance_attributes(init: &Function) -> Vec<(&str, Option<&Expr>, Option<&Expr>)> {
    let mut found = Vec::new();
    for statement in &init.body {
        collect(statement, init, &mut found);
    }
    found
}

fn collect<'f>(expr: &'f Expr, init: &'f Function, found: &mut Vec<(&'f str, Option<&'f Expr>, Option<&'f Expr>)>) {
    if let Expr::Assign(targets, annotation, value) = expr {
        for target in targets {
            let Expr::Attr(object, name) = target else { continue };
            if !matches!(&**object, Expr::Name(s) if s == "self") {
                continue;
            }
            let from_parameter = match &**value {
                Expr::Name(parameter) => init
                    .parameters
                    .iter()
                    .find(|p| &p.name == parameter)
                    .and_then(|p| p.annotation.as_ref()),
                _ => None,
            };
            found.push((name.as_str(), annotation.as_deref().or(from_parameter), Some(&**value)));
        }
    }
    for child in expr.children() {
        collect(child, init, found);
    }
}
