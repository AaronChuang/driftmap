//! What a Go expression's type is: Go declares its types, so a receiver is typed from parameters, `var` and `:=`
//! declarations, composite literals, conversions, fields and own functions' results, and a few package functions
//! whose results the model follows (`gin.Default()`, `sql.Open`, GORM's chains).

use std::collections::BTreeMap;

use super::effects;
use super::index::{FnInfo, Index, Method};
use super::ir::{Expr, TypeRef};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ty {
    Own(usize),
    /// A package's type: its import path and name.
    Foreign(String, String),
    Slice(Box<Ty>),
    Map(Box<Ty>),
    /// A predeclared type, or one the model doesn't know.
    Basic(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Typed {
    Value(Ty),
    /// A package a file imports, by its import path.
    Package(String),
    /// A type named where a value goes: the function of a conversion.
    TypeName(Ty),
    /// An own package's function: its package and name.
    Function(String, String),
    /// A package's function or variable, by its import path and name.
    Member(String, String),
    /// A statement or request being built, as `effects` reads it.
    Spec(String),
    Unknown,
}

/// What a call means.
pub enum Callee<'i, 'a> {
    Function(&'i FnInfo<'a>),
    Method(Method<'i, 'a>),
    /// A package's function: its import path and name.
    Foreign(String, String),
    /// A method of a package's value or of a statement being built.
    ForeignMethod(Typed, String),
    /// `new`, `make`, `append`, `len`…
    Builtin(String),
    Unknown,
}

/// Where code is read: its file and its local names.
pub struct Place<'l> {
    pub file: usize,
    pub locals: &'l BTreeMap<String, Typed>,
}

const DEPTH: usize = 12;

const BUILTINS: &[&str] = &[
    "new", "make", "append", "len", "cap", "copy", "delete", "panic", "recover", "print", "println", "min", "max", "clear",
];

pub struct Types<'i, 'a> {
    pub index: &'i Index<'a>,
}

impl<'i, 'a> Types<'i, 'a> {
    /// The type a type as written means in the file `file`.
    pub fn ty(&self, file: usize, written: &TypeRef) -> Option<Ty> {
        match written {
            TypeRef::Pointer(inner) => self.ty(file, inner),
            TypeRef::Slice(element) => self.ty(file, element).map(|t| Ty::Slice(Box::new(t))),
            TypeRef::Map(value) => self.ty(file, value).map(|t| Ty::Map(Box::new(t))),
            TypeRef::Named(None, name) => Some(match self.index.named(file, written) {
                Some(own) => Ty::Own(own),
                None => Ty::Basic(name.clone()),
            }),
            TypeRef::Named(Some(qualifier), name) => {
                if let Some(own) = self.index.named(file, written) {
                    return Some(Ty::Own(own));
                }
                let path = self.index.files[file].imports.get(qualifier)?;
                Some(Ty::Foreign(path.clone(), name.clone()))
            }
            TypeRef::Other => None,
        }
    }

    fn value(&self, file: usize, written: &TypeRef) -> Typed {
        self.ty(file, written).map_or(Typed::Unknown, Typed::Value)
    }

    /// What a name means at a file's top: its package's functions, variables and types, then its imports.
    pub fn symbol(&self, file: usize, name: &str, depth: usize) -> Typed {
        let package_path = &self.index.files[file].package;
        if let Some(package) = self.index.packages.get(package_path) {
            if package.functions.contains_key(name) {
                return Typed::Function(package_path.clone(), name.to_owned());
            }
            if let Some(variable) = package.variables.get(name) {
                return self.variable(variable.file, variable.variable, depth);
            }
            if let Some(ty) = package.types.get(name) {
                return Typed::TypeName(Ty::Own(*ty));
            }
        }
        match self.index.files[file].imports.get(name) {
            Some(path) => Typed::Package(path.clone()),
            None => Typed::Unknown,
        }
    }

    fn variable(&self, file: usize, variable: &super::ir::Variable, depth: usize) -> Typed {
        if let Some(ty) = &variable.ty {
            return self.value(file, ty);
        }
        let empty = BTreeMap::new();
        let place = Place { file, locals: &empty };
        variable
            .value
            .as_ref()
            .map_or(Typed::Unknown, |v| self.typed_at(&place, v, depth + 1))
    }

    /// A member of a package: an own package's function, variable or type, or a package's name.
    fn member(&self, path: &str, name: &str, depth: usize) -> Typed {
        match self.index.packages.get(path) {
            Some(package) => {
                if package.functions.contains_key(name) {
                    Typed::Function(path.to_owned(), name.to_owned())
                } else if let Some(variable) = package.variables.get(name) {
                    self.variable(variable.file, variable.variable, depth)
                } else if let Some(ty) = package.types.get(name) {
                    Typed::TypeName(Ty::Own(*ty))
                } else {
                    Typed::Unknown
                }
            }
            None => Typed::Member(path.to_owned(), name.to_owned()),
        }
    }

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
                None => self.symbol(place.file, name, depth),
            },
            Expr::Select(operand, name) => match self.typed_at(place, operand, depth + 1) {
                Typed::Value(Ty::Own(ty)) => match self.index.field(ty, name) {
                    Some((_, field)) => self.value(self.index.types[ty].file, &field.ty),
                    None => Typed::Unknown,
                },
                Typed::Package(path) => self.member(&path, name, depth),
                _ => Typed::Unknown,
            },
            Expr::Call(function, arguments) => self.returned(place, function, arguments, depth),
            Expr::Composite(ty, _) | Expr::Assert(_, ty) => self.value(place.file, ty),
            Expr::Type(ty) => self.ty(place.file, ty).map_or(Typed::Unknown, Typed::TypeName),
            Expr::Text(_) | Expr::Concat(_) => Typed::Value(Ty::Basic("string".to_owned())),
            _ => Typed::Unknown,
        }
    }

    fn returned(&self, place: &Place<'_>, function: &Expr, arguments: &[Expr], depth: usize) -> Typed {
        match self.callee_at(place, function, depth) {
            Callee::Function(info) => info.function.results.first().map_or(Typed::Unknown, |r| self.value(info.file, r)),
            Callee::Method(method) => {
                let file = match &method {
                    Method::Body(info) => info.file,
                    Method::Spec(..) => self.receiver_file(place, function).unwrap_or(place.file),
                };
                method.results().first().map_or(Typed::Unknown, |r| self.value(file, r))
            }
            Callee::Foreign(path, name) => effects::returned(self, place, &path, &name, arguments),
            Callee::ForeignMethod(receiver, name) => effects::method_returns(self, place, &receiver, &name, arguments),
            Callee::Builtin(name) => match (name.as_str(), arguments.first()) {
                ("new" | "make", Some(Expr::Type(ty))) => self.value(place.file, ty),
                ("append", Some(first)) => self.typed_at(place, first, depth + 1),
                _ => Typed::Unknown,
            },
            Callee::Unknown => match self.typed_at(place, function, depth + 1) {
                // A conversion: `Status(text)`.
                Typed::TypeName(ty) => Typed::Value(ty),
                _ => Typed::Unknown,
            },
        }
    }

    /// The file an interface method's receiver type is declared in, to read its result types there.
    fn receiver_file(&self, place: &Place<'_>, function: &Expr) -> Option<usize> {
        let Expr::Select(operand, _) = function else { return None };
        match self.typed(place, operand) {
            Typed::Value(Ty::Own(ty)) => Some(self.index.types[ty].file),
            _ => None,
        }
    }

    pub fn callee(&self, place: &Place<'_>, function: &Expr) -> Callee<'i, 'a> {
        self.callee_at(place, function, 0)
    }

    fn callee_at(&self, place: &Place<'_>, function: &Expr, depth: usize) -> Callee<'i, 'a> {
        let typed = match function {
            Expr::Name(name) if !place.locals.contains_key(name) && BUILTINS.contains(&name.as_str()) => {
                return Callee::Builtin(name.clone());
            }
            Expr::Select(operand, name) => {
                let receiver = self.typed_at(place, operand, depth + 1);
                match &receiver {
                    Typed::Value(Ty::Own(ty)) => {
                        return self.index.method(*ty, name).map_or(Callee::Unknown, Callee::Method);
                    }
                    Typed::Value(_) | Typed::Spec(_) => return Callee::ForeignMethod(receiver, name.clone()),
                    Typed::Package(path) if !self.index.packages.contains_key(path) => {
                        return Callee::Foreign(path.clone(), name.clone());
                    }
                    Typed::Package(path) => self.member(path, name, depth),
                    _ => return Callee::Unknown,
                }
            }
            Expr::Name(_) => self.typed_at(place, function, depth + 1),
            _ => return Callee::Unknown,
        };
        match typed {
            Typed::Function(package, name) => self
                .index
                .packages
                .get(&package)
                .and_then(|p| p.functions.get(name.as_str()))
                .map_or(Callee::Unknown, Callee::Function),
            Typed::Member(path, name) => Callee::Foreign(path, name),
            _ => Callee::Unknown,
        }
    }

    /// The element type of what a `range` walks.
    pub fn element(&self, typed: &Typed) -> Typed {
        match typed {
            Typed::Value(Ty::Slice(element) | Ty::Map(element)) => Typed::Value((**element).clone()),
            _ => Typed::Unknown,
        }
    }
}

/// The last element of an import path.
pub fn last(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}
