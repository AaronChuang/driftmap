//! Every own package, type, function and method of a repository's Go sources, read before any body is: methods are
//! declared apart from their types, embedded fields promote their type's methods and fields, and a type implements an
//! interface by having its methods.

use std::collections::{BTreeMap, BTreeSet};

use super::ir::{Field, File, Function, Kind, MethodSpec, TypeDecl, TypeRef, Variable};

pub struct FnInfo<'a> {
    pub id: String,
    pub function: &'a Function,
    pub file: usize,
}

pub struct VarInfo<'a> {
    pub id: String,
    pub variable: &'a Variable,
    pub file: usize,
}

pub struct TypeInfo<'a> {
    pub decl: &'a TypeDecl,
    pub id: String,
    pub package: String,
    pub file: usize,
    pub methods: BTreeMap<&'a str, FnInfo<'a>>,
    /// An interface's methods, by name, with their member IDs.
    pub specs: BTreeMap<&'a str, (String, &'a MethodSpec)>,
    pub fields: BTreeMap<&'a str, (String, &'a Field)>,
    /// Its own types among its embedded fields.
    pub embedded: Vec<usize>,
}

pub struct PackageInfo<'a> {
    pub id: String,
    /// The name its files' `package` clause gives.
    pub name: String,
    pub files: Vec<usize>,
    pub types: BTreeMap<&'a str, usize>,
    pub functions: BTreeMap<&'a str, FnInfo<'a>>,
    pub variables: BTreeMap<&'a str, VarInfo<'a>>,
}

pub struct Index<'a> {
    pub files: &'a [File],
    pub packages: BTreeMap<String, PackageInfo<'a>>,
    pub types: Vec<TypeInfo<'a>>,
}

pub fn type_id(package: &str, name: &str) -> String {
    format!("go:T:{package}.{name}")
}

pub fn package_id(package: &str) -> String {
    format!("go:T:{package}")
}

impl<'a> Index<'a> {
    pub fn new(files: &'a [File]) -> Index<'a> {
        let mut index = Index {
            files,
            packages: BTreeMap::new(),
            types: Vec::new(),
        };
        for (at, file) in files.iter().enumerate() {
            let package = index.packages.entry(file.package.clone()).or_insert_with(|| PackageInfo {
                id: package_id(&file.package),
                name: file.name.clone(),
                files: Vec::new(),
                types: BTreeMap::new(),
                functions: BTreeMap::new(),
                variables: BTreeMap::new(),
            });
            package.files.push(at);
            for variable in &file.variables {
                package.variables.insert(
                    variable.name.as_str(),
                    VarInfo {
                        id: format!("go:P:{}.{}", file.package, variable.name),
                        variable,
                        file: at,
                    },
                );
            }
            for function in file.functions.iter().filter(|f| f.receiver.is_none()) {
                package.functions.insert(
                    function.name.as_str(),
                    FnInfo {
                        id: format!("go:M:{}.{}", file.package, function.name),
                        function,
                        file: at,
                    },
                );
            }
            for decl in &file.types {
                let id = type_id(&file.package, &decl.name);
                let specs = decl
                    .methods
                    .iter()
                    .map(|spec| {
                        (
                            spec.name.as_str(),
                            (format!("go:M:{}.{}.{}", file.package, decl.name, spec.name), spec),
                        )
                    })
                    .collect();
                let fields = decl
                    .fields
                    .iter()
                    .map(|field| {
                        (
                            field.name.as_str(),
                            (format!("go:P:{}.{}.{}", file.package, decl.name, field.name), field),
                        )
                    })
                    .collect();
                let type_at = index.types.len();
                index.types.push(TypeInfo {
                    decl,
                    id,
                    package: file.package.clone(),
                    file: at,
                    methods: BTreeMap::new(),
                    specs,
                    fields,
                    embedded: Vec::new(),
                });
                if let Some(package) = index.packages.get_mut(&file.package) {
                    package.types.insert(decl.name.as_str(), type_at);
                }
            }
        }
        // Methods are declared on their type's name anywhere in its package.
        for (at, file) in files.iter().enumerate() {
            for function in &file.functions {
                let Some((_, receiver)) = &function.receiver else { continue };
                let Some(&owner) = index.packages.get(&file.package).and_then(|p| p.types.get(receiver.as_str())) else {
                    continue;
                };
                let id = format!("go:M:{}.{}.{}", file.package, receiver, function.name);
                index.types[owner]
                    .methods
                    .insert(function.name.as_str(), FnInfo { id, function, file: at });
            }
        }
        for at in 0..index.types.len() {
            let info = &index.types[at];
            let embedded: Vec<usize> = info
                .decl
                .fields
                .iter()
                .filter(|f| f.embedded)
                .filter_map(|f| index.named(info.file, f.ty.base()))
                .filter(|own| *own != at)
                .collect();
            index.types[at].embedded = embedded;
        }
        index
    }

    /// The own type a type as written names in the file `file`.
    pub fn named(&self, file: usize, ty: &TypeRef) -> Option<usize> {
        let TypeRef::Named(qualifier, name) = ty.base() else { return None };
        let package = match qualifier {
            None => self.files[file].package.clone(),
            Some(qualifier) => self.files[file].imports.get(qualifier)?.clone(),
        };
        self.packages.get(&package)?.types.get(name.as_str()).copied()
    }

    /// A type and the own types it embeds, depth first.
    pub fn lineage(&self, ty: usize) -> Vec<usize> {
        let mut found = vec![ty];
        let mut at = 0;
        while at < found.len() && found.len() < 32 {
            for embedded in &self.types[found[at]].embedded {
                if !found.contains(embedded) {
                    found.push(*embedded);
                }
            }
            at += 1;
        }
        found
    }

    /// A method of a type or one its embedded types promote; for an interface, the method it declares.
    pub fn method(&self, ty: usize, name: &str) -> Option<Method<'_, 'a>> {
        for at in self.lineage(ty) {
            if let Some(info) = self.types[at].methods.get(name) {
                return Some(Method::Body(info));
            }
            if let Some((id, spec)) = self.types[at].specs.get(name) {
                return Some(Method::Spec(id, *spec));
            }
        }
        None
    }

    pub fn field(&self, ty: usize, name: &str) -> Option<&(String, &'a Field)> {
        self.lineage(ty).into_iter().find_map(|at| self.types[at].fields.get(name))
    }

    /// The own interfaces each own type implements: the interface's methods are among the type's.
    pub fn implementations(&self) -> Vec<(usize, usize)> {
        let mut found = Vec::new();
        for (interface, info) in self.types.iter().enumerate() {
            if info.decl.kind != Kind::Interface || info.specs.is_empty() {
                continue;
            }
            for ty in 0..self.types.len() {
                if self.types[ty].decl.kind == Kind::Interface {
                    continue;
                }
                let has: BTreeSet<&str> = self
                    .lineage(ty)
                    .into_iter()
                    .flat_map(|at| self.types[at].methods.keys().copied())
                    .collect();
                if info.specs.keys().all(|name| has.contains(name)) {
                    found.push((ty, interface));
                }
            }
        }
        found
    }
}

/// A method a call can mean: one with a body, or an interface's.
pub enum Method<'i, 'a> {
    Body(&'i FnInfo<'a>),
    Spec(&'i String, &'a MethodSpec),
}

impl Method<'_, '_> {
    pub fn id(&self) -> &str {
        match self {
            Method::Body(info) => &info.id,
            Method::Spec(id, _) => id,
        }
    }

    pub fn results(&self) -> &[TypeRef] {
        match self {
            Method::Body(info) => &info.function.results,
            Method::Spec(_, spec) => &spec.results,
        }
    }
}
