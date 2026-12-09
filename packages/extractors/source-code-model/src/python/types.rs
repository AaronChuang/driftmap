//! What a Python expression's type is, as far as the sources say: annotations, the classes calls construct, the
//! values module variables and attributes are assigned, and what own functions declare they return.

use std::collections::BTreeMap;

use super::effects;
use super::index::{Index, Scope, Symbol};
use super::ir::{Argument, Expr};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Typed {
    /// An instance of an own class.
    Instance(usize),
    /// An own class itself.
    Class(usize),
    Module(usize),
    Function(Scope, String),
    /// A package's module, class, function or an instance of its class, by its dotted name: `sqlmodel.Session`.
    Foreign(String),
    /// A statement or request being built, as `effects` reads it: `sql:select:orders`.
    Spec(String),
    Unknown,
}

/// What a call means.
pub enum Callee {
    /// An own function or method.
    Own(Scope, String),
    /// An own class, constructed.
    Construct(usize),
    /// A package's function or class, by its dotted name.
    Foreign(String),
    /// A method of a package's object or a statement being built.
    Method(Typed, String),
    Unknown,
}

/// Where code is read: its module, the class it is in, and its local names.
pub struct Place<'l> {
    pub module: usize,
    pub class: Option<usize>,
    pub locals: &'l BTreeMap<String, Typed>,
}

const DEPTH: usize = 12;

/// Wrappers an annotation's first argument is the type of: `Optional[X]`, `Annotated[X, …]`.
const WRAPPERS: &[&str] = &[
    "Optional",
    "Annotated",
    "Union",
    "Required",
    "NotRequired",
    "ClassVar",
    "Final",
    "Mapped",
];

/// Class methods of pydantic and SQLModel models that return an instance of the model.
const FACTORIES: &[&str] = &["model_validate", "model_validate_json", "model_construct", "from_orm", "parse_obj"];

pub struct Types<'i, 'a> {
    pub index: &'i Index<'a>,
}

impl<'i, 'a> Types<'i, 'a> {
    /// The type an annotation names, in the module `at`.
    pub fn annotation(&self, at: usize, expr: &Expr) -> Typed {
        self.annotation_at(at, expr, 0)
    }

    fn annotation_at(&self, at: usize, expr: &Expr, depth: usize) -> Typed {
        if depth > DEPTH {
            return Typed::Unknown;
        }
        match expr {
            Expr::Name(_) | Expr::Attr(..) => match self.index.resolve(at, expr) {
                Symbol::Class(class) => Typed::Instance(class),
                Symbol::Foreign(name) => Typed::Foreign(name),
                // A type alias: `SessionDep = Annotated[Session, Depends(get_db)]`.
                Symbol::Variable(scope, name) => {
                    let module = self.index.module_of(scope);
                    match self.index.variable(scope, &name).and_then(|v| v.value) {
                        Some(value) => self.annotation_at(module, value, depth + 1),
                        None => Typed::Unknown,
                    }
                }
                _ => Typed::Unknown,
            },
            Expr::Subscript(base, arguments) => {
                let wrapper = base.dotted().is_some_and(|d| WRAPPERS.contains(&last(&d)));
                if wrapper {
                    arguments
                        .iter()
                        .find(|a| !is_none(a))
                        .map_or(Typed::Unknown, |a| self.annotation_at(at, a, depth + 1))
                } else {
                    self.annotation_at(at, base, depth + 1)
                }
            }
            // `X | None`
            Expr::Other(parts) => parts
                .iter()
                .find(|p| !is_none(p))
                .map_or(Typed::Unknown, |p| self.annotation_at(at, p, depth + 1)),
            _ => Typed::Unknown,
        }
    }

    /// The functions an annotation's `Annotated[…, Depends(f)]` makes FastAPI call first, with the module each is
    /// written in.
    pub fn dependencies(&self, at: usize, expr: &Expr) -> Vec<(usize, Expr)> {
        let mut found = Vec::new();
        self.dependencies_at(at, expr, 0, &mut found);
        found
    }

    fn dependencies_at(&self, at: usize, expr: &Expr, depth: usize, found: &mut Vec<(usize, Expr)>) {
        if depth > DEPTH {
            return;
        }
        match expr {
            Expr::Subscript(base, arguments) if base.dotted().is_some_and(|d| last(&d) == "Annotated") => {
                for argument in arguments.iter().skip(1) {
                    found.extend(depended(argument).into_iter().map(|f| (at, f)));
                }
            }
            Expr::Name(_) | Expr::Attr(..) => {
                if let Symbol::Variable(scope, name) = self.index.resolve(at, expr)
                    && let Some(value) = self.index.variable(scope, &name).and_then(|v| v.value)
                {
                    self.dependencies_at(self.index.module_of(scope), value, depth + 1, found);
                }
            }
            _ => {}
        }
    }

    /// The type an expression has.
    pub fn typed(&self, place: &Place<'_>, expr: &Expr) -> Typed {
        self.typed_at(place, expr, 0)
    }

    fn typed_at(&self, place: &Place<'_>, expr: &Expr, depth: usize) -> Typed {
        if depth > DEPTH {
            return Typed::Unknown;
        }
        match expr {
            Expr::Name(name) => match place.locals.get(name) {
                Some(local) => local.clone(),
                None => self.symbol(self.index.symbol(place.module, name), depth),
            },
            Expr::Attr(object, name) => self.attribute(&self.typed_at(place, object, depth + 1), name, depth),
            Expr::Call(function, arguments) => self.returned(place, function, arguments, depth),
            Expr::Text(_) | Expr::Concat(_) => Typed::Foreign("str".to_owned()),
            _ => Typed::Unknown,
        }
    }

    /// The type of what a name means at a module's top.
    fn symbol(&self, symbol: Symbol, depth: usize) -> Typed {
        match symbol {
            Symbol::Class(class) => Typed::Class(class),
            Symbol::Module(module) => Typed::Module(module),
            Symbol::Function(scope, name) => Typed::Function(scope, name),
            Symbol::Variable(scope, name) => self.variable(scope, &name, depth),
            Symbol::Foreign(name) => Typed::Foreign(name),
            Symbol::Missing => Typed::Unknown,
        }
    }

    /// A variable's or attribute's type: its annotation, else what it is assigned where it is declared.
    pub fn variable(&self, scope: Scope, name: &str, depth: usize) -> Typed {
        let Some(info) = self.index.variable(scope, name) else {
            return Typed::Unknown;
        };
        let module = self.index.module_of(scope);
        if let Some(annotation) = info.annotation {
            let typed = self.annotation_at(module, annotation, depth + 1);
            if typed != Typed::Unknown {
                return typed;
            }
        }
        let class = match scope {
            Scope::Class(class) => Some(class),
            Scope::Module(_) => None,
        };
        let empty = BTreeMap::new();
        let place = Place {
            module,
            class,
            locals: &empty,
        };
        info.value.map_or(Typed::Unknown, |value| self.typed_at(&place, value, depth + 1))
    }

    fn attribute(&self, of: &Typed, name: &str, depth: usize) -> Typed {
        match of {
            Typed::Instance(class) | Typed::Class(class) => {
                if let Some((owner, _)) = self.index.field(*class, name) {
                    return self.variable(Scope::Class(owner), name, depth + 1);
                }
                match self.index.attribute(&Symbol::Class(*class), name) {
                    // A property reads as what it returns.
                    Symbol::Function(scope, method) if self.is_property(scope, &method) => self.returns(scope, &method),
                    other => self.symbol(other, depth + 1),
                }
            }
            Typed::Module(module) => self.symbol(self.index.attribute(&Symbol::Module(*module), name), depth + 1),
            Typed::Foreign(dotted) if !last(dotted).starts_with(char::is_uppercase) => Typed::Foreign(format!("{dotted}.{name}")),
            _ => Typed::Unknown,
        }
    }

    pub fn is_property(&self, scope: Scope, name: &str) -> bool {
        self.index.function(scope, name).is_some_and(|f| {
            f.function.decorators.iter().any(|d| {
                d.dotted()
                    .is_some_and(|n| matches!(last(&n), "property" | "cached_property" | "computed_field"))
            })
        })
    }

    /// What an own function declares it returns.
    pub fn returns(&self, scope: Scope, name: &str) -> Typed {
        let Some(info) = self.index.function(scope, name) else {
            return Typed::Unknown;
        };
        info.function
            .returns
            .as_ref()
            .map_or(Typed::Unknown, |r| self.annotation(self.index.module_of(scope), r))
    }

    fn returned(&self, place: &Place<'_>, function: &Expr, arguments: &[Argument], depth: usize) -> Typed {
        match self.callee_at(place, function, depth) {
            Callee::Own(scope, name) => self.returns(scope, &name),
            Callee::Construct(class) => Typed::Instance(class),
            Callee::Foreign(dotted) if last(&dotted).starts_with(char::is_uppercase) => Typed::Foreign(dotted),
            Callee::Foreign(dotted) => effects::returned(self, place, &dotted, arguments),
            Callee::Method(Typed::Spec(spec), method) => effects::chained(self, place, &spec, &method, arguments),
            Callee::Method(Typed::Class(class), method) if FACTORIES.contains(&method.as_str()) => Typed::Instance(class),
            Callee::Method(receiver, _) => effects::method_returns(&receiver),
            Callee::Unknown => Typed::Unknown,
        }
    }

    /// What the function of a call means.
    pub fn callee(&self, place: &Place<'_>, function: &Expr) -> Callee {
        self.callee_at(place, function, 0)
    }

    fn callee_at(&self, place: &Place<'_>, function: &Expr, depth: usize) -> Callee {
        match function {
            Expr::Name(_) => of_typed(self.typed_at(place, function, depth + 1)),
            Expr::Attr(object, name) => {
                // `super().save()`
                if let (Expr::Call(inner, _), Some(class)) = (&**object, place.class)
                    && matches!(&**inner, Expr::Name(n) if n == "super")
                {
                    return self
                        .index
                        .lineage(class)
                        .into_iter()
                        .skip(1)
                        .find_map(|base| self.index.method(base, name))
                        .map_or(Callee::Unknown, |(owner, _)| Callee::Own(Scope::Class(owner), name.clone()));
                }
                let receiver = self.typed_at(place, object, depth + 1);
                match &receiver {
                    Typed::Instance(class) | Typed::Class(class) => match self.index.method(*class, name) {
                        Some((owner, _)) => Callee::Own(Scope::Class(owner), name.clone()),
                        None => match self.index.attribute(&Symbol::Class(*class), name) {
                            Symbol::Class(nested) => Callee::Construct(nested),
                            _ => Callee::Method(receiver, name.clone()),
                        },
                    },
                    Typed::Module(_) => of_typed(self.attribute(&receiver, name, depth + 1)),
                    Typed::Foreign(dotted) if !last(dotted).starts_with(char::is_uppercase) => Callee::Foreign(format!("{dotted}.{name}")),
                    Typed::Unknown => Callee::Unknown,
                    _ => Callee::Method(receiver, name.clone()),
                }
            }
            _ => Callee::Unknown,
        }
    }
}

/// A call of something whose type is known: a function, a class or a package's name.
fn of_typed(typed: Typed) -> Callee {
    match typed {
        Typed::Function(scope, name) => Callee::Own(scope, name),
        Typed::Class(class) => Callee::Construct(class),
        Typed::Foreign(dotted) => Callee::Foreign(dotted),
        _ => Callee::Unknown,
    }
}

/// The last part of a dotted name.
pub fn last(dotted: &str) -> &str {
    dotted.rsplit('.').next().unwrap_or(dotted)
}

fn is_none(expr: &Expr) -> bool {
    matches!(expr, Expr::Constant(c) if c == "None")
}

/// The functions `Depends(f)` and `Security(f)` in an expression name.
pub fn depended(expr: &Expr) -> Vec<Expr> {
    let mut found = Vec::new();
    collect_depended(expr, &mut found);
    found
}

fn collect_depended(expr: &Expr, found: &mut Vec<Expr>) {
    if let Expr::Call(function, arguments) = expr
        && function.dotted().is_some_and(|d| matches!(last(&d), "Depends" | "Security"))
    {
        let target = arguments
            .iter()
            .find(|a| a.name.is_none() || a.name.as_deref() == Some("dependency"));
        if let Some(target) = target {
            found.push(target.value.clone());
        }
        return;
    }
    for child in expr.children() {
        collect_depended(child, found);
    }
}
