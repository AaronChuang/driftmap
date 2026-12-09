//! Calls into packages that leave the process: SQL and GORM (`database`) and HTTP requests through `net/http`. Also the
//! results of the package functions and methods the model follows.

use super::database::{gorm, gorm_chain, sql};
use super::flow::Flow;
use super::ir::Expr;
use super::text::{http_method, template};
use super::types::{Place, Ty, Typed, Types, last};

const NET_HTTP: &str = "net/http";
const DATABASE_SQL: &str = "database/sql";

/// `net/http` functions that send a request: the request's method, and where its URL is among the arguments.
const HTTP_FUNCTIONS: &[(&str, &str)] = &[("Get", "GET"), ("Post", "POST"), ("Head", "HEAD"), ("PostForm", "POST")];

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
