//! The extractor against `fixtures/python-shop`, a FastAPI and SQLModel shop: routers mounted under a settings
//! prefix, dependencies through `Annotated` aliases, a service whose attributes are typed by what `__init__`
//! assigns, SQLModel statements, `requests` and `httpx` calls, a background task and a Celery task. Regenerate the
//! golden extraction with `PROJECTIONS_UPDATE_GOLDEN=1 cargo test -p projections-extractor-source-code-model`.

use projections_extractor_sdk::repository_files;
use projections_extractor_sdk::testing::{self, golden};
use projections_extractor_source_code_model::collect;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").canonicalize().unwrap()
}

fn shop() -> Value {
    let root = fixtures().join("python-shop");
    let files = repository_files(&root).unwrap();
    let definition = json!({"id": "code", "extractor": "source-code-model", "inputs": {"language": "python"}});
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

fn order_of(extraction: &Value, from: &str, to: &str) -> u64 {
    extraction["relationships"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == "calls" && r["from"] == from && r["to"] == to)
        .unwrap_or_else(|| panic!("{from} doesn't call {to}"))["data"]["order"]
        .as_u64()
        .unwrap()
}

const READ: &str = "py:M:app.api.routes.orders.read_order";
const PLACE_ORDER: &str = "py:M:app.api.routes.orders.place_order";
const PLACE: &str = "py:M:app.services.orders.OrderService.place";

#[test]
fn the_shop_extracts_as_its_golden() {
    golden(&fixtures().join("python-shop.json"), &shop());
}

#[test]
fn modules_with_functions_and_classes_are_types_of_their_packages() {
    let shop = shop();
    assert_eq!(entity(&shop, "py:T:app.crud")["data"]["typeKind"], "module");
    assert_eq!(entity(&shop, "py:T:app.crud")["data"]["namespace"], "app");
    assert_eq!(entity(&shop, "py:T:app.models.Status")["data"]["typeKind"], "enum");
    assert_eq!(entity(&shop, "py:T:app.models.Order")["data"]["project"], "pyproject.toml");
    assert!(linked(&shop, "inherits", "py:T:app.models.Order", "py:T:app.models.OrderCreate"));
    assert!(linked(&shop, "holds", "py:T:app.models.User", "py:T:app.models.Order"));
    assert!(linked(
        &shop,
        "holds",
        "py:T:app.services.orders.OrderService",
        "py:T:app.clients.payments.PaymentClient"
    ));
    assert!(
        shop["entities"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| !e["id"].as_str().unwrap().contains("test_orders"))
    );
}

#[test]
fn routes_join_the_prefixes_of_every_router_that_mounts_them() {
    let shop = shop();
    let read = &entity(&shop, READ)["data"];
    assert_eq!(
        (read["entry"].as_str(), read["route"].as_str(), read["httpMethod"].as_str()),
        (Some("http"), Some("api/v1/orders/{id}"), Some("GET"))
    );
    assert_eq!(entity(&shop, PLACE_ORDER)["data"]["route"], "api/v1/orders");
    assert_eq!(entity(&shop, "py:M:app.tasks.purge")["data"]["entry"], "background");
}

#[test]
fn dependencies_run_before_the_action_and_calls_resolve_through_modules_and_attributes() {
    let shop = shop();
    assert_eq!(order_of(&shop, READ, "py:M:app.core.db.get_session"), 0);
    assert_eq!(order_of(&shop, READ, "py:M:app.api.deps.get_current_user"), 1);
    assert!(order_of(&shop, READ, "py:M:app.crud.get_order") > 1);
    assert!(linked(
        &shop,
        "calls",
        "py:M:app.api.deps.get_current_user",
        "py:M:app.core.db.get_session"
    ));
    assert!(linked(
        &shop,
        "calls",
        PLACE_ORDER,
        "py:M:app.services.orders.OrderService.__init__"
    ));
    assert!(linked(&shop, "calls", PLACE_ORDER, PLACE));
    assert!(linked(&shop, "calls", PLACE_ORDER, "py:M:app.clients.notify.notify_placed"));
    assert!(linked(&shop, "calls", PLACE, "py:M:app.clients.payments.PaymentClient.charge"));
    assert!(linked(&shop, "sets", PLACE, "py:P:app.models.Order.status"));
    assert!(linked(&shop, "persists", PLACE, "py:T:app.models.Order"));
}

#[test]
fn statements_and_requests_leave_the_process() {
    let shop = shop();
    let select = entity(&shop, "py:M:app.crud.get_order:sql:1");
    assert_eq!(select["label"], "select orders");
    assert_eq!(select["data"]["tables"], json!(["orders"]));
    assert_eq!(entity(&shop, "py:M:app.api.deps.get_current_user:sql:1")["label"], "get user");
    assert_eq!(entity(&shop, &format!("{PLACE}:sql:1"))["data"]["tables"], json!(["order_counts"]));
    assert_eq!(entity(&shop, "py:M:app.tasks.purge:sql:1")["label"], "delete orders");
    entity(
        &shop,
        "py:M:app.clients.payments.PaymentClient.charge:external:http:POST https://payments.example.com/charges:0",
    );
    entity(
        &shop,
        "py:M:app.clients.notify.notify_placed:external:http:POST https://notify.example.com/events:0",
    );
}
