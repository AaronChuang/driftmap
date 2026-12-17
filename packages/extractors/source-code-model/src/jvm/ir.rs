//! What the JVM languages' sources say, in one shape: each language reads its syntax into it, and one index, one
//! resolver and one emitter work on it, so Java and Kotlin in one project resolve into each other.

use std::collections::BTreeMap;

use crate::syntax::Span;

pub struct File {
    pub path: String,
    pub package: String,
    /// Single-type imports, by the name the file uses.
    pub imports: BTreeMap<String, String>,
    /// On-demand imports (`import shop.model.*`): their packages.
    pub wildcards: Vec<String>,
    /// The build file of the project the file belongs to, or `.`.
    pub project: String,
    pub types: Vec<Type>,
}

pub struct Annotation {
    /// Its simple name: `GetMapping`.
    pub name: String,
    /// Its arguments, each with its name when it has one.
    pub arguments: Vec<(Option<String>, Expr)>,
}

pub struct Supertype {
    /// As written, with its type arguments: `JpaRepository<Order, Long>`.
    pub written: String,
    /// Whether it is the class extended rather than an interface implemented.
    pub base: bool,
    /// The arguments its constructor is called with, where the declaration calls it (Kotlin's `: Table("orders")`).
    pub arguments: Vec<Expr>,
}

pub struct Type {
    pub name: String,
    /// `class`, `interface`, `enum`, `record`, `annotation`, `object`, or `module` for a Kotlin file's top level.
    pub kind: &'static str,
    pub type_parameters: String,
    pub supertypes: Vec<Supertype>,
    pub annotations: Vec<Annotation>,
    pub accessibility: &'static str,
    pub is_abstract: bool,
    pub is_final: bool,
    pub fields: Vec<Field>,
    pub methods: Vec<Method>,
    pub nested: Vec<Type>,
    pub span: Span,
}

pub struct Field {
    pub name: String,
    pub type_text: String,
    /// `field`, or `property` for a record component or a Kotlin property.
    pub kind: &'static str,
    pub accessibility: &'static str,
    pub is_static: bool,
    /// A compile-time constant: `static final` in Java, `const val` in Kotlin.
    pub constant: bool,
    pub initializer: Option<Expr>,
    pub span: Span,
    /// The digest of its declaration's text, when it has code (an initializer).
    pub hash: Option<String>,
    pub signature: String,
    pub annotations: Vec<Annotation>,
}

pub struct Parameter {
    pub type_text: String,
    pub name: String,
    pub variadic: bool,
}

pub struct Method {
    /// Its name; `<init>` for a constructor.
    pub name: String,
    pub parameters: Vec<Parameter>,
    pub returns: Option<String>,
    pub accessibility: &'static str,
    pub is_static: bool,
    pub annotations: Vec<Annotation>,
    /// Its statements; none for an abstract or interface method.
    pub body: Option<Vec<Expr>>,
    pub span: Span,
    pub hash: Option<String>,
    pub signature: String,
    /// The ways through its body (`branches`); none without one.
    pub branches: Option<u32>,
}

/// Where a piece of code is, and the digest of its text.
#[derive(Clone, Debug)]
pub struct Code {
    pub span: Span,
    pub hash: String,
    pub branches: u32,
}

/// An expression or statement, as far as the model reads it.
#[derive(Clone, Debug)]
pub enum Expr {
    This,
    Super,
    Name(String),
    /// `object.name`; also `Type.CONSTANT`.
    Field(Box<Expr>, String),
    /// A call, with its receiver when it has one; a Kotlin constructor call is a call named for its type.
    Call {
        receiver: Option<Box<Expr>>,
        name: String,
        arguments: Vec<Expr>,
    },
    /// `new Type(…)`.
    New(String, Vec<Expr>),
    /// A method reference: `this::load`, `Store::save`, `::load`.
    Reference(Option<Box<Expr>>, String),
    /// A string literal's known content.
    Text(String),
    /// Parts joined into a string: `+` on strings, a Kotlin template.
    Concat(Vec<Expr>),
    Cast(Box<Expr>, String),
    /// A number, character, boolean or `null`, as written.
    Constant(String),
    Assign(Box<Expr>, Box<Expr>),
    /// `x++`: a write of `x`.
    Update(Box<Expr>),
    /// A local variable, with its declared type when it has one.
    Local {
        name: String,
        type_text: Option<String>,
        initializer: Option<Box<Expr>>,
    },
    /// A lambda's parameters and body, and where its code is when the language records it (Kotlin's: a Ktor handler
    /// is one).
    Lambda(Vec<String>, Vec<Expr>, Option<Code>),
    /// A local or anonymous class: its own type, not part of the code around it.
    Declaration,
    /// Anything else: its text, for an unknown part of an address, and what it holds.
    Other(String, Vec<Expr>),
}

impl Expr {
    /// The expressions directly inside this one, in source order.
    pub fn children(&self) -> Vec<&Expr> {
        match self {
            Expr::Field(object, _) | Expr::Cast(object, _) | Expr::Update(object) => vec![object],
            Expr::Call { receiver, arguments, .. } => receiver.iter().map(|r| &**r).chain(arguments).collect(),
            Expr::New(_, arguments) => arguments.iter().collect(),
            Expr::Reference(receiver, _) => receiver.iter().map(|r| &**r).collect(),
            Expr::Concat(parts) | Expr::Lambda(_, parts, _) | Expr::Other(_, parts) => parts.iter().collect(),
            Expr::Assign(left, right) => vec![left, right],
            Expr::Local { initializer, .. } => initializer.iter().map(|i| &**i).collect(),
            _ => Vec::new(),
        }
    }
}
