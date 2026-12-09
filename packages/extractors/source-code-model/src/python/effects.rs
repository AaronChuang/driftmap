//! Calls into packages that leave the process: SQL through SQLAlchemy and SQLModel sessions, ORM writes through
//! `session.add` and `session.delete`, and HTTP requests through `requests` and `httpx`.

use super::flow::Flow;
use super::index::Index;
use super::ir::{Argument, Expr, written};
use super::types::{Callee, Place, Typed, Types, last};

const VERBS: &[&str] = &["get", "post", "put", "patch", "delete", "head", "options"];

/// The packages whose `select`, `insert`, `update`, `delete` and `text` build statements.
const SQL_PACKAGES: &[&str] = &["sqlmodel", "sqlalchemy"];

/// The packages whose functions and clients send HTTP requests.
const HTTP_PACKAGES: &[&str] = &["requests", "httpx"];

/// The clients of `HTTP_PACKAGES` whose methods send requests.
const CLIENTS: &[&str] = &["Client", "AsyncClient", "Session"];

/// Session methods that run the statement they are given.
const RUNS: &[&str] = &["exec", "execute", "scalars", "scalar", "scalar_one", "scalar_one_or_none"];

/// The sessions and connections statements run through.
const SESSIONS: &[&str] = &["Session", "AsyncSession", "Connection", "AsyncConnection", "scoped_session"];

/// The statement a package's function returns: `select(Order)` is `sql:select:orders`; `text("…")` is
/// `sql-text:…`.
pub fn returned(types: &Types<'_, '_>, place: &Place<'_>, dotted: &str, arguments: &[Argument]) -> Typed {
    let package = dotted.split('.').next().unwrap_or(dotted);
    if !SQL_PACKAGES.contains(&package) {
        return Typed::Unknown;
    }
    match last(dotted) {
        operation @ ("select" | "insert" | "update" | "delete") => {
            let tables = tables_of(types, place, arguments);
            Typed::Spec(format!("sql:{operation}:{}", tables.join(",")))
        }
        "text" => match arguments.first().and_then(|a| known(types, place, &a.value)) {
            Some(text) => Typed::Spec(format!("sql-text:{text}")),
            None => Typed::Spec("sql-text:".to_owned()),
        },
        _ => Typed::Unknown,
    }
}

/// A statement built further: `.where(…)` keeps it, `.join(Item)` and `.select_from(Item)` add a table.
pub fn chained(types: &Types<'_, '_>, place: &Place<'_>, spec: &str, method: &str, arguments: &[Argument]) -> Typed {
    if !matches!(method, "join" | "outerjoin" | "select_from") || !spec.starts_with("sql:") {
        return Typed::Spec(spec.to_owned());
    }
    let mut tables: Vec<String> = spec
        .rsplit(':')
        .next()
        .unwrap_or("")
        .split(',')
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
        .collect();
    for table in tables_of(types, place, arguments) {
        if !tables.contains(&table) {
            tables.push(table);
        }
    }
    let operation = spec.split(':').nth(1).unwrap_or("select");
    Typed::Spec(format!("sql:{operation}:{}", tables.join(",")))
}

/// What a method of a package's object returns, where the model follows it: a statement being built stays one.
pub fn method_returns(receiver: &Typed) -> Typed {
    match receiver {
        Typed::Spec(spec) => Typed::Spec(spec.clone()),
        _ => Typed::Unknown,
    }
}

/// Records what a call into a package does.
pub fn call(flow: &mut Flow<'_, '_>, callee: &Callee, arguments: &[Argument]) {
    match callee {
        Callee::Foreign(dotted) => function(flow, dotted, arguments),
        Callee::Method(Typed::Foreign(receiver), method) => method_of(flow, receiver, method, arguments),
        _ => {}
    }
}

/// `requests.post(url)`, `httpx.get(url)`
fn function(flow: &mut Flow<'_, '_>, dotted: &str, arguments: &[Argument]) {
    let package = dotted.split('.').next().unwrap_or(dotted);
    if HTTP_PACKAGES.contains(&package) && dotted.matches('.').count() == 1 {
        request(flow, package, last(dotted), arguments);
    }
}

fn method_of(flow: &mut Flow<'_, '_>, receiver: &str, method: &str, arguments: &[Argument]) {
    let package = receiver.split('.').next().unwrap_or(receiver);
    let class = last(receiver);
    if HTTP_PACKAGES.contains(&package) && CLIENTS.contains(&class) {
        request(flow, package, method, arguments);
    } else if SQL_PACKAGES.contains(&package) && SESSIONS.contains(&class) {
        session(flow, method, arguments);
    } else if class == "BackgroundTasks" && method == "add_task" {
        // The task runs after the response, with the arguments given here.
        if let Some(task) = arguments.first() {
            flow.call_target(&task.value.clone());
        }
    }
}

fn request(flow: &mut Flow<'_, '_>, package: &str, method: &str, arguments: &[Argument]) {
    let (verb, url) = if method == "request" || method == "stream" {
        let verb = positional(arguments, 0).map(|v| written(v).trim_matches('"').to_ascii_uppercase());
        (verb, positional(arguments, 1))
    } else if VERBS.contains(&method) {
        (Some(method.to_ascii_uppercase()), positional(arguments, 0))
    } else {
        return;
    };
    let url = arguments
        .iter()
        .find(|a| a.name.as_deref() == Some("url"))
        .map(|a| &a.value)
        .or(url);
    let target = url.map_or_else(|| "{}".to_owned(), |u| flow.address(u));
    let member = flow.member.clone();
    flow.builder.contact(&member, verb.as_deref(), &target, package);
}

fn session(flow: &mut Flow<'_, '_>, method: &str, arguments: &[Argument]) {
    let member = flow.member.clone();
    if RUNS.contains(&method) {
        let Some(statement) = arguments.first() else { return };
        match flow.typed(&statement.value) {
            Typed::Spec(spec) if spec.starts_with("sql-text:") => {
                let text = spec.trim_start_matches("sql-text:");
                flow.builder.statement(&member, "sqlalchemy", (!text.is_empty()).then_some(text));
            }
            Typed::Spec(spec) if spec.starts_with("sql:") => {
                let mut parts = spec.splitn(3, ':').skip(1);
                let operation = parts.next().unwrap_or("select");
                let tables: Vec<String> = parts
                    .next()
                    .unwrap_or("")
                    .split(',')
                    .filter(|t| !t.is_empty())
                    .map(str::to_owned)
                    .collect();
                flow.builder.query(&member, "sqlalchemy", &label(operation, &tables), tables);
            }
            _ => {
                let text = flow.known(&statement.value);
                flow.builder.statement(&member, "sqlalchemy", text.as_deref());
            }
        }
        return;
    }
    match method {
        "get" | "get_one" | "query" => {
            let tables = flow.tables(arguments.get(..1).unwrap_or(&[]));
            let operation = if method == "query" { "select" } else { "get" };
            flow.builder.query(&member, "sqlalchemy", &label(operation, &tables), tables);
        }
        "add" | "merge" | "delete" => {
            if let Some(Typed::Instance(entity)) = arguments.first().map(|a| flow.typed(&a.value)) {
                flow.persists(entity, method);
            }
        }
        _ => {}
    }
}

/// `select orders`, the operation and the tables it reaches.
fn label(operation: &str, tables: &[String]) -> String {
    if tables.is_empty() {
        operation.to_owned()
    } else {
        format!("{operation} {}", tables.join(", "))
    }
}

fn positional(arguments: &[Argument], at: usize) -> Option<&Expr> {
    arguments.iter().filter(|a| a.name.is_none()).nth(at).map(|a| &a.value)
}

/// The tables of the own model classes among a call's arguments.
pub fn tables_of(types: &Types<'_, '_>, place: &Place<'_>, arguments: &[Argument]) -> Vec<String> {
    arguments
        .iter()
        .filter(|a| a.name.is_none())
        .filter_map(|a| match types.typed(place, &a.value) {
            Typed::Class(class) => Some(table(types.index, class)),
            _ => None,
        })
        .collect()
}

/// A model class's table: its `__tablename__`, else its name in lowercase, as SQLModel names it.
pub fn table(index: &Index<'_>, class: usize) -> String {
    let info = &index.classes[class];
    index
        .lineage(class)
        .into_iter()
        .find_map(|at| index.classes[at].fields.get("__tablename__").and_then(|f| f.value))
        .and_then(|value| match value {
            Expr::Text(text) => Some(text.clone()),
            _ => None,
        })
        .unwrap_or_else(|| info.class.name.to_ascii_lowercase())
}

/// An expression's text known before the program runs: string literals, f-strings and the constants they name.
pub fn known(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let (text, known) = template(types, place, expr, 0);
    known.then_some(text)
}

/// An expression's text with what isn't known as `{expression}`, and whether any of it is known.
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
        // `str(settings.API_URL)`
        Expr::Call(function, arguments) if matches!(&**function, Expr::Name(n) if n == "str") && arguments.len() == 1 => {
            template(types, place, &arguments[0].value, depth + 1)
        }
        Expr::Name(_) | Expr::Attr(..) => match constant(types, place, expr) {
            Some((value, at)) => template(types, &at.place(), value, depth + 1),
            None => (placeholder(expr), false),
        },
        _ => (placeholder(expr), false),
    }
}

/// Where a constant's value is written, to read it there.
pub struct At {
    module: usize,
    class: Option<usize>,
}

/// No local names: a constant's value is read where it is declared, outside any function.
static NO_LOCALS: std::collections::BTreeMap<String, Typed> = std::collections::BTreeMap::new();

impl At {
    fn place(&self) -> Place<'static> {
        Place {
            module: self.module,
            class: self.class,
            locals: &NO_LOCALS,
        }
    }
}

/// The value a module variable or class attribute is assigned where it is declared: `settings.API_V1_STR`.
fn constant<'e>(types: &Types<'_, 'e>, place: &Place<'_>, expr: &Expr) -> Option<(&'e Expr, At)> {
    let index = types.index;
    match expr {
        Expr::Name(name) if !place.locals.contains_key(name) => match index.symbol(place.module, name) {
            super::index::Symbol::Variable(scope, variable) => value_of(index, scope, &variable),
            _ => None,
        },
        Expr::Attr(object, name) => match types.typed(place, object) {
            Typed::Instance(class) | Typed::Class(class) => value_of(index, super::index::Scope::Class(class), name),
            Typed::Module(module) => value_of(index, super::index::Scope::Module(module), name),
            _ => None,
        },
        _ => None,
    }
}

fn value_of<'e>(index: &Index<'e>, scope: super::index::Scope, name: &str) -> Option<(&'e Expr, At)> {
    let value = index.variable(scope, name)?.value?;
    let (module, class) = match scope {
        super::index::Scope::Module(module) => (module, None),
        super::index::Scope::Class(class) => {
            let owner = index.field(class, name).map_or(class, |(owner, _)| owner);
            (index.classes[owner].module, Some(owner))
        }
    };
    Some((value, At { module, class }))
}

/// `{expression}`, for a part of a text that is only known when the program runs.
pub fn placeholder(expr: &Expr) -> String {
    let written: String = written(expr).chars().take(40).collect();
    format!("{{{written}}}")
}
