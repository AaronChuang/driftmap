use super::address::{Names, addresses, connections};
use super::{Services, beside, compose, is_candidate, kubernetes};
use projections_extractor_sdk::parse_yaml_documents;
use std::collections::BTreeMap;

fn compose_services(source: &str, file: &str) -> Services {
    let mut services = Services::default();
    for document in parse_yaml_documents(source, file).unwrap() {
        compose::read(&document, file, &mut services);
    }
    services
}

const COMPOSE: &str = r#"
x-logging: &logging
  driver: json-file
services:
  gateway:
    build: {context: ., dockerfile: services/gateway/Dockerfile}
    ports: ["8080:8080", "9090:9090"]
    logging: *logging
    environment:
      BRAIN_GRPC_ADDR: brain:9091
      JDBC_URL: jdbc:postgresql://postgres:5432/app
      REDIS_URL: redis://redis:6379
    depends_on: [postgres]
  brain:
    build: ./services/brain
    environment:
      - GATEWAY_HTTP_URL=http://gateway:8080
      - EMBEDDING_BASE_URL=${EMBEDDING_BASE_URL:-http://ollama:11434}
  frontend:
    build: {context: ./frontend, dockerfile: Dockerfile}
    depends_on: {gateway: {condition: service_healthy}}
  postgres:
    image: pgvector/pgvector:pg16
  redis:
    image: redis:7
    container_name: app-redis
"#;

#[test]
fn compose_services_are_built_from_their_dockerfile_folder() {
    let services = compose_services(COMPOSE, "docker-compose.yml");
    let directory = |name: &str| services.0[name].directory.clone();
    assert_eq!(directory("gateway").as_deref(), Some("services/gateway"));
    assert_eq!(directory("brain").as_deref(), Some("services/brain"));
    assert_eq!(directory("frontend").as_deref(), Some("frontend"));
    assert_eq!(directory("postgres"), None);
    assert!(services.0["gateway"].ports.contains("9090"));
    assert!(services.0["redis"].aliases.contains("app-redis"));
}

#[test]
fn connections_name_their_protocol_and_the_variable_that_says_so() {
    let services = compose_services(COMPOSE, "docker-compose.yml");
    let all = connections(&services, &Names::of(&services));
    let protocols = |from: &str, to: &str| all[from][to].protocols.iter().cloned().collect::<Vec<_>>();
    assert_eq!(protocols("gateway", "brain"), ["grpc"]);
    assert_eq!(protocols("gateway", "postgres"), ["postgresql"]);
    assert_eq!(protocols("gateway", "redis"), ["redis"]);
    assert_eq!(protocols("brain", "gateway"), ["http"]);
    assert_eq!(protocols("frontend", "gateway"), Vec::<String>::new());
    assert!(all["gateway"]["postgres"].via.contains("depends_on"));
    assert!(all["gateway"]["postgres"].via.contains("JDBC_URL"));
    // An address naming no service of the repository (ollama) connects to nothing.
    assert_eq!(all["brain"].len(), 1);
}

#[test]
fn addresses_are_found_in_urls_host_ports_and_defaults() {
    let hosts = |value: &str| addresses(value).into_iter().map(|(_, host)| host).collect::<Vec<_>>();
    assert_eq!(hosts("postgresql://user:secret@db:5432/app?ssl=true"), ["db"]);
    assert_eq!(hosts("${API:-http://api:8080/v1}"), ["api"]);
    assert_eq!(hosts("a:1,b:2"), ["a", "b"]);
    assert!(hosts("08:00 /tmp/x:1 plain").is_empty());
}

const MANIFESTS: &str = r#"
apiVersion: v1
kind: ConfigMap
metadata: {name: shop-config}
data:
  CATALOG_GRPC: catalog.shop.svc.cluster.local:50051
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: orders}
spec:
  template:
    metadata: {labels: {app: orders}}
    spec:
      containers:
        - image: ghcr.io/acme/shop-orders:1.2
          ports: [{containerPort: 8080}]
          envFrom: [{configMapRef: {name: shop-config}}]
          env:
            - name: CACHE
              value: redis://cache:6379
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: catalog-v2}
spec:
  template:
    metadata: {labels: {app: catalog}}
    spec:
      containers: [{image: shop-catalog}]
---
apiVersion: v1
kind: Service
metadata: {name: catalog}
spec: {selector: {app: catalog}}
"#;

#[test]
fn kubernetes_workloads_reach_each_other_through_their_services() {
    let mut configs = BTreeMap::new();
    let mut resources = Vec::new();
    for document in parse_yaml_documents(MANIFESTS, "k8s/shop.yaml").unwrap() {
        kubernetes::collect(document, "k8s/shop.yaml", &mut configs, &mut resources);
    }
    let files = ["src/orders/Dockerfile".to_owned(), "src/catalog/Dockerfile".to_owned()];
    let mut services = Services::default();
    kubernetes::read(resources, &configs, &files, &mut services);
    assert_eq!(services.0["orders"].directory.as_deref(), Some("src/orders"));
    assert_eq!(services.0["catalog-v2"].directory.as_deref(), Some("src/catalog"));
    assert!(services.0["catalog-v2"].aliases.contains("catalog"));
    let all = connections(&services, &Names::of(&services));
    assert_eq!(all["orders"]["catalog-v2"].protocols.iter().collect::<Vec<_>>(), ["grpc"]);
    assert!(all["orders"]["catalog-v2"].via.contains("CATALOG_GRPC"));
}

#[test]
fn paths_resolve_beside_the_file_and_stay_in_the_repository() {
    assert_eq!(beside("deploy/compose.yml", "../api/Dockerfile").as_deref(), Some("api/Dockerfile"));
    assert_eq!(beside("compose.yml", "../x"), None);
    assert!(is_candidate("deploy/k8s/app.yaml"));
    assert!(!is_candidate("frontend/node_modules/x/compose.yml"));
    assert!(compose::is_compose("docker-compose.ci.yml"));
    assert!(!compose::is_compose("k8s/deployment.yaml"));
}
