//! The extractor against `fixtures/go-shop`: Gin groups passed to registration functions with middleware added in
//! between, a chi router with `Route` and `Mount`, a `ServeMux` with a Go 1.22 pattern, a service calling a store
//! through an interface, `database/sql`, sqlx and GORM, and `net/http` requests. Regenerate the golden extraction
//! with `PROJECTIONS_UPDATE_GOLDEN=1 cargo test -p projections-extractor-source-code-model`.

use projections_extractor_sdk::repository_files;
use projections_extractor_sdk::testing::{self, golden};
use projections_extractor_source_code_model::collect;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").canonicalize().unwrap()
}

fn shop() -> Value {
    let root = fixtures().join("go-shop");
    let files = repository_files(&root).unwrap();
    let definition = json!({"id": "code", "extractor": "source-code-model", "inputs": {"language": "go"}});
    testing::extract(&testing::context(&root, definition).with_files(files), collect).unwrap()
}

fn entity<'a>(extraction: &'a Value, id: &str) -> &'a Value {
    extraction["entities"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == id)
        .unwrap_or_else(|| panic!("no {id}"))
}

fn linked(extraction: &Value, kind: &str, from: &str, to: &str) -> bool {
    extraction["relationships"]
        .as_array()
        .unwrap()
        .iter()
        .any(|r| r["kind"] == kind && r["from"] == from && r["to"] == to)
}

fn route(extraction: &Value, id: &str) -> (String, String) {
    let data = &entity(extraction, id)["data"];
    (
        data["route"].as_str().unwrap_or_default().to_owned(),
        data["httpMethod"].as_str().unwrap_or_default().to_owned(),
    )
}

const ORDERS: &str = "example.com/shop/orders";
const USERS: &str = "example.com/shop/users";

#[test]
fn the_shop_extracts_as_its_golden() {
    golden(&fixtures().join("go-shop.json"), &shop());
}

#[test]
fn packages_types_and_interfaces() {
    let shop = shop();
    assert_eq!(entity(&shop, &format!("go:T:{ORDERS}.Status"))["data"]["typeKind"], "enum");
    assert_eq!(entity(&shop, &format!("go:T:{ORDERS}.Store"))["data"]["typeKind"], "interface");
    assert_eq!(entity(&shop, &format!("go:T:{ORDERS}.Order"))["data"]["namespace"], "orders");
    assert_eq!(entity(&shop, &format!("go:T:{USERS}"))["data"]["typeKind"], "module");
    assert_eq!(entity(&shop, &format!("go:T:{USERS}.UserModel"))["data"]["base"], "gorm.Model");
    assert!(linked(
        &shop,
        "implements",
        &format!("go:T:{ORDERS}.sqlStore"),
        &format!("go:T:{ORDERS}.Store")
    ));
    assert!(linked(
        &shop,
        "holds",
        &format!("go:T:{ORDERS}.Service"),
        &format!("go:T:{ORDERS}.Store")
    ));
    assert!(linked(
        &shop,
        "holds",
        &format!("go:T:{ORDERS}.Service"),
        "go:T:example.com/shop/payments.Client"
    ));
    assert!(
        shop["entities"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| !e["id"].as_str().unwrap().contains("TestPlace"))
    );
}

#[test]
fn routes_follow_routers_into_the_functions_they_are_passed_to() {
    let shop = shop();
    assert_eq!(
        route(&shop, &format!("go:M:{USERS}.Login")),
        ("api/users/login".to_owned(), "POST".to_owned())
    );
    assert_eq!(
        route(&shop, &format!("go:M:{ORDERS}.Handler.Get")),
        ("api/orders/:id".to_owned(), "GET".to_owned())
    );
    assert_eq!(
        route(&shop, &format!("go:M:{ORDERS}.Handler.Place")),
        ("api/orders".to_owned(), "POST".to_owned())
    );
    assert_eq!(
        route(&shop, "go:M:example.com/shop/health.check"),
        ("healthz".to_owned(), "GET".to_owned())
    );
    assert_eq!(
        route(&shop, "go:M:example.com/shop/admin.handler.reports"),
        ("admin/reports".to_owned(), "GET".to_owned())
    );
    assert_eq!(
        route(&shop, "go:M:example.com/shop/admin.handler.daily"),
        ("admin/daily".to_owned(), "GET".to_owned())
    );
}

#[test]
fn middleware_runs_first_for_the_groups_made_after_it_and_calls_resolve_through_interfaces() {
    let shop = shop();
    let get = format!("go:M:{ORDERS}.Handler.Get");
    let auth = format!("go:M:{USERS}.AuthMiddleware");
    let first = shop["relationships"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "calls" && r["from"] == get.as_str() && r["to"] == auth.as_str())
        .expect("Get runs the middleware");
    assert_eq!(first["data"]["order"], 0);
    assert!(!linked(&shop, "calls", &format!("go:M:{USERS}.Login"), &auth));
    assert!(linked(&shop, "calls", &auth, &format!("go:M:{USERS}.FindOne")));
    let place = format!("go:M:{ORDERS}.Service.Place");
    assert!(linked(&shop, "calls", &get, &format!("go:M:{ORDERS}.Service.Get")));
    assert!(linked(&shop, "calls", &place, "go:M:example.com/shop/payments.Client.Charge"));
    assert!(linked(&shop, "calls", &place, &format!("go:M:{ORDERS}.Store.Save")));
    assert!(linked(&shop, "sets", &place, &format!("go:P:{ORDERS}.Order.Status")));
}

#[test]
fn statements_writes_and_requests_leave_the_process() {
    let shop = shop();
    assert_eq!(
        entity(&shop, &format!("go:M:{ORDERS}.sqlStore.Find:sql:1"))["data"]["tables"],
        json!(["orders"])
    );
    assert_eq!(
        entity(&shop, &format!("go:M:{ORDERS}.sqlStore.Save:sql:1"))["data"]["api"],
        "database/sql"
    );
    assert_eq!(entity(&shop, &format!("go:M:{USERS}.FindOne:sql:1"))["label"], "select user_models");
    assert!(linked(
        &shop,
        "persists",
        &format!("go:M:{USERS}.Save"),
        &format!("go:T:{USERS}.UserModel")
    ));
    assert_eq!(
        entity(&shop, "go:M:example.com/shop/admin.handler.reports:sql:1")["data"]["tables"],
        json!(["daily_totals"])
    );
    entity(
        &shop,
        "go:M:example.com/shop/payments.Client.Charge:external:http:POST https://payments.example.com/charges:0",
    );
    entity(
        &shop,
        "go:M:example.com/shop/health.check:external:http:GET https://status.example.com/ping:0",
    );
}

#[test]
fn a_function_passed_on_is_called_and_a_type_made_is_used() {
    let shop = shop();
    assert!(
        linked(
            &shop,
            "calls",
            "go:M:example.com/shop/health.init",
            "go:M:example.com/shop/health.diskFree"
        ),
        "a function stored as a value is called from where it is stored"
    );
    assert!(
        !linked(
            &shop,
            "calls",
            "go:M:example.com/shop/health.Register",
            "go:M:example.com/shop/health.check"
        ),
        "a handler registered on a router is the route's entry, not a call of the registering function"
    );
    assert!(
        linked(
            &shop,
            "uses",
            "go:T:example.com/shop/payments",
            "go:T:example.com/shop/payments.Client"
        ),
        "a composite literal of an own type uses it"
    );
}
