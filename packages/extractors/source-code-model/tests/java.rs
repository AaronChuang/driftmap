//! The extractor against `fixtures/java-shop`, a small Spring shop: a controller with a constant route prefix, a
//! service behind an interface, a Spring Data repository with a `@Query`, a `RestTemplate` client, `JdbcTemplate`, an
//! enum, a record and a scheduled job, and a test the model leaves out. Regenerate the golden extraction with
//! `PROJECTIONS_UPDATE_GOLDEN=1 cargo test -p projections-extractor-source-code-model`.

use projections_extractor_sdk::repository_files;
use projections_extractor_sdk::testing::{self, golden};
use projections_extractor_source_code_model::collect;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").canonicalize().unwrap()
}

fn shop() -> Value {
    let root = fixtures().join("java-shop");
    let files = repository_files(&root).unwrap();
    let definition = json!({"id": "code", "extractor": "source-code-model", "inputs": {"language": "java"}});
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

#[test]
fn the_shop_extracts_as_its_golden() {
    golden(&fixtures().join("java-shop.json"), &shop());
}

#[test]
fn types_and_members_are_named_by_their_qualified_names() {
    let shop = shop();
    let service = entity(&shop, "jvm:T:shop.service.DefaultOrderService");
    assert_eq!(service["data"]["typeKind"], "class");
    assert_eq!(service["data"]["namespace"], "shop.service");
    assert_eq!(service["data"]["project"], "pom.xml");
    let place = entity(&shop, "jvm:M:shop.service.DefaultOrderService.place(Order)");
    assert_eq!(place["data"]["memberKind"], "method");
    assert!(place["data"]["sourceHash"].is_string());
    assert_eq!(entity(&shop, "jvm:T:shop.domain.OrderLine")["data"]["typeKind"], "record");
    assert!(
        shop["entities"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| !e["id"].as_str().unwrap().contains("OrderServiceTest")),
        "tests are left out"
    );
}

#[test]
fn heritage_and_composition_link_own_types() {
    let shop = shop();
    assert!(linked(
        &shop,
        "implements",
        "jvm:T:shop.service.DefaultOrderService",
        "jvm:T:shop.service.OrderService"
    ));
    assert!(linked(
        &shop,
        "holds",
        "jvm:T:shop.service.DefaultOrderService",
        "jvm:T:shop.data.OrderRepository"
    ));
    assert!(linked(&shop, "holds", "jvm:T:shop.domain.Order", "jvm:T:shop.domain.OrderLine"));
    assert!(linked(&shop, "uses", "jvm:T:shop.web.OrderController", "jvm:T:shop.domain.Order"));
    assert_eq!(
        entity(&shop, "jvm:T:shop.data.OrderRepository")["data"]["interfaces"],
        json!(["JpaRepository<Order, Long>"])
    );
}

#[test]
fn calls_follow_declared_types_through_fields_locals_and_returns() {
    let shop = shop();
    let place = "jvm:M:shop.service.DefaultOrderService.place(Order)";
    assert!(linked(
        &shop,
        "calls",
        "jvm:M:shop.web.OrderController.place(Order)",
        "jvm:M:shop.service.OrderService.place(Order)"
    ));
    assert!(linked(&shop, "calls", place, "jvm:M:shop.client.PaymentClient.charge(long)"));
    assert!(linked(&shop, "reads", place, "jvm:P:shop.service.DefaultOrderService.payments"));
    assert!(linked(&shop, "writes", place, "jvm:P:shop.service.DefaultOrderService.last"));
    assert!(linked(&shop, "sets", place, "jvm:P:shop.domain.Order.status"));
}

#[test]
fn spring_actions_and_listeners_are_entries() {
    let shop = shop();
    let get = &entity(&shop, "jvm:M:shop.web.OrderController.get(long)")["data"];
    assert_eq!(
        (get["entry"].as_str(), get["route"].as_str(), get["httpMethod"].as_str()),
        (Some("http"), Some("api/orders/{id}"), Some("GET"))
    );
    let search = &entity(&shop, "jvm:M:shop.web.OrderController.search(String)")["data"];
    assert_eq!(
        (search["route"].as_str(), search["httpMethod"].as_str()),
        (Some("api/orders/search"), Some("GET"))
    );
    assert_eq!(
        entity(&shop, "jvm:M:shop.web.OrderController.place(Order)")["data"]["route"],
        "api/orders"
    );
    assert_eq!(entity(&shop, "jvm:M:shop.jobs.Cleanup.purge()")["data"]["entry"], "background");
}

#[test]
fn requests_statements_and_entity_writes_leave_the_process() {
    let shop = shop();
    let place = "jvm:M:shop.service.DefaultOrderService.place(Order)";
    let charge = "jvm:M:shop.client.PaymentClient.charge(long)";
    let request = entity(
        &shop,
        &format!("{charge}:external:http:POST https://payments.example.com/charges:0"),
    );
    assert_eq!(request["data"]["method"], "POST");
    assert!(linked(&shop, "contacts", charge, request["id"].as_str().unwrap()));
    let update = entity(&shop, &format!("{place}:sql:1"));
    assert_eq!(update["data"]["api"], "jdbc");
    assert_eq!(update["data"]["tables"], json!(["order_counts"]));
    let query = entity(&shop, "jvm:M:shop.data.OrderRepository.findByCustomer(String):sql:1");
    assert_eq!(query["data"]["api"], "jpa");
    assert!(linked(&shop, "persists", place, "jvm:T:shop.domain.Order"));
    assert!(linked(
        &shop,
        "persists",
        "jvm:M:shop.jobs.Cleanup.purge()",
        "jvm:T:shop.domain.Order"
    ));
}
