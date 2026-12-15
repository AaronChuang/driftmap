//! Compose files: each entry of `services`, with the folder it is built from, its ports, environment and the services it
//! waits for.

use super::{Services, beside};
use serde_json::Value;

/// Whether a file is a Compose file by its name: `docker-compose*.yml`, `compose*.yaml` and the like.
pub(crate) fn is_compose(file: &str) -> bool {
    let name = file.rsplit('/').next().unwrap_or(file);
    name.starts_with("docker-compose") || name.starts_with("compose")
}

/// Adds the services of one Compose document.
pub(crate) fn read(document: &Value, file: &str, services: &mut Services) {
    let Some(entries) = document["services"].as_object() else {
        return;
    };
    for (name, entry) in entries {
        let service = services.named(name);
        service.source.insert("compose");
        service.files.insert(file.to_owned());
        if let Some(directory) = built_from(&entry["build"], file) {
            service.directory = Some(directory);
        }
        if let Some(image) = entry["image"].as_str() {
            service.image = Some(image.to_owned());
        }
        for port in strings(&entry["ports"]).chain(strings(&entry["expose"])) {
            service.ports.insert(container_port(&port));
        }
        service.environment.extend(environment(&entry["environment"]));
        service.depends.extend(keys(&entry["depends_on"]));
        for alias in [&entry["container_name"], &entry["hostname"]].into_iter().filter_map(Value::as_str) {
            service.aliases.insert(alias.to_owned());
        }
        for network in entry["networks"].as_object().into_iter().flat_map(|networks| networks.values()) {
            service.aliases.extend(strings(&network["aliases"]));
        }
    }
}

/// The folder a service is built from: its Dockerfile's, relative to the repository's root; `None` for one built from
/// the root itself, which holds every project.
fn built_from(build: &Value, file: &str) -> Option<String> {
    let (context, dockerfile) = match build {
        Value::String(context) => (context.as_str(), "Dockerfile"),
        Value::Object(build) => (
            build.get("context").and_then(Value::as_str).unwrap_or("."),
            build.get("dockerfile").and_then(Value::as_str).unwrap_or("Dockerfile"),
        ),
        _ => return None,
    };
    // A remote context (a Git URL) is built from elsewhere.
    if context.contains("://") {
        return None;
    }
    let path = beside(file, &format!("{context}/{dockerfile}"))?;
    let directory = path.rsplit_once('/').map(|(directory, _)| directory.to_owned()).unwrap_or_default();
    (!directory.is_empty()).then_some(directory)
}

/// The port a service listens on, from a Compose mapping (`8080:80/tcp` → `80`).
fn container_port(port: &str) -> String {
    let port = port.split('/').next().unwrap_or(port);
    port.rsplit(':').next().unwrap_or(port).to_owned()
}

/// A Compose environment, as a mapping or as a list of `NAME=value`.
fn environment(environment: &Value) -> Vec<(String, String)> {
    if let Some(variables) = environment.as_object() {
        return variables
            .iter()
            .filter(|(_, value)| !value.is_null())
            .map(|(name, value)| (name.clone(), scalar(value)))
            .collect();
    }
    strings(environment)
        .filter_map(|variable| variable.split_once('=').map(|(name, value)| (name.to_owned(), value.to_owned())))
        .collect()
}

/// The keys of a mapping, or the items of a list (`depends_on` takes either).
fn keys(value: &Value) -> Vec<String> {
    match value.as_object() {
        Some(mapping) => mapping.keys().cloned().collect(),
        None => strings(value).collect(),
    }
}

/// The scalars of a list, as text; a long-form port (`{target: 80}`) as its target.
pub(crate) fn strings(value: &Value) -> impl Iterator<Item = String> + '_ {
    value.as_array().into_iter().flatten().filter_map(|item| match item {
        Value::Object(item) => item.get("target").map(scalar),
        Value::Null => None,
        item => Some(scalar(item)),
    })
}

/// A scalar as text: a string as it is, a number or boolean as written.
pub(crate) fn scalar(value: &Value) -> String {
    value.as_str().map_or_else(|| value.to_string(), str::to_owned)
}
