//! A Go source file as the model reads it: its package, imports, type declarations, functions and methods, package
//! variables and constants, and the code in them as expressions in source order.

use std::collections::BTreeMap;

use crate::syntax::Span;

pub struct File {
    pub path: String,
    /// Its package's import path: `github.com/acme/shop/users`.
    pub package: String,
    /// The name its `package` clause gives.
    pub name: String,
    /// Its package's directory from its module's root (`users`), or the package's name at the root.
    pub namespace: String,
    pub project: String,
    /// Each import by the name the file uses for it, to its path.
    pub imports: BTreeMap<String, String>,
    pub types: Vec<TypeDecl>,
    pub functions: Vec<Function>,
    pub variables: Vec<Variable>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Struct,
    Interface,
    /// A named type of another kind: `type Status string`.
    Other,
}

pub struct TypeDecl {
    pub name: String,
    pub kind: Kind,
    pub fields: Vec<Field>,
    /// An interface's methods.
    pub methods: Vec<MethodSpec>,
    pub span: Span,
}

pub struct Field {
    pub name: String,
    pub ty: TypeRef,
    pub text: String,
    /// An embedded field, named for its type.
    pub embedded: bool,
    pub span: Span,
}

pub struct MethodSpec {
    pub name: String,
    pub results: Vec<TypeRef>,
    pub results_text: Option<String>,
    pub signature: String,
    pub span: Span,
}

pub struct Function {
    pub name: String,
    /// A method's receiver: its name and the type it is declared on.
    pub receiver: Option<(String, String)>,
    pub parameters: Vec<Parameter>,
    pub results: Vec<TypeRef>,
    pub results_text: Option<String>,
    pub body: Vec<Expr>,
    pub span: Span,
    pub hash: String,
    /// `Name(a int, b string)`
    pub signature: String,
    /// The ways through its body (`branches`).
    pub branches: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Parameter {
    pub name: String,
    pub ty: TypeRef,
}

pub struct Variable {
    pub name: String,
    pub ty: Option<TypeRef>,
    pub text: Option<String>,
    pub value: Option<Expr>,
    pub constant: bool,
    pub span: Span,
    pub hash: Option<String>,
}

/// A type as written.
#[derive(Clone, Debug, PartialEq)]
pub enum TypeRef {
    /// `Order`, or `sql.DB` with the package name it is qualified by.
    Named(Option<String>, String),
    Pointer(Box<TypeRef>),
    /// A slice or array of its element.
    Slice(Box<TypeRef>),
    Map(Box<TypeRef>),
    Other,
}

impl TypeRef {
    /// Without pointers: a method or field of `*T` is one of `T`.
    pub fn base(&self) -> &TypeRef {
        match self {
            TypeRef::Pointer(inner) => inner.base(),
            other => other,
        }
    }

    /// The named types it mentions: itself, or its element's.
    pub fn named(&self) -> Vec<(Option<&str>, &str)> {
        match self {
            TypeRef::Named(package, name) => vec![(package.as_deref(), name.as_str())],
            TypeRef::Pointer(inner) | TypeRef::Slice(inner) | TypeRef::Map(inner) => inner.named(),
            TypeRef::Other => Vec::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Expr {
    Name(String),
    /// `operand.field`: a field, a method value or a package's member.
    Select(Box<Expr>, String),
    Call(Box<Expr>, Vec<Expr>),
    Text(String),
    /// `a + b`, as strings are joined.
    Concat(Vec<Expr>),
    Constant(String),
    /// `T{…}`, `&T{…}` and conversions `T(x)` written as types.
    Composite(TypeRef, Vec<Expr>),
    /// A type where an expression goes: `new(T)`, `make([]T, n)`.
    Type(TypeRef),
    /// `a, b := values` and `var a T = value`: names declared, with the type written.
    Define(Vec<String>, Option<TypeRef>, Vec<Expr>),
    /// `targets = values`
    Assign(Vec<Expr>, Vec<Expr>),
    /// `target += value`, `target++`
    Update(Box<Expr>),
    /// `for k, v := range value`
    Range(Vec<String>, Box<Expr>),
    /// A function literal: its parameters and body.
    Func(Vec<Parameter>, Vec<Expr>),
    /// `x.(T)`
    Assert(Box<Expr>, TypeRef),
    Other(Vec<Expr>),
}

impl Expr {
    pub fn children(&self) -> Vec<&Expr> {
        match self {
            Expr::Select(operand, _) => vec![operand],
            Expr::Call(function, arguments) => std::iter::once(&**function).chain(arguments.iter()).collect(),
            Expr::Concat(parts) | Expr::Other(parts) | Expr::Composite(_, parts) | Expr::Func(_, parts) => parts.iter().collect(),
            Expr::Define(_, _, values) => values.iter().collect(),
            Expr::Assign(targets, values) => values.iter().chain(targets.iter()).collect(),
            Expr::Update(target) => vec![target],
            Expr::Range(_, value) | Expr::Assert(value, _) => vec![value],
            Expr::Name(_) | Expr::Text(_) | Expr::Constant(_) | Expr::Type(_) => Vec::new(),
        }
    }
}

/// An expression as written, near enough to name it.
pub fn written(expr: &Expr) -> String {
    match expr {
        Expr::Name(name) | Expr::Constant(name) => name.clone(),
        Expr::Select(operand, name) => format!("{}.{name}", written(operand)),
        Expr::Call(function, _) => format!("{}()", written(function)),
        Expr::Text(text) => text.clone(),
        _ => String::new(),
    }
}
