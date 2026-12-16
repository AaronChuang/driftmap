//! gRPC calls linked to the methods that serve them, across services and languages, by the services and RPCs the
//! repository's `.proto` files declare. A member calls an RPC where its code calls a method of the RPC's name
//! (`.SubmitTask(`, `.submitTask(`) in a file that makes a client of its service (`BrainServiceStub`,
//! `BrainServiceCoroutineStub`, `withService<BrainService>`, `new proto.BrainService(`, a Python module importing
//! `brain_service_pb2`). A member serves one where its type extends what the service generates (`BrainServiceServicer`,
//! `BrainServiceGrpcKt.BrainServiceCoroutineImplBase`, kotlinx-rpc's `BrainService`) and has the RPC's name, or where a Node server registers it for the RPC (`addService(proto.WorkerService.service, {…})`). Each call is
//! an `external` the member `contacts`, and `requests` the members serving it; each server is a `grpc` entry.

mod proto;
mod text;

use super::Model;
use projections_extractor_sdk::Context;
use proto::Rpc;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// The largest file read; a larger one is generated data, not code a person wrote.
const MAX_FILE_BYTES: usize = 1024 * 1024;

/// Folders whose `.proto` files are a dependency's, not the repository's: installed packages and build output.
const SKIPPED: [&str; 6] = ["node_modules/", "vendor/", "dist/", "build/", "target/", ".git/"];

/// A call more servers than this match is left unlinked, as an HTTP request is.
const MOST_SERVERS: usize = 3;

fn skipped(file: &str) -> bool {
    SKIPPED
        .iter()
        .any(|skipped| file.starts_with(skipped) || file.contains(&format!("/{skipped}")))
}

/// Code `protoc` generated from a `.proto` file, which declares every RPC but calls and serves none.
fn generated(file: &str) -> bool {
    file.contains("_pb2") || file.ends_with("_pb.js") || file.ends_with("_pb.ts") || file.ends_with("_pb.d.ts")
}

fn read(cx: &Context, file: &str) -> Option<String> {
    String::from_utf8(cx.read_bytes(file, MAX_FILE_BYTES).ok()?).ok()
}

/// Links the repository's gRPC calls to their servers in `model`; returns how many calls were linked.
pub(crate) fn add(cx: &Context, model: &mut Model) -> usize {
    let Ok(files) = cx.files() else {
        return 0;
    };
    let mut rpcs = Vec::new();
    for file in files.iter().filter(|file| file.ends_with(".proto") && !skipped(file)) {
        if let Some(source) = read(cx, file) {
            rpcs.extend(proto::rpcs(file, &source));
        }
    }
    if rpcs.is_empty() {
        return 0;
    }
    let mut sources = BTreeMap::new();
    for file in model.member_files() {
        if !generated(&file)
            && let Some(source) = read(cx, &file)
        {
            sources.insert(file, source);
        }
    }
    model.link_rpcs(&rpcs, &sources)
}

impl Model {
    /// The files members' code is in.
    fn member_files(&self) -> BTreeSet<String> {
        self.entities
            .values()
            .filter(|entity| entity["kind"] == "member")
            .filter_map(|entity| text::span(entity).map(|(file, _, _)| file.to_owned()))
            .collect()
    }

    /// Each type's members, by the type's ID.
    fn members_by_type(&self) -> BTreeMap<String, Vec<String>> {
        let mut members: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for relationship in self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "contains")
        {
            let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) else {
                continue;
            };
            if self.entities.get(to).is_some_and(|entity| entity["kind"] == "member") {
                members.entry(from.to_owned()).or_default().push(to.to_owned());
            }
        }
        members
    }

    /// The names of the types each type extends or implements: an outside one's as `data` names it, an own one's label.
    fn bases(&self) -> BTreeMap<String, Vec<String>> {
        let mut bases: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for (id, entity) in self.entities.iter().filter(|(_, entity)| entity["kind"] == "type") {
            let named = entity["data"]["base"]
                .as_str()
                .into_iter()
                .chain(super::list(&entity["data"]["interfaces"]).filter_map(Value::as_str));
            bases.entry(id.clone()).or_default().extend(named.map(str::to_owned));
        }
        for relationship in self.relationships.values() {
            if !matches!(relationship["kind"].as_str(), Some("inherits" | "implements")) {
                continue;
            }
            let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) else {
                continue;
            };
            if let Some(label) = self.entities.get(to).and_then(|entity| entity["label"].as_str()) {
                bases.entry(from.to_owned()).or_default().push(label.to_owned());
            }
        }
        bases
    }

    /// The members serving each RPC, by its name (`fibon.BrainService/SubmitTask`).
    fn servers(&self, rpcs: &[Rpc], sources: &BTreeMap<String, String>) -> BTreeMap<String, BTreeSet<String>> {
        let members = self.members_by_type();
        let mut found: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (ty, bases) in self.bases() {
            for service in bases.iter().filter_map(|base| text::served(base)) {
                for rpc in rpcs.iter().filter(|rpc| rpc.service == service) {
                    for member in members.get(&ty).into_iter().flatten() {
                        if self
                            .entities
                            .get(member)
                            .is_some_and(|entity| name(entity).eq_ignore_ascii_case(&rpc.method))
                        {
                            found.entry(rpc.name()).or_default().insert(member.clone());
                        }
                    }
                }
            }
        }
        let owner: BTreeMap<&str, &str> = members
            .iter()
            .flat_map(|(ty, list)| list.iter().map(move |member| (member.as_str(), ty.as_str())))
            .collect();
        for (id, entity) in self.entities.iter().filter(|(_, entity)| entity["kind"] == "member") {
            let Some(code) = text::code(entity, sources) else {
                continue;
            };
            for (service, method, handler) in text::registered(&code) {
                let Some(rpc) = rpcs
                    .iter()
                    .find(|rpc| rpc.service == service && rpc.method.eq_ignore_ascii_case(&method))
                else {
                    continue;
                };
                let mut siblings = owner.get(id.as_str()).and_then(|ty| members.get(*ty)).into_iter().flatten();
                if let Some(member) = siblings.find(|member| self.entities.get(*member).is_some_and(|entity| name(entity) == handler)) {
                    found.entry(rpc.name()).or_default().insert(member.clone());
                }
            }
        }
        found
    }

    /// The RPCs each member calls, as (member, index in `rpcs`).
    fn rpc_calls(&self, rpcs: &[Rpc], sources: &BTreeMap<String, String>) -> BTreeSet<(String, usize)> {
        let clients: BTreeMap<&str, BTreeSet<&str>> = sources
            .iter()
            .map(|(file, source)| (file.as_str(), text::clients(source, rpcs)))
            .collect();
        let mut found = BTreeSet::new();
        for (id, entity) in self.entities.iter().filter(|(_, entity)| entity["kind"] == "member") {
            let Some(services) = text::span(entity).and_then(|(file, _, _)| clients.get(file)) else {
                continue;
            };
            if services.is_empty() {
                continue;
            }
            let Some(code) = text::code(entity, sources) else {
                continue;
            };
            for called in text::called(&code) {
                for (index, rpc) in rpcs.iter().enumerate() {
                    if services.contains(rpc.service.as_str()) && rpc.method.eq_ignore_ascii_case(&called) {
                        found.insert((id.clone(), index));
                    }
                }
            }
        }
        found
    }

    /// Marks each member serving an RPC as a `grpc` entry, and links each call to an RPC to the members serving it.
    pub(super) fn link_rpcs(&mut self, rpcs: &[Rpc], sources: &BTreeMap<String, String>) -> usize {
        let servers = self.servers(rpcs, sources);
        let calls = self.rpc_calls(rpcs, sources);
        for (rpc, members) in &servers {
            for member in members {
                let Some(data) = self.entities.get_mut(member).and_then(|entity| entity["data"].as_object_mut()) else {
                    continue;
                };
                if data.get("entry").is_none_or(Value::is_null) {
                    data.insert("entry".to_owned(), json!("grpc"));
                }
                data.insert("rpc".to_owned(), json!(rpc));
            }
        }
        let mut linked = 0;
        for (member, index) in calls {
            let rpc = &rpcs[index];
            let name = rpc.name();
            let external = format!("{member}:external:grpc:{name}:0");
            self.entity(json!({
                "id": external, "kind": "external", "label": name,
                "data": {"category": "grpc", "method": rpc.method, "target": format!("/{name}")},
            }));
            self.link("contacts", &member, &external, json!({}));
            let serving: Vec<&String> = servers
                .get(&name)
                .into_iter()
                .flatten()
                .filter(|server| **server != member)
                .collect();
            if serving.is_empty() || serving.len() > MOST_SERVERS {
                continue;
            }
            for server in &serving {
                let mut data = json!({"external": external});
                if serving.len() > 1 {
                    data["candidate"] = json!(true);
                }
                self.link("requests", &member, server, data);
            }
            linked += 1;
        }
        linked
    }
}

/// A member's name: its label without a parameter list.
fn name(entity: &Value) -> &str {
    let label = entity["label"].as_str().unwrap_or_default();
    label.split('(').next().unwrap_or(label).trim()
}

#[cfg(test)]
mod tests;
