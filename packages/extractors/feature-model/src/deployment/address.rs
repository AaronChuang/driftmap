//! Which services each service connects to: the hosts its environment's addresses name (`BRAIN_GRPC_ADDR=brain:9091`,
//! `jdbc:postgresql://postgres:5432/app`, `${API_URL:-http://api:8080}`), and the services it waits for.

use super::Services;
use std::collections::{BTreeMap, BTreeSet};

/// The service each name reaches: its own, its aliases, lowercased.
pub(crate) struct Names(BTreeMap<String, String>);

impl Names {
    pub(crate) fn of(services: &Services) -> Self {
        let mut names = BTreeMap::new();
        for (name, service) in &services.0 {
            for alias in std::iter::once(name).chain(&service.aliases) {
                names.entry(alias.to_ascii_lowercase()).or_insert_with(|| name.clone());
            }
        }
        Self(names)
    }

    /// The service a host names; a cluster DNS name (`brain.default.svc.cluster.local`) by its first label.
    fn service(&self, host: &str) -> Option<&String> {
        let host = host.to_ascii_lowercase();
        self.0.get(&host).or_else(|| self.0.get(host.split('.').next()?))
    }
}

/// One service's connection to another: how it talks to it, and the variables (or `depends_on`) that say so.
#[derive(Default)]
pub(crate) struct Connection {
    pub(crate) protocols: BTreeSet<String>,
    pub(crate) via: BTreeSet<String>,
}

/// Each service's connections, by the service it connects to.
pub(crate) fn connections(services: &Services, names: &Names) -> BTreeMap<String, BTreeMap<String, Connection>> {
    let mut connections: BTreeMap<String, BTreeMap<String, Connection>> = BTreeMap::new();
    for (from, service) in &services.0 {
        let mut add = |to: &String, protocol: Option<String>, via: &str| {
            if to == from {
                return;
            }
            let connection = connections.entry(from.clone()).or_default().entry(to.clone()).or_default();
            connection.protocols.extend(protocol);
            connection.via.insert(via.to_owned());
        };
        for (variable, value) in &service.environment {
            for (scheme, host) in addresses(value) {
                if let Some(to) = names.service(&host) {
                    let image = services.0[to].image.as_deref();
                    add(to, Some(protocol(scheme.as_deref(), variable, image)), variable);
                }
            }
        }
        for depended in &service.depends {
            if let Some(to) = names.service(depended) {
                add(to, None, "depends_on");
            }
        }
    }
    connections
}

/// The addresses in a value: each URL's scheme and host, or each `host:port`. A value may hold several, separated by
/// commas or spaces, and a `${NAME:-default}` default counts.
pub(crate) fn addresses(value: &str) -> Vec<(Option<String>, String)> {
    let value = value.replace(":-", " ");
    value
        .split(|character: char| character.is_whitespace() || ",;\"'{}$()".contains(character))
        .filter_map(|token| match token.split_once("://") {
            Some((scheme, rest)) => Some((Some(scheme.to_ascii_lowercase()), host(rest)?)),
            None => {
                let (host, port) = token.rsplit_once(':')?;
                let numeric = !port.is_empty() && port.chars().all(|character| character.is_ascii_digit());
                let named = host.chars().any(|character| character.is_ascii_alphabetic()) && !host.contains('/');
                (numeric && named).then(|| (None, host.to_owned()))
            }
        })
        .collect()
}

/// The host of what follows a URL's `://`: past any user, before the port and path.
fn host(rest: &str) -> Option<String> {
    let authority = rest.split(['/', '?', '#']).next()?;
    let authority = authority.rsplit('@').next()?;
    let host = authority.split(':').next()?;
    (!host.is_empty()).then(|| host.to_owned())
}

/// The protocols a connection's images serve, by a word of their name.
const IMAGES: [(&str, &str); 10] = [
    ("postgres", "postgresql"),
    ("pgvector", "postgresql"),
    ("redis", "redis"),
    ("valkey", "redis"),
    ("mysql", "mysql"),
    ("mariadb", "mysql"),
    ("mongo", "mongodb"),
    ("rabbitmq", "amqp"),
    ("kafka", "kafka"),
    ("nats", "nats"),
];

/// How a service talks to another: by the address's scheme, else the variable's name (`…_GRPC_…`), else the target's
/// image, else HTTP for a `…_URL`, else plain TCP.
fn protocol(scheme: Option<&str>, variable: &str, image: Option<&str>) -> String {
    let variable = variable.to_ascii_uppercase();
    if let Some(scheme) = scheme {
        let scheme = scheme.strip_prefix("jdbc:").unwrap_or(scheme);
        return match scheme {
            "https" | "http" if variable.contains("GRPC") => "grpc",
            "https" | "http" => "http",
            "wss" | "ws" => "websocket",
            "postgres" => "postgresql",
            "rediss" => "redis",
            "amqps" => "amqp",
            "mongodb+srv" => "mongodb",
            scheme => scheme,
        }
        .to_owned();
    }
    if variable.contains("GRPC") {
        return "grpc".to_owned();
    }
    let image = image.unwrap_or_default().to_ascii_lowercase();
    if let Some((_, protocol)) = IMAGES.iter().find(|(word, _)| image.contains(word)) {
        return (*protocol).to_owned();
    }
    if variable.contains("URL") || variable.contains("HTTP") {
        return "http".to_owned();
    }
    "tcp".to_owned()
}
