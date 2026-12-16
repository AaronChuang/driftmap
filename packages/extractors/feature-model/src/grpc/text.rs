//! Reading members' code for gRPC: where a member's code is, the methods it calls by name, the services a file makes
//! clients of, and the handlers a Node server registers.

use super::proto::Rpc;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// The suffixes of the base a server extends, after the service's name: grpc-kotlin's and grpc-java's, then Python's.
const SERVER_BASES: [&str; 3] = ["CoroutineImplBase", "ImplBase", "Servicer"];

/// The suffixes of the clients code generated from a service names, after the service's name.
const CLIENTS: [&str; 5] = ["Stub", "CoroutineStub", "BlockingStub", "FutureStub", "Client"];

/// Where a member's code is: its file, and its first and last lines, counted from 1.
pub(super) fn span(entity: &Value) -> Option<(&str, usize, usize)> {
    let evidence = entity["evidence"].as_array()?;
    let line = |kind: &str| {
        evidence
            .iter()
            .find(|item| item["kind"] == kind)
            .and_then(|item| item["location"]["line"].as_u64())
            .and_then(|line| usize::try_from(line).ok())
    };
    let source = evidence.first()?["source"].as_str()?;
    let (first, last) = (line("declaration")?, line("declaration-end")?);
    (first >= 1 && last >= first).then_some((source, first, last))
}

/// A member's code, from its file's text in `sources`.
pub(super) fn code(entity: &Value, sources: &BTreeMap<String, String>) -> Option<String> {
    let (file, first, last) = span(entity)?;
    let text = sources.get(file)?;
    Some(text.lines().skip(first - 1).take(last - first + 1).collect::<Vec<_>>().join("\n"))
}

/// The service a type may serve by a base it extends: `BrainServiceServicer` and
/// `BrainServiceGrpcKt.BrainServiceCoroutineImplBase` are generated bases of `BrainService`, and kotlinx-rpc's servers
/// implement the service's own interface (`BrainService`). Only a service a `.proto` file declares counts.
pub(super) fn served(base: &str) -> Option<String> {
    let base = base.split(['<', '(']).next().unwrap_or(base).trim();
    let last = base.rsplit('.').next().unwrap_or(base);
    let service = SERVER_BASES.iter().find_map(|suffix| last.strip_suffix(suffix)).unwrap_or(last);
    (!service.is_empty()).then(|| service.to_owned())
}

/// The services of `rpcs` whose clients a file's text makes or uses: `BrainServiceStub`, `BrainServiceCoroutineStub`,
/// `BrainServiceClient`, kotlinx-rpc's `withService<BrainService>`, `new proto.BrainService(` as @grpc/proto-loader's
/// are, or the Python module generated from the service's file (`brain_service_pb2`), which a module importing a stub
/// another made names for its messages.
pub(super) fn clients<'a>(text: &str, rpcs: &'a [Rpc]) -> BTreeSet<&'a str> {
    rpcs.iter()
        .filter(|rpc| {
            let service = &rpc.service;
            text.contains(&format!(".{service}("))
                || text.contains(&format!("withService<{service}>"))
                || text.contains(&format!("{}_pb2", rpc.file))
                || CLIENTS.iter().any(|suffix| text.contains(&format!("{service}{suffix}")))
        })
        .map(|rpc| rpc.service.as_str())
        .collect()
}

/// The names of the methods code calls on something (`stub.SubmitTask(`), or binds to call later
/// (`client.SubmitTask.bind(`).
pub(super) fn called(code: &str) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    for (at, _) in code.match_indices('.') {
        let rest = &code[at + 1..];
        let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        // `.bind(` is how a method is bound, not one called.
        if name.is_empty() || name == "bind" {
            continue;
        }
        let after = rest[name.len()..].trim_start();
        if after.starts_with('(') || after.starts_with(".bind(") {
            found.insert(name);
        }
    }
    found
}

/// The handlers a Node server registers for a service's RPCs, as (service, RPC, handler):
/// `server.addService(proto.WorkerService.service, {ExecuteSandboxTask: handleSandbox})`.
pub(super) fn registered(code: &str) -> Vec<(String, String, String)> {
    let mut found = Vec::new();
    for (at, call) in code.match_indices("addService(") {
        let rest = &code[at + call.len()..];
        let Some(comma) = rest.find(',') else {
            continue;
        };
        let Some(service) = rest[..comma]
            .trim()
            .strip_suffix(".service")
            .and_then(|target| target.rsplit('.').next())
        else {
            continue;
        };
        let Some(object) = rest[comma + 1..].trim_start().strip_prefix('{') else {
            continue;
        };
        let Some(end) = closing(object) else {
            continue;
        };
        for entry in top_level(&object[..end]) {
            let (key, value) = entry.split_once(':').unwrap_or((entry, entry));
            let key = key.trim().trim_matches(['"', '\'']);
            let value = value.split(".bind(").next().unwrap_or(value).trim();
            let handler = value.rsplit('.').next().unwrap_or(value);
            if is_name(key) && is_name(handler) {
                found.push((service.to_owned(), key.to_owned(), handler.to_owned()));
            }
        }
    }
    found
}

/// Where an object literal's body, after its `{`, closes.
fn closing(body: &str) -> Option<usize> {
    let mut depth = 0usize;
    for (at, character) in body.char_indices() {
        match character {
            '{' | '(' | '[' => depth += 1,
            '}' if depth == 0 => return Some(at),
            '}' | ')' | ']' => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    None
}

/// An object literal's entries: its body split at the commas outside brackets.
fn top_level(body: &str) -> Vec<&str> {
    let mut entries = Vec::new();
    let (mut depth, mut start) = (0usize, 0);
    for (at, character) in body.char_indices() {
        match character {
            '{' | '(' | '[' => depth += 1,
            '}' | ')' | ']' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                entries.push(&body[start..at]);
                start = at + 1;
            }
            _ => {}
        }
    }
    entries.push(&body[start..]);
    entries.into_iter().map(str::trim).filter(|entry| !entry.is_empty()).collect()
}

fn is_name(text: &str) -> bool {
    text.chars().next().is_some_and(|c| c.is_alphabetic() || c == '_' || c == '$')
        && text.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '$')
}
