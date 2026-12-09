//! What an expression is, as far as the sources say: its own type, the member it names and the method a call reaches
//! (through the type it is called on, this type, a Kotlin file's top level or a constructor named for a type).

use super::*;

impl<'i, 'a> Flow<'i, 'a> {
    /// The type a type as written means, where it is written.
    pub fn of_text(&self, type_text: &str, file: usize, at: Option<usize>) -> Typed {
        let written = base(type_text);
        if written.is_empty() || written == "var" {
            return Typed::Unknown;
        }
        match self.ix().resolve(&written, file, at) {
            Some(own) => Typed::Own(own),
            None => Typed::Foreign(written.rsplit('.').next().unwrap_or(&written).to_owned()),
        }
    }

    /// The type an expression has.
    pub fn typed(&self, expr: &Expr) -> Typed {
        match expr {
            Expr::This => Typed::Own(self.ty),
            Expr::Name(name) => {
                if let Some(local) = self.locals.get(name) {
                    return local.clone();
                }
                if let Some((owner, field)) = self.field_in_scope(name) {
                    return self.of_text(field.type_text, self.ix().types[owner].file, Some(owner));
                }
                // A type named for a static member; a lowercase name that is neither a local nor a field is unknown.
                if name.starts_with(char::is_uppercase) {
                    self.of_text(name, self.file, Some(self.ty))
                } else {
                    Typed::Unknown
                }
            }
            Expr::Field(object, name) => {
                if let Typed::Own(owner) = self.typed(object)
                    && let Some((declared, info)) = self.ix().field(owner, name)
                {
                    return self.of_text(info.type_text, self.ix().types[declared].file, Some(declared));
                }
                self.of_text(&crate::jvm::spring::written(expr), self.file, Some(self.ty))
            }
            Expr::Call { .. } => match self.callee(expr) {
                Some((declared, method)) => {
                    let returns = method.returns.unwrap_or_default();
                    self.of_text(returns, self.ix().types[declared].file, Some(declared))
                }
                None => match (self.constructed(expr), expr) {
                    (Some(own), _) => Typed::Own(own),
                    // A Kotlin constructor call of a package's type: `RestTemplate()`.
                    (None, Expr::Call { receiver: None, name, .. }) if name.starts_with(char::is_uppercase) => Typed::Foreign(name.clone()),
                    _ => effects::returned(self, expr),
                },
            },
            Expr::New(type_text, _) | Expr::Cast(_, type_text) => self.of_text(type_text, self.file, Some(self.ty)),
            Expr::Text(_) | Expr::Concat(_) => Typed::Foreign("String".to_owned()),
            _ => Typed::Unknown,
        }
    }

    /// A field a bare name means: of this type or its supertypes, then of the types it is declared in.
    pub(super) fn field_in_scope(&self, name: &str) -> Option<(usize, &'i FieldInfo<'a>)> {
        let mut scope = Some(self.ty);
        while let Some(at) = scope {
            if let Some(found) = self.ix().field(at, name) {
                return Some(found);
            }
            scope = self.ix().types[at].outer;
        }
        None
    }

    /// The own method a call means, with the type that declares it.
    pub fn callee(&self, expr: &Expr) -> Option<(usize, &'i MethodInfo<'a>)> {
        let Expr::Call { receiver, name, arguments } = expr else {
            return None;
        };
        let arity = arguments.len();
        match receiver.as_deref() {
            None => {
                let mut scope = Some(self.ty);
                while let Some(at) = scope {
                    if let Some(found) = self.ix().method(at, name, arity) {
                        return Some(found);
                    }
                    scope = self.ix().types[at].outer;
                }
                self.top_level(name, arity)
            }
            Some(Expr::Super) => self
                .ix()
                .supertypes(self.ty)
                .into_iter()
                .find_map(|parent| self.ix().method(parent, name, arity)),
            Some(object) => match self.typed(object) {
                Typed::Own(owner) => self.ix().method(owner, name, arity),
                _ => None,
            },
        }
    }

    /// A Kotlin top-level function a bare call means: one of its own package's, or one its file imports.
    pub(super) fn top_level(&self, name: &str, arity: usize) -> Option<(usize, &'i MethodInfo<'a>)> {
        let index = self.ix();
        let file = &index.files[self.file];
        let imported = file
            .imports
            .get(name)
            .and_then(|qualified| qualified.rsplit_once('.'))
            .map(|(package, _)| package.to_owned());
        index
            .types
            .iter()
            .enumerate()
            .filter(|(_, ty)| ty.ty.kind == "module")
            .filter(|(_, ty)| {
                let package = &index.files[ty.file].package;
                *package == file.package || imported.as_deref() == Some(package.as_str())
            })
            .find_map(|(at, _)| index.method(at, name, arity))
    }

    /// The own type a Kotlin constructor call (`Order(…)`, a call named for a type) makes.
    pub(super) fn constructed(&self, expr: &Expr) -> Option<usize> {
        let Expr::Call { receiver, name, .. } = expr else { return None };
        if !name.starts_with(char::is_uppercase) {
            return None;
        }
        let written = match receiver.as_deref() {
            None => name.clone(),
            Some(receiver) => format!("{}.{name}", crate::jvm::spring::written(receiver)),
        };
        self.ix().resolve(&written, self.file, Some(self.ty))
    }

    /// The own field a name or field access means, unless a local hides it.
    pub(super) fn member_of(&self, expr: &Expr) -> Option<(usize, &'i FieldInfo<'a>)> {
        match expr {
            Expr::Name(name) if !self.locals.contains_key(name) => self.field_in_scope(name),
            Expr::Field(object, name) => match self.typed(object) {
                Typed::Own(owner) => self.ix().field(owner, name),
                _ => None,
            },
            _ => None,
        }
    }
}
