//! The extractor against `fixtures/kotlin-shop`, the Java shop written in Kotlin: a controller whose route prefix is a
//! companion object's constant, a data class, a top-level function, a `RestTemplate` built without a declared type,
//! and a Java class the Kotlin code calls. Regenerate the golden extraction with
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
    let root = fixtures().join("kotlin-shop");
    let files = repository_files(&root).unwrap();
    let definition = json!({"id": "code", "extractor": "source-code-model", "inputs": {"language": "kotlin"}});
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

const PLACE: &str = "jvm:M:shop.service.DefaultOrderService.place(Order)";

#[test]
fn the_shop_extracts_as_its_golden() {
    golden(&fixtures().join("kotlin-shop.json"), &shop());
}

#[test]
fn classes_data_classes_and_top_level_functions_are_types() {
    let shop = shop();
    assert_eq!(entity(&shop, "jvm:T:shop.domain.Order")["data"]["typeKind"], "record");
    assert_eq!(entity(&shop, "jvm:T:shop.domain.Status")["data"]["typeKind"], "enum");
    assert_eq!(entity(&shop, "jvm:T:shop.service.CustomersKt")["data"]["typeKind"], "module");
    assert_eq!(entity(&shop, "jvm:P:shop.domain.Order.status")["data"]["memberKind"], "property");
    assert_eq!(
        entity(&shop, "jvm:T:shop.web.OrderController")["data"]["project"],
        "build.gradle.kts"
    );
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
}

#[test]
fn calls_resolve_through_properties_top_level_functions_and_into_java() {
    let shop = shop();
    assert!(linked(
        &shop,
        "calls",
        "jvm:M:shop.web.OrderController.place(Order)",
        "jvm:M:shop.service.OrderService.place(Order)"
    ));
    assert!(linked(&shop, "calls", PLACE, "jvm:M:shop.service.CustomersKt.normalize(String)"));
    assert!(linked(&shop, "calls", PLACE, "jvm:M:shop.client.PaymentClient.charge(Long)"));
    assert!(linked(&shop, "calls", PLACE, "jvm:M:shop.audit.LegacyAudit.record(String)"));
    assert!(linked(&shop, "sets", PLACE, "jvm:P:shop.domain.Order.status"));
}

#[test]
fn spring_actions_requests_statements_and_writes_are_read_from_kotlin() {
    let shop = shop();
    let get = &entity(&shop, "jvm:M:shop.web.OrderController.get(Long)")["data"];
    assert_eq!(
        (get["entry"].as_str(), get["route"].as_str(), get["httpMethod"].as_str()),
        (Some("http"), Some("api/orders/{id}"), Some("GET"))
    );
    assert_eq!(
        entity(&shop, "jvm:M:shop.web.OrderController.place(Order)")["data"]["route"],
        "api/orders"
    );
    assert_eq!(entity(&shop, "jvm:M:shop.jobs.Cleanup.purge()")["data"]["entry"], "background");
    let charge = "jvm:M:shop.client.PaymentClient.charge(Long)";
    entity(
        &shop,
        &format!("{charge}:external:http:POST https://payments.example.com/charges:0"),
    );
    assert_eq!(entity(&shop, &format!("{PLACE}:sql:1"))["data"]["tables"], json!(["order_counts"]));
    assert_eq!(
        entity(&shop, "jvm:M:shop.data.OrderRepository.findByCustomer(String):sql:1")["data"]["api"],
        "jpa"
    );
    assert!(linked(&shop, "persists", PLACE, "jvm:T:shop.domain.Order"));
    assert!(linked(
        &shop,
        "persists",
        "jvm:M:shop.jobs.Cleanup.purge()",
        "jvm:T:shop.domain.Order"
    ));
}

fn ktor() -> Value {
    let root = fixtures().join("kotlin-ktor");
    let files = repository_files(&root).unwrap();
    let definition = json!({"id": "code", "extractor": "source-code-model", "inputs": {"language": "kotlin"}});
    testing::extract(&testing::context(&root, definition).with_files(files), collect).unwrap()
}

/// The members the fixture's `app` package has, for a failure to name what was read instead.
fn members_of_app(extraction: &Value) -> Vec<&str> {
    extraction["entities"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["id"].as_str())
        .filter(|id| id.starts_with("jvm:M:app."))
        .collect()
}

#[test]
fn ktor_handlers_are_web_actions_at_their_full_paths_calling_what_their_functions_inject() {
    let ktor = ktor();
    assert!(
        members_of_app(&ktor).iter().any(|id| id.contains("GET /api/v1/sessions")),
        "members read: {:#?}",
        members_of_app(&ktor)
    );
    let messages = "jvm:M:app.MessageRoutesKt.GET /api/v1/sessions/{sessionId}/messages()";
    let get = &entity(&ktor, messages)["data"];
    assert_eq!(
        (get["entry"].as_str(), get["route"].as_str(), get["httpMethod"].as_str()),
        (Some("http"), Some("api/v1/sessions/{sessionId}/messages"), Some("GET"))
    );
    assert!(get["sourceHash"].is_string(), "a handler's code is its own");
    assert!(linked(
        &ktor,
        "calls",
        messages,
        "jvm:M:app.MessageRepository.findBySession(String)"
    ));
    let delete = "jvm:M:app.MessageRoutesKt.DELETE /api/v1/messages()";
    assert_eq!(entity(&ktor, delete)["data"]["route"], "api/v1/messages");
    assert!(linked(&ktor, "calls", delete, "jvm:M:app.MessageRepository.deleteAll()"));
    assert_eq!(entity(&ktor, "jvm:M:app.RoutingKt.GET /health()")["data"]["route"], "health");
    assert!(
        !linked(
            &ktor,
            "calls",
            "jvm:M:app.MessageRoutesKt.messageRoutes(Route)",
            "jvm:M:app.MessageRepository.deleteAll()"
        ),
        "the function registering a handler doesn't run its code"
    );
}

#[test]
fn exposed_statements_on_table_objects_name_their_tables() {
    let ktor = ktor();
    let delete = &entity(&ktor, "jvm:M:app.MessageRepository.deleteAll():sql:1");
    assert_eq!(
        (delete["label"].as_str(), delete["data"]["api"].as_str(), &delete["data"]["tables"]),
        (Some("delete messages"), Some("exposed"), &json!(["messages"]))
    );
    assert_eq!(
        entity(&ktor, "jvm:M:app.MessageRepository.findBySession(String):sql:1")["label"],
        "select messages"
    );
    assert_eq!(
        entity(&ktor, "jvm:M:app.MessageRepository.saveDraft(String):sql:1")["label"],
        "insert Drafts",
        "a table named by no argument is named by its object"
    );
}
