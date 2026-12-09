//! Calls into packages that leave the process: SQL through `database/sql` and sqlx, GORM's queries and writes, and
//! HTTP requests through `net/http`. Also the results of the package functions and methods the model follows.

use super::flow::Flow;
use super::index::Index;
use super::ir::{Expr, written};
use super::types::{Place, Ty, Typed, Types, last};

const NET_HTTP: &str = "net/http";
const DATABASE_SQL: &str = "database/sql";

/// `net/http` functions that send a request: the request's method, and where its URL is among the arguments.
const HTTP_FUNCTIONS: &[(&str, &str)] = &[("Get", "GET"), ("Post", "POST"), ("Head", "HEAD"), ("PostForm", "POST")];

/// GORM's methods that read rows, and those that write the entity they are given.
const GORM_READS: &[&str] = &[
    "Find",
    "First",
    "Last",
    "Take",
    "Scan",
    "Count",
    "Pluck",
    "FirstOrInit",
    "FirstOrCreate",
    "Rows",
    "Row",
];
const GORM_WRITES: &[&str] = &["Create", "Save", "Delete", "Updates", "Update", "UpdateColumn", "UpdateColumns"];

/// Whether an import path is GORM's: `gorm.io/gorm` or `github.com/jinzhu/gorm`.
fn is_gorm(path: &str) -> bool {
    last(path) == "gorm"
}

fn is_sqlx(path: &str) -> bool {
    path.ends_with("jmoiron/sqlx")
}

fn is_chi(path: &str) -> bool {
    path.contains("go-chi/chi")
}

fn is_gin(path: &str) -> bool {
    path.ends_with("gin-gonic/gin")
}

/// Whether a package's type is a router routes are registered on.
pub fn is_router(path: &str, name: &str) -> bool {
    (is_gin(path) && matches!(name, "Engine" | "RouterGroup" | "IRouter" | "IRoutes"))
        || (is_chi(path) && matches!(name, "Mux" | "Router"))
        || (path == NET_HTTP && name == "ServeMux")
}

fn foreign(path: &str, name: &str) -> Typed {
    Typed::Value(Ty::Foreign(path.to_owned(), name.to_owned()))
}

/// What a package's function returns, where the model follows it: routers, database handles and requests.
pub fn returned(types: &Types<'_, '_>, place: &Place<'_>, path: &str, name: &str, arguments: &[Expr]) -> Typed {
    match (path, name) {
        (p, "Default" | "New") if is_gin(p) => foreign(p, "Engine"),
        (p, "NewRouter" | "NewMux") if is_chi(p) => foreign(p, "Mux"),
        (NET_HTTP, "NewServeMux") => foreign(path, "ServeMux"),
        (NET_HTTP, "NewRequest" | "NewRequestWithContext") => {
            let skip = usize::from(name == "NewRequestWithContext");
            let method = arguments
                .get(skip)
                .map_or_else(|| "REQUEST".to_owned(), |m| http_method(types, place, m));
            let url = arguments
                .get(skip + 1)
                .map_or_else(|| "{}".to_owned(), |u| template(types, place, u, 0).0);
            Typed::Spec(format!("http:{method} {url}"))
        }
        (DATABASE_SQL, "Open" | "OpenDB") => foreign(path, "DB"),
        (p, "Open" | "Connect" | "MustConnect" | "MustOpen" | "NewDb") if is_sqlx(p) => foreign(p, "DB"),
        (p, "Open") if is_gorm(p) => foreign(p, "DB"),
        _ => Typed::Unknown,
    }
}

/// What a method of a package's value returns, where the model follows it: transactions and GORM's chains, which
/// carry the table they reach.
pub fn method_returns(types: &Types<'_, '_>, place: &Place<'_>, receiver: &Typed, name: &str, arguments: &[Expr]) -> Typed {
    match receiver {
        Typed::Value(Ty::Foreign(path, ty)) if is_gorm(path) && ty == "DB" => gorm_chain(types, place, "", name, arguments),
        Typed::Spec(spec) if spec.starts_with("gorm:") => gorm_chain(types, place, spec.trim_start_matches("gorm:"), name, arguments),
        Typed::Value(Ty::Foreign(path, ty)) if (path == DATABASE_SQL || is_sqlx(path)) && ty == "DB" => match name {
            "Begin" | "BeginTx" | "Beginx" | "MustBegin" | "MustBeginTx" => foreign(path, "Tx"),
            _ => Typed::Unknown,
        },
        Typed::Value(Ty::Foreign(path, ty)) if is_gin(path) && matches!(ty.as_str(), "Engine" | "RouterGroup") && name == "Group" => {
            foreign(path, "RouterGroup")
        }
        _ => Typed::Unknown,
    }
}

/// A GORM chain after one more method: `Model(&User{})` and `Table("users")` name its table.
fn gorm_chain(types: &Types<'_, '_>, place: &Place<'_>, table: &str, name: &str, arguments: &[Expr]) -> Typed {
    let table = match name {
        "Model" => arguments
            .first()
            .and_then(|a| table_of(types, place, a))
            .unwrap_or_else(|| table.to_owned()),
        "Table" => arguments
            .first()
            .and_then(|a| known(types, place, a))
            .unwrap_or_else(|| table.to_owned()),
        _ => table.to_owned(),
    };
    Typed::Spec(format!("gorm:{table}"))
}

/// Records what a call into a package does.
pub fn call(flow: &mut Flow<'_, '_>, receiver: Option<&Typed>, path_name: Option<(&str, &str)>, method: &str, arguments: &[Expr]) {
    if let Some((path, name)) = path_name {
        if path == NET_HTTP
            && let Some((_, verb)) = HTTP_FUNCTIONS.iter().find(|(f, _)| *f == name)
        {
            let url = arguments.first().map_or_else(|| "{}".to_owned(), |u| flow.address(u));
            flow.contact(Some(verb), &url, "net/http");
        }
        return;
    }
    match receiver {
        Some(Typed::Value(Ty::Foreign(path, ty))) => match (path.as_str(), ty.as_str()) {
            (DATABASE_SQL, "DB" | "Tx" | "Conn") => sql(flow, method, arguments, false),
            (p, "DB" | "Tx") if is_sqlx(p) => sql(flow, method, arguments, true),
            (p, "DB") if is_gorm(p) => gorm(flow, "", method, arguments),
            (NET_HTTP, "Client") => client(flow, method, arguments),
            _ => {}
        },
        Some(Typed::Spec(spec)) if spec.starts_with("gorm:") => {
            let table = spec.trim_start_matches("gorm:").to_owned();
            gorm(flow, &table, method, arguments);
        }
        _ => {}
    }
}

/// `db.QueryContext(ctx, "SELECT …")`, sqlx's `db.Get(&dest, "SELECT …")`
fn sql(flow: &mut Flow<'_, '_>, method: &str, arguments: &[Expr], sqlx: bool) {
    let base = method.trim_end_matches("Context");
    let skip = usize::from(base != method);
    let at = match base {
        "Query" | "QueryRow" | "Exec" | "Prepare" | "Queryx" | "QueryRowx" | "MustExec" | "NamedExec" | "NamedQuery" | "Preparex"
        | "PrepareNamed" => skip,
        "Get" | "Select" if sqlx => skip + 1,
        _ => return,
    };
    let text = arguments.get(at).and_then(|a| flow.known(a));
    let api = if sqlx { "sqlx" } else { "database/sql" };
    flow.statement(api, text.as_deref());
}

fn gorm(flow: &mut Flow<'_, '_>, table: &str, method: &str, arguments: &[Expr]) {
    if GORM_READS.contains(&method) {
        let table = if table.is_empty() {
            arguments.first().and_then(|a| flow.table_of(a)).unwrap_or_default()
        } else {
            table.to_owned()
        };
        let tables: Vec<String> = if table.is_empty() { Vec::new() } else { vec![table.clone()] };
        let label = if table.is_empty() {
            "select".to_owned()
        } else {
            format!("select {table}")
        };
        flow.query("gorm", &label, tables);
    } else if GORM_WRITES.contains(&method) {
        let entity = arguments.first().and_then(|a| flow.own_type(a));
        if let Some(entity) = entity {
            flow.persists(entity, &method.to_ascii_lowercase());
        } else if !table.is_empty() {
            flow.query("gorm", &format!("{} {table}", method.to_ascii_lowercase()), vec![table.to_owned()]);
        }
    } else if matches!(method, "Raw" | "Exec") {
        let text = arguments.first().and_then(|a| flow.known(a));
        flow.statement("gorm", text.as_deref());
    }
}

/// `client.Get(url)`, `client.Do(req)` of a request `http.NewRequest` built.
fn client(flow: &mut Flow<'_, '_>, method: &str, arguments: &[Expr]) {
    if let Some((_, verb)) = HTTP_FUNCTIONS.iter().find(|(f, _)| *f == method) {
        let url = arguments.first().map_or_else(|| "{}".to_owned(), |u| flow.address(u));
        flow.contact(Some(verb), &url, "net/http");
    } else if method == "Do"
        && let Some(Typed::Spec(spec)) = arguments.first().map(|r| flow.typed(r))
        && let Some(request) = spec.strip_prefix("http:")
    {
        let (verb, url) = request.split_once(' ').unwrap_or((request, "{}"));
        flow.contact(Some(verb), url, "net/http");
    }
}

/// The table of the own struct an expression holds or points to (`&user`, `&[]Article{}`).
pub fn table_of(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let own = match types.typed(place, expr) {
        Typed::Value(Ty::Own(ty)) => ty,
        Typed::Value(Ty::Slice(element)) => match *element {
            Ty::Own(ty) => ty,
            _ => return None,
        },
        _ => return None,
    };
    Some(table(types.index, own))
}

/// A GORM model's table: what its `TableName` method returns, else its name in snake case and plural.
pub fn table(index: &Index<'_>, ty: usize) -> String {
    if let Some(super::index::Method::Body(info)) = index.method(ty, "TableName") {
        let returned = info.function.body.iter().find_map(first_text);
        if let Some(name) = returned {
            return name;
        }
    }
    plural(&snake(&index.types[ty].decl.name))
}

/// The first string literal in an expression: what `return "users"` returns.
fn first_text(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Text(text) => Some(text.clone()),
        other => other.children().into_iter().find_map(first_text),
    }
}

fn snake(name: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = name.chars().collect();
    for (at, c) in chars.iter().enumerate() {
        if c.is_uppercase() {
            let after_lower = at > 0 && chars[at - 1].is_lowercase();
            let before_lower = at > 0 && chars.get(at + 1).is_some_and(|n| n.is_lowercase()) && chars[at - 1].is_uppercase();
            if after_lower || before_lower {
                out.push('_');
            }
            out.extend(c.to_lowercase());
        } else {
            out.push(*c);
        }
    }
    out
}

fn plural(name: &str) -> String {
    if let Some(stem) = name.strip_suffix('y')
        && !stem.ends_with(['a', 'e', 'i', 'o', 'u'])
    {
        return format!("{stem}ies");
    }
    if name.ends_with(['s', 'x']) || name.ends_with("ch") || name.ends_with("sh") {
        return format!("{name}es");
    }
    format!("{name}s")
}

/// The method an expression names: `"POST"`, `http.MethodPost`.
pub fn http_method(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> String {
    if let Some(text) = known(types, place, expr) {
        return text.to_ascii_uppercase();
    }
    match expr {
        Expr::Select(_, name) if name.starts_with("Method") => name.trim_start_matches("Method").to_ascii_uppercase(),
        _ => "REQUEST".to_owned(),
    }
}

pub fn known(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let (text, known) = template(types, place, expr, 0);
    known.then_some(text)
}

/// An expression's text with what isn't known as `{expression}`, and whether any of it is known: literals, their
/// concatenation, and the package constants and variables they name.
pub fn template(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr, depth: usize) -> (String, bool) {
    if depth > 12 {
        return (placeholder(expr), false);
    }
    match expr {
        Expr::Text(text) => (text.clone(), true),
        Expr::Concat(parts) => parts.iter().fold((String::new(), false), |(text, known), part| {
            let (more, part_known) = template(types, place, part, depth + 1);
            (text + &more, known || part_known)
        }),
        Expr::Name(_) | Expr::Select(..) => match constant(types, place, expr) {
            Some((file, value)) => {
                let empty = std::collections::BTreeMap::new();
                template(types, &Place { file, locals: &empty }, value, depth + 1)
            }
            None => (placeholder(expr), false),
        },
        _ => (placeholder(expr), false),
    }
}

/// The value a package constant or variable is declared with, and the file it is declared in.
fn constant<'e>(types: &Types<'_, 'e>, place: &Place<'_>, expr: &Expr) -> Option<(usize, &'e Expr)> {
    let index = types.index;
    let (package, name) = match expr {
        Expr::Name(name) if !place.locals.contains_key(name) => (index.files[place.file].package.clone(), name.as_str()),
        Expr::Select(operand, name) => match types.typed(place, operand) {
            Typed::Package(path) => (path, name.as_str()),
            _ => return None,
        },
        _ => return None,
    };
    let variable = index.packages.get(&package)?.variables.get(name)?;
    Some((variable.file, variable.variable.value.as_ref()?))
}

pub fn placeholder(expr: &Expr) -> String {
    let written: String = written(expr).chars().take(40).collect();
    format!("{{{written}}}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_model_is_named_as_gorm_names_its_table() {
        assert_eq!(plural(&snake("UserModel")), "user_models");
        assert_eq!(plural(&snake("ArticleUserModel")), "article_user_models");
        assert_eq!(plural(&snake("Category")), "categories");
        assert_eq!(plural(&snake("HTTPLog")), "http_logs");
    }
}
