//! Kubernetes manifests: each workload as a service, with the environment its containers get (ConfigMap references
//! resolved), and each Service resource as another name for the workloads it selects.

use super::compose::scalar;
use super::{Service, Services};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// The kinds that run containers.
const WORKLOADS: [&str; 7] = ["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob", "Pod"];

/// A ConfigMap's data, by name.
pub(crate) type Configs = BTreeMap<String, Map<String, Value>>;

/// Sorts one manifest document: ConfigMaps into `configs`, workloads and Service resources into `resources` (with the
/// file holding them), read once every ConfigMap is known. A `List` is sorted item by item.
pub(crate) fn collect(document: Value, file: &str, configs: &mut Configs, resources: &mut Vec<(Value, String)>) {
    let kind = document["kind"].as_str().unwrap_or_default().to_owned();
    match kind.as_str() {
        "List" => {
            for item in document["items"].as_array().cloned().unwrap_or_default() {
                collect(item, file, configs, resources);
            }
        }
        "ConfigMap" => {
            if let (Some(name), Some(data)) = (document["metadata"]["name"].as_str(), document["data"].as_object()) {
                configs.insert(name.to_owned(), data.clone());
            }
        }
        kind if kind == "Service" || WORKLOADS.contains(&kind) => resources.push((document, file.to_owned())),
        _ => {}
    }
}

/// Adds the workloads to `services`, then each Service resource's name to the workloads its selector picks.
/// `files` is the repository's, to find the folder a workload's image is built from.
pub(crate) fn read(resources: Vec<(Value, String)>, configs: &Configs, files: &[String], services: &mut Services) {
    let folders = image_folders(files);
    let mut labels: Vec<(String, Map<String, Value>)> = Vec::new();
    let (selectors, workloads): (Vec<_>, Vec<_>) = resources.into_iter().partition(|(document, _)| document["kind"] == "Service");
    for (document, file) in workloads {
        let Some(name) = document["metadata"]["name"].as_str() else {
            continue;
        };
        let template = pod_template(&document);
        let service = services.named(name);
        service.source.insert("kubernetes");
        service.files.insert(file);
        for container in template["spec"]["containers"].as_array().into_iter().flatten() {
            add_container(service, container, configs);
        }
        if service.directory.is_none() {
            service.directory = folder_of(name, service.image.as_deref(), &folders);
        }
        labels.push((
            name.to_owned(),
            template["metadata"]["labels"].as_object().cloned().unwrap_or_default(),
        ));
    }
    for (document, file) in selectors {
        let (Some(name), Some(selector)) = (document["metadata"]["name"].as_str(), document["spec"]["selector"].as_object()) else {
            continue;
        };
        let picked = labels
            .iter()
            .filter(|(_, labels)| selector.iter().all(|(key, value)| labels.get(key) == Some(value)));
        for (workload, _) in picked {
            let service = services.named(workload);
            service.files.insert(file.clone());
            if workload != name {
                service.aliases.insert(name.to_owned());
            }
        }
    }
}

/// The pod a workload runs: a CronJob's job's, another workload's template, a Pod itself.
fn pod_template(document: &Value) -> &Value {
    match document["kind"].as_str() {
        Some("Pod") => document,
        Some("CronJob") => &document["spec"]["jobTemplate"]["spec"]["template"],
        _ => &document["spec"]["template"],
    }
}

/// One container's image, ports and environment, `envFrom` and `configMapKeyRef` resolved against `configs`.
fn add_container(service: &mut Service, container: &Value, configs: &Configs) {
    if service.image.is_none() {
        service.image = container["image"].as_str().map(str::to_owned);
    }
    for port in container["ports"].as_array().into_iter().flatten() {
        service.ports.insert(scalar(&port["containerPort"]));
    }
    for source in container["envFrom"].as_array().into_iter().flatten() {
        if let Some(data) = source["configMapRef"]["name"].as_str().and_then(|name| configs.get(name)) {
            service
                .environment
                .extend(data.iter().map(|(name, value)| (name.clone(), scalar(value))));
        }
    }
    for variable in container["env"].as_array().into_iter().flatten() {
        let Some(name) = variable["name"].as_str() else {
            continue;
        };
        let reference = &variable["valueFrom"]["configMapKeyRef"];
        let value = match variable["value"].as_str() {
            Some(value) => Some(value),
            None => reference["name"]
                .as_str()
                .and_then(|config| configs.get(config))
                .and_then(|data| data.get(reference["key"].as_str()?))
                .and_then(Value::as_str),
        };
        if let Some(value) = value {
            service.environment.insert(name.to_owned(), value.to_owned());
        }
    }
}

/// The folders holding a Dockerfile, by their last segment.
fn image_folders(files: &[String]) -> BTreeMap<String, Vec<String>> {
    let mut folders: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for file in files {
        let Some((folder, name)) = file.rsplit_once('/') else {
            continue;
        };
        if name.starts_with("Dockerfile") {
            let last = folder.rsplit('/').next().unwrap_or(folder).to_ascii_lowercase();
            folders.entry(last).or_default().push(folder.to_owned());
        }
    }
    folders
}

/// The one folder with a Dockerfile named like the workload or its image (`ghcr.io/acme/shop-api:1.2` → `shop-api`, or
/// `api` after the last `-`); none when there is no such folder or more than one.
fn folder_of(workload: &str, image: Option<&str>, folders: &BTreeMap<String, Vec<String>>) -> Option<String> {
    let image = image.map(|image| image.rsplit('/').next().unwrap_or(image).split([':', '@']).next().unwrap_or(image));
    let suffix = image.and_then(|image| image.rsplit_once('-')).map(|(_, suffix)| suffix);
    [Some(workload), image, suffix].into_iter().flatten().find_map(|name| {
        match folders.get(&name.to_ascii_lowercase()).map(Vec::as_slice) {
            Some([folder]) => Some(folder.clone()),
            _ => None,
        }
    })
}
