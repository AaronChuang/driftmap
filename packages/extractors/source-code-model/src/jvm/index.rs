//! Every own type of a repository's JVM sources, read before any body is: its fields' and methods' declared types and
//! its supertypes, so a name in any file, Java or Kotlin, resolves to the type, field or method it means.

use std::collections::BTreeMap;

use super::ir::{Expr, File, Method, Type};

pub struct FieldInfo<'a> {
    pub id: String,
    pub type_text: &'a str,
    /// A constant's text, when its initializer is known before the program runs.
    pub constant: Option<String>,
}

pub struct MethodInfo<'a> {
    pub name: &'a str,
    pub id: String,
    pub arity: usize,
    pub variadic: bool,
    pub returns: Option<&'a str>,
}

pub struct TypeInfo<'a> {
    pub ty: &'a Type,
    pub id: String,
    pub qualified: String,
    pub file: usize,
    /// The type it is declared in.
    pub outer: Option<usize>,
    pub fields: BTreeMap<&'a str, FieldInfo<'a>>,
    pub methods: Vec<MethodInfo<'a>>,
}

pub struct Index<'a> {
    pub files: &'a [File],
    pub types: Vec<TypeInfo<'a>>,
    by_qualified: BTreeMap<String, usize>,
}

/// A type as written without its type arguments, nullability, array brackets, annotations and bounds: `List`,
/// `shop.Order`.
pub fn base(type_text: &str) -> String {
    let mut depth = 0;
    let mut out = String::new();
    for c in type_text.chars() {
        match c {
            '<' | '(' => depth += 1,
            '>' | ')' => depth -= 1,
            _ if depth == 0 && (c.is_alphanumeric() || c == '_' || c == '.' || c == '$') => out.push(c),
            _ if depth == 0 && c.is_whitespace() && !out.is_empty() => out.clear(),
            _ => {}
        }
    }
    out.trim_end_matches('.').to_owned()
}

/// Every type name a type as written mentions: itself and its type arguments (`Map<String, Order>`).
pub fn named_types(type_text: &str) -> Vec<String> {
    type_text
        .split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '.' || c == '$'))
        .filter(|word| word.chars().next().is_some_and(char::is_alphabetic))
        .filter(|word| !matches!(*word, "extends" | "super" | "in" | "out"))
        .map(str::to_owned)
        .collect()
}

/// A parameter type as a method's ID names it: its base and array brackets, without the package.
pub fn parameter_name(type_text: &str, variadic: bool) -> String {
    let simple = base(type_text);
    let simple = simple.rsplit('.').next().unwrap_or(&simple).to_owned();
    let dims = type_text.matches("[]").count() + usize::from(variadic);
    format!("{simple}{}", "[]".repeat(dims))
}

/// The ID of an own type.
pub fn type_id(qualified: &str) -> String {
    format!("jvm:T:{qualified}")
}

/// The ID of a method or constructor of the type `qualified`.
pub fn method_id(qualified: &str, method: &Method) -> String {
    let names: Vec<String> = method.parameters.iter().map(|p| parameter_name(&p.type_text, p.variadic)).collect();
    format!("jvm:M:{qualified}.{}({})", method.name, names.join(","))
}

/// The ID of a field or property of the type `qualified`.
pub fn field_id(qualified: &str, name: &str) -> String {
    format!("jvm:P:{qualified}.{name}")
}

/// A constant's text when its initializer is made only of literals.
fn literal(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Text(text) => Some(text.clone()),
        Expr::Concat(parts) => parts.iter().map(literal).collect(),
        _ => None,
    }
}

impl<'a> Index<'a> {
    /// Reads every file's types and their members.
    pub fn new(files: &'a [File]) -> Self {
        let mut index = Index {
            files,
            types: Vec::new(),
            by_qualified: BTreeMap::new(),
        };
        for (file, info) in files.iter().enumerate() {
            for ty in &info.types {
                index.declare(ty, file, &info.package, None);
            }
        }
        index
    }

    fn declare(&mut self, ty: &'a Type, file: usize, prefix: &str, outer: Option<usize>) {
        let qualified = if prefix.is_empty() {
            ty.name.clone()
        } else {
            format!("{prefix}.{}", ty.name)
        };
        let fields = ty
            .fields
            .iter()
            .map(|field| {
                let constant = if field.constant {
                    field.initializer.as_ref().and_then(literal)
                } else {
                    None
                };
                (
                    field.name.as_str(),
                    FieldInfo {
                        id: field_id(&qualified, &field.name),
                        type_text: &field.type_text,
                        constant,
                    },
                )
            })
            .collect();
        let methods = ty
            .methods
            .iter()
            .map(|method| MethodInfo {
                name: &method.name,
                id: method_id(&qualified, method),
                arity: method.parameters.len(),
                variadic: method.parameters.last().is_some_and(|p| p.variadic),
                returns: method.returns.as_deref(),
            })
            .collect();
        let index = self.types.len();
        self.types.push(TypeInfo {
            ty,
            id: type_id(&qualified),
            qualified: qualified.clone(),
            file,
            outer,
            fields,
            methods,
        });
        self.by_qualified.insert(qualified.clone(), index);
        for nested in &ty.nested {
            self.declare(nested, file, &qualified, Some(index));
        }
    }

    pub fn find(&self, qualified: &str) -> Option<usize> {
        self.by_qualified.get(qualified).copied()
    }

    /// The own type a name means where it is written: in the file `file`, inside the type `at`.
    pub fn resolve(&self, name: &str, file: usize, at: Option<usize>) -> Option<usize> {
        let name = base(name);
        if name.is_empty() {
            return None;
        }
        if let Some((first, rest)) = name.split_once('.') {
            if let Some(found) = self.find(&name) {
                return Some(found);
            }
            let outer = self.resolve(first, file, at)?;
            return self.find(&format!("{}.{rest}", self.types[outer].qualified));
        }
        let mut scope = at;
        while let Some(index) = scope {
            let ty = &self.types[index];
            if ty.ty.name == name {
                return Some(index);
            }
            if let Some(found) = self.find(&format!("{}.{name}", ty.qualified)) {
                return Some(found);
            }
            scope = ty.outer;
        }
        let info = &self.files[file];
        if let Some(found) = info.imports.get(&name).and_then(|qualified| self.find(qualified)) {
            return Some(found);
        }
        let local = if info.package.is_empty() {
            name.clone()
        } else {
            format!("{}.{name}", info.package)
        };
        if let Some(found) = self.find(&local) {
            return Some(found);
        }
        info.wildcards.iter().find_map(|package| self.find(&format!("{package}.{name}")))
    }

    /// The own supertypes of a type, resolved where it is declared.
    pub fn supertypes(&self, index: usize) -> Vec<usize> {
        let ty = &self.types[index];
        ty.ty
            .supertypes
            .iter()
            .filter_map(|s| self.resolve(&s.written, ty.file, ty.outer.or(Some(index))))
            .collect()
    }

    /// The method `name` of a type or its own supertypes, preferring one that takes `arity` arguments, with the type
    /// that declares it.
    pub fn method(&self, index: usize, name: &str, arity: usize) -> Option<(usize, &MethodInfo<'a>)> {
        self.walk_up(index, |at, ty| {
            let candidates: Vec<&MethodInfo<'a>> = ty.methods.iter().filter(|method| method.name == name).collect();
            candidates
                .iter()
                .find(|method| method.arity == arity || (method.variadic && arity + 1 >= method.arity))
                .or_else(|| candidates.first())
                .map(|method| (at, *method))
        })
    }

    /// The field `name` of a type or its own supertypes, with the type that declares it.
    pub fn field(&self, index: usize, name: &str) -> Option<(usize, &FieldInfo<'a>)> {
        self.walk_up(index, |at, ty| ty.fields.get(name).map(|field| (at, field)))
    }

    fn walk_up<'s, T>(&'s self, index: usize, find: impl Fn(usize, &'s TypeInfo<'a>) -> Option<T>) -> Option<T> {
        let mut seen = Vec::new();
        let mut queue = vec![index];
        while let Some(next) = queue.pop() {
            if seen.contains(&next) || seen.len() > 16 {
                continue;
            }
            seen.push(next);
            if let Some(found) = find(next, &self.types[next]) {
                return Some(found);
            }
            queue.extend(self.supertypes(next).into_iter().rev());
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_type_as_written_reads_as_its_base_and_the_names_it_mentions() {
        assert_eq!(base("List<Map<String, Order>>"), "List");
        assert_eq!(base("@NotNull shop.Order[]"), "shop.Order");
        assert_eq!(base("Order?"), "Order");
        assert_eq!(named_types("Map<String, ? extends Order>"), ["Map", "String", "Order"]);
        assert_eq!(parameter_name("java.util.List<Order>", false), "List");
        assert_eq!(parameter_name("String", true), "String[]");
    }
}
