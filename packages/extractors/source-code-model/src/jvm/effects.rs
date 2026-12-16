//! Calls into packages that leave the process: HTTP requests through Spring's `RestTemplate`, `WebClient` and
//! `RestClient`, SQL statements through JDBC, `JdbcTemplate`, `JdbcClient` and JPA's `EntityManager`, entity writes
//! through Spring Data repositories and `EntityManager`, and Exposed's DSL statements on its table objects.

use serde_json::json;

use super::constant_of;
use super::flow::{Flow, Typed};
use super::index::{Index, base};
use super::ir::Expr;
use super::text::{known, placeholder, written};
use crate::model::REQUEST_METHODS;

/// `RestTemplate` methods and the HTTP method each sends; `exchange` and `execute` name their own.
const REST_TEMPLATE: &[(&str, Option<&str>)] = &[
    ("getForObject", Some("GET")),
    ("getForEntity", Some("GET")),
    ("postForObject", Some("POST")),
    ("postForEntity", Some("POST")),
    ("postForLocation", Some("POST")),
    ("put", Some("PUT")),
    ("delete", Some("DELETE")),
    ("patchForObject", Some("PATCH")),
    ("headForHeaders", Some("HEAD")),
    ("exchange", None),
    ("execute", None),
];

const JDBC_TEMPLATE: &[&str] = &[
    "query",
    "queryForObject",
    "queryForList",
    "queryForMap",
    "queryForRowSet",
    "queryForStream",
    "update",
    "batchUpdate",
    "execute",
];

const STATEMENT: &[&str] = &["executeQuery", "executeUpdate", "execute", "executeLargeUpdate", "addBatch"];

/// Exposed's table bases: a table object names its table by its constructor's first argument, else by its own name
/// without `Table`.
const EXPOSED_TABLES: &[&str] = &[
    "Table",
    "IdTable",
    "IntIdTable",
    "LongIdTable",
    "UIntIdTable",
    "ULongIdTable",
    "UUIDTable",
    "CompositeIdTable",
];

/// Exposed's DSL statements on a table, and the operation each runs.
const EXPOSED: &[(&str, &str)] = &[
    ("insert", "insert"),
    ("insertAndGetId", "insert"),
    ("insertIgnore", "insert"),
    ("insertIgnoreAndGetId", "insert"),
    ("insertReturning", "insert"),
    ("batchInsert", "insert"),
    ("upsert", "upsert"),
    ("upsertReturning", "upsert"),
    ("batchUpsert", "upsert"),
    ("replace", "upsert"),
    ("batchReplace", "upsert"),
    ("update", "update"),
    ("updateReturning", "update"),
    ("deleteWhere", "delete"),
    ("deleteIgnoreWhere", "delete"),
    ("deleteAll", "delete"),
    ("deleteReturning", "delete"),
    ("selectAll", "select"),
    ("select", "select"),
    ("selectBatched", "select"),
    ("selectAllBatched", "select"),
];

/// A request a `WebClient` or `RestClient` chain is building, by its method: what `.get()` returns.
const SPEC: &str = "http-request:";

/// The type a call into a package returns, where the model follows it: a `WebClient` or `RestClient` request being
/// built.
pub fn returned(flow: &Flow<'_, '_>, expr: &Expr) -> Typed {
    let Expr::Call {
        receiver: Some(object),
        name,
        arguments,
    } = expr
    else {
        return Typed::Unknown;
    };
    let Typed::Foreign(receiver) = flow.typed(object) else {
        return Typed::Unknown;
    };
    if !matches!(receiver.as_str(), "WebClient" | "RestClient") {
        return Typed::Unknown;
    }
    if REQUEST_METHODS.contains(&name.as_str()) {
        return Typed::Foreign(format!("{SPEC}{}", name.to_ascii_uppercase()));
    }
    if name == "method" {
        let method = arguments.first().map_or_else(|| "REQUEST".to_owned(), http_method);
        return Typed::Foreign(format!("{SPEC}{method}"));
    }
    Typed::Unknown
}

/// Records what a call into a package that leaves the process does, or an entity a repository writes.
pub fn call(flow: &mut Flow<'_, '_>, expr: &Expr) {
    let Expr::Call {
        receiver: Some(object),
        name,
        arguments,
    } = expr
    else {
        return;
    };
    match flow.typed(object) {
        Typed::Foreign(receiver) => foreign(flow, &receiver, name, arguments),
        Typed::Own(owner) => {
            if !exposed(flow, owner, name) {
                persists(flow, owner, name);
            }
        }
        Typed::Unknown => {}
    }
}

fn foreign(flow: &mut Flow<'_, '_>, receiver: &str, name: &str, arguments: &[Expr]) {
    if let Some(method) = receiver.strip_prefix(SPEC) {
        if name == "uri" {
            let target = address(flow, arguments.first());
            contact(flow, Some(method), &target);
        }
        return;
    }
    match receiver {
        "RestTemplate" => {
            let Some((_, method)) = REST_TEMPLATE.iter().find(|(m, _)| *m == name) else {
                return;
            };
            let method = method.map(str::to_owned).or_else(|| arguments.get(1).map(http_method));
            let target = address(flow, arguments.first());
            contact(flow, method.as_deref(), &target);
        }
        "JdbcTemplate" | "NamedParameterJdbcTemplate" if JDBC_TEMPLATE.contains(&name) => statement(flow, arguments, "jdbc"),
        "JdbcClient" if name == "sql" => statement(flow, arguments, "jdbc"),
        "Connection" if matches!(name, "prepareStatement" | "prepareCall" | "nativeSQL") => statement(flow, arguments, "jdbc"),
        "Statement" | "PreparedStatement" | "CallableStatement" if STATEMENT.contains(&name) && !arguments.is_empty() => {
            statement(flow, arguments, "jdbc");
        }
        "EntityManager" | "Session" => match name {
            "createQuery" => statement(flow, arguments, "jpa"),
            "createNativeQuery" => statement(flow, arguments, "jdbc"),
            "persist" | "merge" | "remove" | "save" | "update" | "saveOrUpdate" | "delete" => {
                if let Some(Typed::Own(entity)) = arguments.first().map(|a| flow.typed(a)) {
                    write(flow, entity, name);
                }
            }
            _ => {}
        },
        _ => {}
    }
}

/// A Spring Data repository's inherited `save…` and `delete…` write its entity type.
fn persists(flow: &mut Flow<'_, '_>, owner: usize, name: &str) {
    if !["save", "delete", "insert", "update"].iter().any(|prefix| name.starts_with(prefix)) {
        return;
    }
    let index = flow.ix();
    let ty = &index.types[owner];
    let entity = ty.ty.supertypes.iter().find_map(|supertype| {
        if !base(&supertype.written).ends_with("Repository") {
            return None;
        }
        let arguments = supertype.written.split_once('<')?.1;
        let first = arguments.split([',', '>']).next()?.trim();
        index.resolve(first, ty.file, Some(owner))
    });
    if let Some(entity) = entity {
        write(flow, entity, name);
    }
}

/// An Exposed statement on a table object (`OrdersTable.update { … }`), recorded with its operation and table;
/// whether the call was one.
fn exposed(flow: &mut Flow<'_, '_>, owner: usize, name: &str) -> bool {
    let Some((_, operation)) = EXPOSED.iter().find(|(method, _)| *method == name) else {
        return false;
    };
    let Some(table) = exposed_table(flow.ix(), owner) else {
        return false;
    };
    let member = flow.member.clone();
    flow.builder.query(&member, "exposed", &format!("{operation} {table}"), vec![table]);
    true
}

/// The table an Exposed table object stands for, when the type is one.
fn exposed_table(index: &Index<'_>, owner: usize) -> Option<String> {
    let ty = index.types[owner].ty;
    let supertype = ty.supertypes.iter().find(|supertype| {
        let written = base(&supertype.written);
        supertype.base && EXPOSED_TABLES.contains(&written.rsplit('.').next().unwrap_or_default())
    })?;
    if let Some(Expr::Text(name)) = supertype.arguments.first() {
        return Some(name.clone());
    }
    let own = ty.name.strip_suffix("Table").filter(|name| !name.is_empty()).unwrap_or(&ty.name);
    Some(own.to_owned())
}

fn write(flow: &mut Flow<'_, '_>, entity: usize, operation: &str) {
    let target = flow.ix().types[entity].id.clone();
    let member = flow.member.clone();
    flow.builder
        .link("persists", &member, &target, operation, json!({"operation": operation}));
}

fn contact(flow: &mut Flow<'_, '_>, method: Option<&str>, target: &str) {
    let member = flow.member.clone();
    flow.builder.contact(&member, method, target, "spring-web");
}

fn statement(flow: &mut Flow<'_, '_>, arguments: &[Expr], api: &str) {
    let text = arguments.first().and_then(|a| text(flow, a));
    let member = flow.member.clone();
    flow.builder.statement(&member, api, text.as_deref());
}

/// An expression's text known before the program runs.
fn text(flow: &Flow<'_, '_>, expr: &Expr) -> Option<String> {
    let (index, file, at) = (flow.ix(), flow.file, Some(flow.ty));
    known(expr, &|e: &Expr| constant_of(index, file, at, e))
}

/// An address as far as it is known: unknown parts as `{expression}`.
fn address(flow: &Flow<'_, '_>, expr: Option<&Expr>) -> String {
    let Some(expr) = expr else { return "{}".to_owned() };
    text(flow, expr).unwrap_or_else(|| placeholder(expr))
}

/// The method `HttpMethod.POST` names.
fn http_method(expr: &Expr) -> String {
    let written = written(expr);
    written
        .rsplit('.')
        .next()
        .unwrap_or(&written)
        .trim_matches('"')
        .to_ascii_uppercase()
}
