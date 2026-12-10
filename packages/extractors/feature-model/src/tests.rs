use super::compact::{short_id, strip_line};
use super::finish::{counterpart, languages};
use super::requests::{address_path, is_relative, route_match, segments};
use super::*;

#[test]
fn line_numbers_are_dropped() {
    let mut data = json!({"order": 2, "line": 40});
    strip_line(&mut data);
    assert_eq!(data, json!({"order": 2}));
}

#[test]
fn an_interface_member_maps_onto_its_implementation() {
    assert_eq!(
        counterpart(
            "code:M:App.INotifier.SendAsync(System.String)",
            "code:T:App.INotifier",
            "code:T:App.MailNotifier"
        )
        .as_deref(),
        Some("code:M:App.MailNotifier.SendAsync(System.String)")
    );
    assert_eq!(
        counterpart("code:M:App.Other.Run", "code:T:App.INotifier", "code:T:App.MailNotifier"),
        None
    );
}

#[test]
fn language_groups_expand_into_prefixed_parts() {
    let parts = upstream(&json!({"dotnet": {"projects": ["Web/Web.csproj"], "runtime": "osx-arm64"}, "unknown": {"x": 1}}));
    assert_eq!(
        parts,
        vec![(
            "dotnet-code-1".to_owned(),
            json!({"extractor": "dotnet-code-model", "inputs": {"project": "Web/Web.csproj", "runtime": "osx-arm64"}})
        )]
    );
    assert_eq!(
        languages(&[json!({"name": "dotnet-code-1"}), json!({"name": "dotnet-schema-1"})]),
        ["dotnet"]
    );
}

#[test]
fn a_route_matches_the_end_of_an_address() {
    let route = |text: &str| segments(text);
    let path = |text: &str| segments(address_path(text));
    assert_eq!(
        route_match(&route("api/auth/sso"), &path("https://host.test/iam/api/auth/sso?x=1"), false),
        Some(true)
    );
    assert_eq!(
        route_match(&route("api/items/{id}"), &path("/api/items/{id}"), false),
        Some(true),
        "a parameter matches any segment"
    );
    assert_eq!(
        route_match(&route("api/onboarding/config"), &path("{this.baseUrl}/config"), false),
        Some(false),
        "a leading unknown part"
    );
    assert_eq!(
        route_match(&route("api/onboarding/config"), &path("api/onboarding/checkin"), true),
        None
    );
    assert_eq!(
        route_match(&route("api/{id}"), &path("{base}/{id}"), false),
        None,
        "no literal segment matched"
    );
    assert_eq!(
        route_match(&route("api/auth/sso"), &path("/auth/sso"), false),
        None,
        "the address is shorter than the route"
    );
    assert_eq!(
        route_match(&route("portal/api/attachment"), &path("api/attachment"), true),
        Some(false),
        "a relative address leaves out the path the page is served at"
    );
    assert!(
        is_relative("api/attachment") && !is_relative("/api/attachment") && !is_relative("https://host/api") && !is_relative("{base}/api")
    );
}

#[test]
fn joining_replaces_stubs_maps_columns_resolves_interfaces_and_marks_entries() {
    let mut model = Model::default();
    model.code(
        &json!({"entities": [
            {"id": "code:T:Web.HomeController", "kind": "type", "label": "HomeController", "data": {"base": "Microsoft.AspNetCore.Mvc.ControllerBase"}},
            {"id": "code:M:Web.HomeController.Save", "kind": "member", "label": "Save", "data": {"memberKind": "method", "accessibility": "Public", "route": "api/home/save", "httpMethod": "POST"}},
            {"id": "code:T:Lib.IStore", "kind": "type", "label": "IStore", "data": {"stub": true}},
            {"id": "code:M:Lib.IStore.Put", "kind": "member", "label": "Put", "data": {"stub": true}},
        ], "relationships": [
            {"id": "c1", "kind": "contains", "from": "code:T:Web.HomeController", "to": "code:M:Web.HomeController.Save"},
            {"id": "c2", "kind": "contains", "from": "code:T:Lib.IStore", "to": "code:M:Lib.IStore.Put"},
            {"id": "k1", "kind": "calls", "from": "code:M:Web.HomeController.Save", "to": "code:M:Lib.IStore.Put"},
            {"id": "r1", "kind": "reads", "from": "code:M:Web.HomeController.Save", "to": "code:M:Lib.IStore.Put"},
        ]}),
        "Web/Web.csproj",
    );
    model.code(
        &json!({"entities": [
            {"id": "code:T:Lib.IStore", "kind": "type", "label": "IStore", "data": {}},
            {"id": "code:M:Lib.IStore.Put", "kind": "member", "label": "Put", "data": {"memberKind": "method"}},
            {"id": "code:T:Lib.Store", "kind": "type", "label": "Store", "data": {}},
            {"id": "code:M:Lib.Store.Put", "kind": "member", "label": "Put", "data": {"memberKind": "method"}},
            {"id": "code:P:Lib.Row.Name", "kind": "member", "label": "Name", "data": {"memberKind": "property"}},
            {"id": "code:M:Lib.Store.Idle", "kind": "member", "label": "Idle", "data": {"memberKind": "method"}},
        ], "relationships": [
            {"id": "c3", "kind": "contains", "from": "code:T:Lib.IStore", "to": "code:M:Lib.IStore.Put"},
            {"id": "c4", "kind": "contains", "from": "code:T:Lib.Store", "to": "code:M:Lib.Store.Idle"},
        ]}),
        "Lib/Lib.csproj",
    );
    model.schema(
        &json!({"entities": [
            {"id": "table:[null,\"rows\"]", "kind": "table", "label": "rows", "data": {}},
            {"id": "table:[null,\"rows\"]:column:\"name\"", "kind": "column", "label": "name", "data": {"properties": ["code:P:Lib.Row.Name"]}},
            {"id": "table:[null,\"rows\"]:column:\"id\"", "kind": "column", "label": "id", "data": {}},
            {"id": "table:[null,\"rows\"]:key:\"pk\"", "kind": "primary-key", "label": "pk", "data": {}},
            {"id": "table:[null,\"rows\"]:index:\"ix\"", "kind": "index", "label": "ix", "data": {}},
        ], "relationships": [
            {"id": "k", "kind": "key-column", "from": "table:[null,\"rows\"]:key:\"pk\"", "to": "table:[null,\"rows\"]:column:\"id\""},
        ]}),
        Some("RowsContext"),
    );
    model.services(
        &json!({"entities": [
            {"id": "s", "kind": "service", "data": {"type": "Lib:Lib.IStore"}},
            {"id": "g", "kind": "registration", "data": {"lifetime": "Scoped"}},
            {"id": "i", "kind": "implementation", "data": {"type": "Lib:Lib.Store"}},
        ], "relationships": [
            {"id": "x", "kind": "registration", "from": "s", "to": "g"},
            {"id": "y", "kind": "implements", "from": "g", "to": "i"},
        ]}),
        "Web/Web.csproj",
    );
    let joined = model.finish(vec![]);
    let entities = joined["entities"].as_array().unwrap();
    let short = |symbol: &str| short_id("e", symbol);
    let entity = |symbol: &str| entities.iter().find(|entity| entity["id"] == short(symbol)).cloned();
    let edge = |kind: &str, from: &str, to: &str| {
        joined["relationships"]
            .as_array()
            .unwrap()
            .iter()
            .any(|edge| edge["kind"] == kind && edge["from"] == short(from) && edge["to"] == short(to))
    };
    assert_eq!(
        entity("code:T:Lib.IStore").unwrap()["data"]["project"],
        "Lib/Lib.csproj",
        "a stub gives way to its own project's entity"
    );
    assert!(
        entity("table:[null,\"rows\"]:index:\"ix\"").is_none(),
        "only tables and columns join"
    );
    assert_eq!(
        entity("table:[null,\"rows\"]:column:\"id\"").map(|column| column["data"]["primaryKey"].clone()),
        Some(json!(true)),
        "a key column says so"
    );
    assert!(entity("table:[null,\"rows\"]:column:\"name\"").unwrap()["data"]["primaryKey"].is_null());
    assert!(entity("code:P:Lib.Row.Name").is_some(), "a member mapped to a column is on a flow");
    assert!(
        entity("code:M:Lib.Store.Idle").is_some(),
        "a member on no flow is kept while the model is small"
    );
    assert_eq!(joined["metadata"]["pruned"], 0);
    assert!(
        short("code:T:Lib.IStore").starts_with('e') && short("code:T:Lib.IStore").len() == 17,
        "IDs are short"
    );
    assert!(edge("maps", "code:P:Lib.Row.Name", "table:[null,\"rows\"]:column:\"name\""));
    assert!(edge("resolves", "code:T:Lib.IStore", "code:T:Lib.Store"));
    assert!(edge("dispatches", "code:M:Lib.IStore.Put", "code:M:Lib.Store.Put"));
    assert_eq!(
        entity("code:M:Web.HomeController.Save").unwrap()["data"]["reads"],
        json!([short("code:M:Lib.IStore.Put")]),
        "what a member reads is in its data"
    );
    assert!(
        !joined["relationships"]
            .as_array()
            .unwrap()
            .iter()
            .any(|edge| edge["kind"] == "reads")
    );
    assert_eq!(entity("code:M:Web.HomeController.Save").unwrap()["data"]["entry"], "http");
}

#[test]
fn a_request_from_the_page_is_linked_to_the_action_its_address_reaches() {
    let mut model = Model::default();
    model.code(
        &json!({"entities": [
            {"id": "code:T:Web.AuthController", "kind": "type", "label": "AuthController", "data": {}},
            {"id": "code:M:Web.AuthController.Sso", "kind": "member", "label": "Sso", "data": {"memberKind": "method", "route": "api/auth/sso", "httpMethod": "POST"}},
            {"id": "code:M:Web.AuthController.Session", "kind": "member", "label": "Session", "data": {"memberKind": "method", "route": "api/auth/session", "httpMethod": "GET"}},
        ], "relationships": [
            {"id": "c1", "kind": "contains", "from": "code:T:Web.AuthController", "to": "code:M:Web.AuthController.Sso"},
            {"id": "c2", "kind": "contains", "from": "code:T:Web.AuthController", "to": "code:M:Web.AuthController.Session"},
        ]}),
        "Web/Web.csproj",
    );
    let external = "ts:M:src/site.ts#login:external:http:POST https://host.test/iam/api/auth/sso:0";
    model.code(
        &json!({"entities": [
            {"id": "ts:T:src/site.ts", "kind": "type", "label": "site", "data": {}},
            {"id": "ts:M:src/site.ts#login", "kind": "member", "label": "login", "data": {"memberKind": "method"}},
            {"id": external, "kind": "external", "label": "POST …", "data": {"category": "http", "method": "POST", "target": "https://host.test/iam/api/auth/sso"}},
        ], "relationships": [
            {"id": "c3", "kind": "contains", "from": "ts:T:src/site.ts", "to": "ts:M:src/site.ts#login"},
            {"id": "k1", "kind": "contacts", "from": "ts:M:src/site.ts#login", "to": external},
        ]}),
        "src/tsconfig.app.json",
    );
    let joined = model.finish(vec![]);
    let requests: Vec<&Value> = joined["relationships"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|edge| edge["kind"] == "requests")
        .collect();
    assert_eq!(requests.len(), 1, "only the action with the same method and route: {requests:?}");
    assert_eq!(requests[0]["from"], short_id("e", "ts:M:src/site.ts#login"));
    assert_eq!(requests[0]["to"], short_id("e", "code:M:Web.AuthController.Sso"));
    assert_eq!(
        requests[0]["data"]["external"],
        short_id("e", external),
        "the request it is made by, by its short ID"
    );
}
