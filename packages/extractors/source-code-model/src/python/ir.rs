//! A Python source file as the model reads it: its imports, classes, functions and module variables, and the code in
//! them as expressions in source order.

use std::collections::BTreeMap;

use crate::syntax::Span;

pub struct File {
    pub path: String,
    /// The module's dotted name: `app.api.routes.items`; a package's `__init__.py` is the package itself.
    pub module: String,
    /// The package it is in: its parent, or itself for an `__init__.py`.
    pub package: String,
    pub project: String,
    pub imports: BTreeMap<String, Imported>,
    pub classes: Vec<Class>,
    pub functions: Vec<Function>,
    pub variables: Vec<Variable>,
    /// The module's other top-level code (`router.include_router(…)`, code under `if`).
    pub statements: Vec<Expr>,
}

/// What an imported name means.
#[derive(Clone, Debug)]
pub enum Imported {
    /// `import a.b as c`, or `import a` for `a`.
    Module(String),
    /// `from a import b`: `b` of the module `a`, or the submodule `a.b`.
    Symbol(String, String),
}

pub struct Class {
    pub name: String,
    /// The bases as written, without keyword arguments.
    pub bases: Vec<Expr>,
    /// Keyword arguments of the class statement: `table=True`.
    pub keywords: Vec<(String, Expr)>,
    pub variables: Vec<Variable>,
    pub functions: Vec<Function>,
    pub nested: Vec<Class>,
    pub span: Span,
}

pub struct Variable {
    pub name: String,
    pub annotation: Option<Expr>,
    pub annotation_text: Option<String>,
    pub value: Option<Expr>,
    pub span: Span,
    /// The digest of its declaration's text, when it has a value.
    pub hash: Option<String>,
}

pub struct Function {
    pub name: String,
    pub parameters: Vec<Parameter>,
    pub returns: Option<Expr>,
    pub returns_text: Option<String>,
    pub decorators: Vec<Expr>,
    pub body: Vec<Expr>,
    pub span: Span,
    pub hash: String,
    /// `name(a: int, b = 1)`, without `self` or `cls`.
    pub signature: String,
    /// The ways through its body (`branches`).
    pub branches: u32,
}

pub struct Parameter {
    pub name: String,
    pub annotation: Option<Expr>,
    pub default: Option<Expr>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Argument {
    /// The keyword, for `name=value`.
    pub name: Option<String>,
    pub value: Expr,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Expr {
    Name(String),
    /// `object.name`
    Attr(Box<Expr>, String),
    Call(Box<Expr>, Vec<Argument>),
    /// A string's text; an f-string is a `Concat` of text and the expressions it interpolates.
    Text(String),
    Concat(Vec<Expr>),
    /// A number, `True`, `False` or `None`, as written.
    Constant(String),
    /// `targets = value`, with the annotation of `name: T = value`.
    Assign(Vec<Expr>, Option<Box<Expr>>, Box<Expr>),
    /// `target += value`
    Update(Box<Expr>, Box<Expr>),
    /// A name a `with … as name` or `for name in …` binds, to the value it is bound to when that is known.
    Bind(String, Option<Box<Expr>>),
    Lambda(Vec<String>, Box<Expr>),
    /// `value[index, …]`
    Subscript(Box<Expr>, Vec<Expr>),
    /// Anything else, by what it holds.
    Other(Vec<Expr>),
}

impl Expr {
    /// The expressions directly in this one, in source order.
    pub fn children(&self) -> Vec<&Expr> {
        match self {
            Expr::Attr(object, _) => vec![object],
            Expr::Call(function, arguments) => std::iter::once(&**function).chain(arguments.iter().map(|a| &a.value)).collect(),
            Expr::Concat(parts) | Expr::Other(parts) => parts.iter().collect(),
            Expr::Assign(targets, _, value) => std::iter::once(&**value).chain(targets.iter()).collect(),
            Expr::Update(target, value) => vec![value, target],
            Expr::Bind(_, value) => value.iter().map(|v| &**v).collect(),
            Expr::Lambda(_, body) => vec![body],
            Expr::Subscript(value, index) => std::iter::once(&**value).chain(index.iter()).collect(),
            Expr::Name(_) | Expr::Text(_) | Expr::Constant(_) => Vec::new(),
        }
    }

    /// The dotted name it is, when it is one: `settings`, `app.core.config`.
    pub fn dotted(&self) -> Option<String> {
        match self {
            Expr::Name(name) => Some(name.clone()),
            Expr::Attr(object, name) => object.dotted().map(|o| format!("{o}.{name}")),
            _ => None,
        }
    }
}

/// An expression as written, near enough to name it.
pub fn written(expr: &Expr) -> String {
    match expr {
        Expr::Name(name) | Expr::Constant(name) => name.clone(),
        Expr::Attr(object, name) => format!("{}.{name}", written(object)),
        Expr::Call(function, _) => format!("{}()", written(function)),
        Expr::Text(text) => text.clone(),
        Expr::Subscript(value, _) => format!("{}[]", written(value)),
        _ => String::new(),
    }
}
