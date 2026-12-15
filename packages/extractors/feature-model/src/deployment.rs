//! The services a repository deploys, from its Compose files and Kubernetes manifests: each service with the folder it
//! is built from, and which services it connects to, by the addresses its environment names (`BRAIN_GRPC_ADDR=brain:9091`)
//! and the services it waits for. A renderer places each project under the service built from the folder holding it.

mod address;
mod compose;
mod kubernetes;

use super::Model;
use projections_extractor_sdk::{Context, parse_yaml_documents};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// The largest deployment file read; a larger YAML file is generated data, not a deployment.
const MAX_FILE_BYTES: usize = 1024 * 1024;

/// Folders whose YAML is never a deployment of this repository: installed packages and build output.
const SKIPPED: [&str; 6] = ["node_modules/", "vendor/", "dist/", "build/", "target/", ".git/"];

/// A service, from a Compose file or a Kubernetes workload.
#[derive(Default)]
pub(crate) struct Service {
    pub(crate) source: BTreeSet<&'static str>,
    pub(crate) files: BTreeSet<String>,
    /// The folder it is built from, relative to the repository's root; none for an image built elsewhere.
    pub(crate) directory: Option<String>,
    pub(crate) image: Option<String>,
    pub(crate) ports: BTreeSet<String>,
    /// Its environment, by variable.
    pub(crate) environment: BTreeMap<String, String>,
    /// The services it waits for.
    pub(crate) depends: BTreeSet<String>,
    /// Other names other services reach it by: a Compose container name or hostname, a Kubernetes Service.
    pub(crate) aliases: BTreeSet<String>,
}

/// The services of one revision, by name.
#[derive(Default)]
pub(crate) struct Services(pub(crate) BTreeMap<String, Service>);

impl Services {
    pub(crate) fn named(&mut self, name: &str) -> &mut Service {
        self.0.entry(name.to_owned()).or_default()
    }
}

/// Whether a file of the repository may hold a deployment: YAML outside installed packages and build output.
fn is_candidate(file: &str) -> bool {
    (file.ends_with(".yml") || file.ends_with(".yaml"))
        && !SKIPPED
            .iter()
            .any(|skipped| file.starts_with(skipped) || file.contains(&format!("/{skipped}")))
}

/// Reads the repository's deployments into `model`: a `service` entity for each service, and a `connects` relationship
/// for each service another reaches. A file that isn't valid YAML (a Helm template, say) is passed over.
pub(crate) fn add(cx: &Context, model: &mut Model) -> usize {
    let Ok(files) = cx.files() else {
        return 0;
    };
    let mut services = Services::default();
    let mut configs = BTreeMap::new();
    let mut workloads = Vec::new();
    for file in files.iter().filter(|file| is_candidate(file)) {
        let Ok(bytes) = cx.read_bytes(file, MAX_FILE_BYTES) else {
            continue;
        };
        let Ok(text) = String::from_utf8(bytes) else {
            continue;
        };
        let Ok(documents) = parse_yaml_documents(&text, file) else {
            continue;
        };
        if compose::is_compose(file) {
            for document in &documents {
                compose::read(document, file, &mut services);
            }
        } else {
            for document in documents {
                kubernetes::collect(document, file, &mut configs, &mut workloads);
            }
        }
    }
    kubernetes::read(workloads, &configs, files, &mut services);
    emit(&services, model);
    services.0.len()
}

/// The services and the connections between them, as entities and relationships.
fn emit(services: &Services, model: &mut Model) {
    let names = address::Names::of(services);
    for (name, service) in &services.0 {
        let mut data = json!({
            "name": name,
            "source": service.source.iter().copied().collect::<Vec<_>>(),
        });
        if let Some(directory) = &service.directory {
            data["directory"] = json!(directory);
        }
        if let Some(image) = &service.image {
            data["image"] = json!(image);
        }
        if !service.ports.is_empty() {
            data["ports"] = json!(service.ports);
        }
        let evidence: Vec<Value> = service
            .files
            .iter()
            .map(|file| json!({"kind": "declaration", "source": file}))
            .collect();
        model.entity(json!({"id": id(name), "kind": "service", "label": name, "data": data, "evidence": evidence}));
    }
    for (from, connections) in address::connections(services, &names) {
        for (to, connection) in connections {
            model.link(
                "connects",
                &id(&from),
                &id(&to),
                json!({"protocols": connection.protocols, "via": connection.via}),
            );
        }
    }
}

fn id(name: &str) -> String {
    format!("service:{name}")
}

/// A path joined to the folder of `file`, with `.` and `..` resolved; `None` where it leaves the repository.
pub(crate) fn beside(file: &str, path: &str) -> Option<String> {
    let mut parts: Vec<&str> = file.split('/').collect();
    parts.pop();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

#[cfg(test)]
mod tests;
