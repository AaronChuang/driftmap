//! One revision's features joined into a single model, across languages: each language's
//! code models, database schemas and DI containers, so a flow can be followed from an entry
//! point, through the implementations a container picks, to the columns it writes or the
//! services it calls. The vocabulary is `code-model/v0` (`docs/models/code-model.md`).
//!
//! The parts are ordinary built-in extractions the runner runs first, each with its own
//! timeout and cache (see [`upstream`]); this extractor only joins them. Each language's
//! inputs are a group (`dotnet`, …) that its module expands into parts.

mod dotnet;
mod java;
mod typescript;

use anyhow::{Context as _, Result};
use projections_extractor_sdk::{Access, Context, Descriptor, Determinism, Trust, extraction, sha256};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const ID: &str = "feature-model";

/// How many entities a joined model may have before it drops its own members no flow passes through, to stay within
/// the extraction limit of 10,000 entities with room for the rest.
const KEEP_EVERY_MEMBER_UP_TO: usize = 8_000;

/// The vocabulary every extraction declares.
pub const VOCABULARY: &str = "code-model/v0";

/// The input groups this extractor reads, one per language.
const LANGUAGES: [&str; 5] = ["dotnet", "typescript", "java", "python", "go"];

pub fn descriptor() -> Descriptor {
    Descriptor {
        id: ID,
        title: "Feature model",
        description: "Code models, database columns and DI implementations of each language joined, to follow a flow from entry point to column",
        schema: "architecture/v0",
        renderer: "feature-slice",
        trust: Trust::WhenExecutingTools,
        access: Access::Checkout,
        determinism: Determinism::Environmental,
        inputs: json!({
            "dotnet": "The .NET parts: {projects, contexts, applications, dotnet, configuration, runtime, framework}, as dotnet-feature-model takes them",
            "typescript": "The TypeScript parts: {projects}, the tsconfig of each program modeled, such as an Angular application's tsconfig.app.json",
            "java": "The Java and Kotlin parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
            "python": "The Python parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
            "go": "The Go parts: {roots}, the directories whose sources are modeled (default: the whole repository)",
        }),
        template_inputs: Some(json!({"dotnet": {"projects": ["src/App/App.csproj"]}})),
        template_execution: Some(json!({"timeoutMs": 300000, "environment": ["HOME", "USERPROFILE", "DOTNET_ROOT", "NUGET_PACKAGES"]})),
        detects: &[],
    }
}

/// Joining runs nothing itself, but every part it joins runs the projects' builds.
/// The files whose changes may change what it shows: the sources its parts read, in any of the languages it joins
/// ([`projections_extractor_sdk::relevance`]). Soft: they never limit what it reads.
pub fn relevance(_inputs: &Value) -> Vec<String> {
    use projections_extractor_sdk::relevance::*;

    under(
        ".",
        &[
            "**/*.cs",
            "**/*.csproj",
            "**/*.ts",
            "**/*.tsx",
            "**/*.vue",
            "**/*.html",
            "**/tsconfig*.json",
            "**/*.java",
            "**/*.kt",
            "**/*.py",
            "**/*.go",
        ],
    )
}

pub fn requires_trust(_inputs: &Value) -> bool {
    true
}

/// The built-in extractions this one joins, named for the request's `upstream`: each
/// language group's parts, prefixed with the language (`dotnet-code-1`).
pub fn upstream(inputs: &Value) -> Vec<(String, Value)> {
    let mut parts = Vec::new();
    for language in LANGUAGES {
        let group = &inputs[language];
        if group.is_null() {
            continue;
        }
        let expanded = match language {
            "dotnet" => dotnet::parts(group),
            "typescript" => typescript::parts(group),
            "java" | "python" | "go" => java::parts(group, language),
            _ => Vec::new(),
        };
        parts.extend(expanded.into_iter().map(|(name, part)| (format!("{language}-{name}"), part)));
    }
    parts
}

pub(crate) fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

pub fn collect(cx: &Context) -> Result<Value> {
    join(cx, &cx.definition()["inputs"])
}

/// Joins the upstream extractions `inputs` names; a language's shortcut passes its own
/// inputs wrapped in its group.
pub fn join(cx: &Context, inputs: &Value) -> Result<Value> {
    let mut model = Model::default();
    let mut parts = Vec::new();
    let mut failed = Vec::new();
    for (name, entry) in upstream(inputs) {
        let part = cx
            .upstream(&name)
            .with_context(|| format!("The runner supplied no `{name}` extraction; {ID} joins its parts as upstream extractions"))?;
        // A part the runner couldn't extract is left out, and said so, so the others still show.
        if let Some(error) = part["failed"].as_str() {
            failed.push(json!({"name": name, "extractor": entry["extractor"], "error": error}));
            continue;
        }
        match entry["extractor"].as_str() {
            Some("dotnet-code-model") => model.code(part, entry["inputs"]["project"].as_str().unwrap_or_default()),
            Some("typescript-code-model") => model.code(part, entry["inputs"]["tsconfig"].as_str().unwrap_or_default()),
            // Its types name their own project (the build file of the project holding them).
            Some("source-code-model") => model.code(part, ""),
            Some("efcore-schema") => model.schema(part, entry["inputs"]["context"].as_str()),
            Some("dotnet-di") => model.services(part, entry["inputs"]["project"].as_str().unwrap_or_default()),
            _ => {}
        }
        parts.push(json!({"name": name, "extractor": entry["extractor"], "inputs": entry["inputs"]}));
    }
    let mut extraction = model.finish(parts);
    // The repository's features, whichever parts it has: present even where it has none yet.
    extraction["presence"] = json!("present");
    if !failed.is_empty() {
        extraction["metadata"]["failedParts"] = json!(failed);
    }
    Ok(extraction)
}

#[derive(Default)]
pub(crate) struct Model {
    entities: BTreeMap<String, Value>,
    relationships: BTreeMap<String, Value>,
    /// (service type, implementation type, lifetime, application) as DI type IDs.
    registrations: BTreeSet<(String, String, String, String)>,
}

impl Model {
    /// Adds an entity; a full entity replaces a referencing project's stub of it.
    fn entity(&mut self, entity: Value) {
        let Some(id) = entity["id"].as_str().map(str::to_owned) else {
            return;
        };
        let replace = match self.entities.get(&id) {
            None => true,
            Some(existing) => existing["data"]["stub"] == true && entity["data"]["stub"] != true,
        };
        if replace {
            self.entities.insert(id, entity);
        }
    }

    fn relationship(&mut self, relationship: Value) {
        if let Some(id) = relationship["id"].as_str() {
            self.relationships.entry(id.to_owned()).or_insert(relationship);
        }
    }

    fn link(&mut self, kind: &str, from: &str, to: &str, data: Value) {
        self.relationship(json!({
            "id": format!("{kind}:{from}->{to}"), "kind": kind, "from": from, "to": to,
            "data": data, "confidence": "authoritative",
        }));
    }

    /// A project's code model. Reads stay: a change that only swaps what a member reads (a
    /// field for a property) is a change of that member.
    fn code(&mut self, part: &Value, project: &str) {
        for entity in list(&part["entities"]) {
            let mut entity = entity.clone();
            // A member is in its type's project; only the type names it.
            if !project.is_empty() && entity["data"]["stub"] != true && entity["kind"] == "type" {
                entity["data"]["project"] = json!(project);
            }
            self.entity(entity);
        }
        for relationship in list(&part["relationships"]) {
            self.relationship(relationship.clone());
        }
    }

    /// A context's tables and columns, their containment and foreign keys. A primary key's columns
    /// say so (`primaryKey`), since the key itself doesn't join.
    fn schema(&mut self, part: &Value, context: Option<&str>) {
        let keys: BTreeSet<&str> = list(&part["entities"])
            .filter(|entity| entity["kind"] == "primary-key")
            .filter_map(|entity| entity["id"].as_str())
            .collect();
        let key_columns: BTreeSet<&str> = list(&part["relationships"])
            .filter(|relationship| {
                relationship["kind"] == "key-column" && relationship["from"].as_str().is_some_and(|from| keys.contains(from))
            })
            .filter_map(|relationship| relationship["to"].as_str())
            .collect();
        for entity in list(&part["entities"]).filter(|entity| matches!(entity["kind"].as_str(), Some("table" | "column"))) {
            let mut entity = entity.clone();
            if let Some(context) = context {
                entity["data"]["context"] = json!(context);
            }
            if entity["id"].as_str().is_some_and(|id| key_columns.contains(id)) {
                entity["data"]["primaryKey"] = json!(true);
            }
            self.entity(entity);
        }
        for relationship in
            list(&part["relationships"]).filter(|relationship| matches!(relationship["kind"].as_str(), Some("contains" | "relation")))
        {
            self.relationship(relationship.clone());
        }
    }

    /// An application's registrations: which implementation serves each service type.
    fn services(&mut self, part: &Value, application: &str) {
        let entities: BTreeMap<&str, &Value> = list(&part["entities"])
            .filter_map(|entity| Some((entity["id"].as_str()?, entity)))
            .collect();
        let mut services = BTreeMap::new();
        let mut implementations = BTreeMap::new();
        for relationship in list(&part["relationships"]) {
            let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) else {
                continue;
            };
            match relationship["kind"].as_str() {
                Some("registration") => {
                    services.insert(to, from);
                }
                Some("implements") => {
                    implementations.insert(from, to);
                }
                _ => {}
            }
        }
        for (registration, service) in services {
            let Some(implementation) = implementations.get(registration) else {
                continue;
            };
            let type_of = |id: &str| {
                entities
                    .get(id)
                    .and_then(|entity| entity["data"]["type"].as_str())
                    .map(str::to_owned)
            };
            let (Some(service), Some(implementation)) = (type_of(service), type_of(implementation)) else {
                continue;
            };
            let lifetime = entities
                .get(registration)
                .and_then(|entity| entity["data"]["lifetime"].as_str())
                .unwrap_or_default()
                .to_owned();
            self.registrations
                .insert((service, implementation, lifetime, application.to_owned()));
        }
    }

    fn finish(mut self, parts: Vec<Value>) -> Value {
        // A column's CLR properties, under their code model IDs.
        let columns: Vec<(String, Vec<String>)> = self
            .entities
            .values()
            .filter(|entity| entity["kind"] == "column")
            .map(|entity| {
                let properties = list(&entity["data"]["properties"])
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect();
                (entity["id"].as_str().unwrap_or_default().to_owned(), properties)
            })
            .collect();
        for (column, properties) in columns {
            let known: Vec<String> = properties
                .into_iter()
                .filter(|property| self.entities.contains_key(property))
                .collect();
            for property in known {
                self.link("maps", &property, &column, json!({}));
            }
        }

        // Interface types to the implementations the containers pick.
        let mut implementations: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (service, implementation, lifetime, application) in std::mem::take(&mut self.registrations) {
            let (Some(service), Some(implementation)) = (dotnet::code_type(&service), dotnet::code_type(&implementation)) else {
                continue;
            };
            if service == implementation || !self.entities.contains_key(&service) || !self.entities.contains_key(&implementation) {
                continue;
            }
            self.link(
                "resolves",
                &service,
                &implementation,
                json!({"lifetime": lifetime, "application": application}),
            );
            implementations.entry(service).or_default().insert(implementation);
        }

        // A call to an interface member, on to the same member of each implementation.
        let owners: BTreeMap<String, String> = self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "contains")
            .filter_map(|relationship| {
                let (from, to) = (relationship["from"].as_str()?, relationship["to"].as_str()?);
                (from.starts_with("code:T:") && !to.starts_with("code:T:")).then(|| (to.to_owned(), from.to_owned()))
            })
            .collect();
        let called: BTreeSet<String> = self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "calls")
            .filter_map(|relationship| relationship["to"].as_str().map(str::to_owned))
            .collect();
        for member in called {
            let Some(owner) = owners.get(&member) else {
                continue;
            };
            for implementation in implementations.get(owner).into_iter().flatten() {
                if let Some(target) = counterpart(&member, owner, implementation)
                    && self.entities.contains_key(&target)
                {
                    self.link("dispatches", &member, &target, json!({}));
                }
            }
        }

        self.mark_dotnet_entries(&owners);
        self.link_requests();
        let pruned = self.prune();
        let metadata = json!({"model": "feature-model", "languages": languages(&parts), "parts": parts, "pruned": pruned});
        self.compact(metadata)
    }

    /// Drops the members no flow can pass through (no relationship but their declaration, and not an entry): a stub's
    /// always, an own member's only when the model would otherwise pass [`KEEP_EVERY_MEMBER_UP_TO`] entities, so class
    /// diagrams show every member and what nothing uses can be found. Returns how many were dropped.
    fn prune(&mut self) -> usize {
        let crowded = self.entities.len() > KEEP_EVERY_MEMBER_UP_TO;
        let mut connected: BTreeSet<String> = BTreeSet::new();
        for relationship in self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] != "contains")
        {
            for end in ["from", "to"] {
                if let Some(id) = relationship[end].as_str() {
                    connected.insert(id.to_owned());
                }
            }
        }
        let dropped: BTreeSet<String> = self
            .entities
            .iter()
            .filter(|(id, entity)| entity["kind"] == "member" && entity["data"]["entry"].is_null() && !connected.contains(*id))
            .filter(|(_, entity)| crowded || entity["data"]["stub"] == true)
            .map(|(id, _)| id.clone())
            .collect();
        self.entities.retain(|id, _| !dropped.contains(id));
        let entities = &self.entities;
        self.relationships.retain(|_, relationship| {
            [&relationship["from"], &relationship["to"]]
                .iter()
                .all(|end| end.as_str().is_some_and(|id| entities.contains_key(id)))
        });
        dropped.len()
    }

    /// The extraction, with short stable IDs (`short_id`) in place of the full symbol IDs, which
    /// keeps a whole repository under the extraction size limits; the same symbol gets the same
    /// short ID in every revision, and data naming a member by its full ID (an assignment's `in`,
    /// a held member, a statement's `via`) names it by its short ID too. What a member
    /// reads becomes its `data.reads`, the short IDs it reads, sorted: one more relationship per
    /// read would add more items than every other kind, while a changed list still makes the
    /// member modified.
    fn compact(self, metadata: Value) -> Value {
        let short = short_id;
        let ids: BTreeMap<String, String> = self.entities.keys().map(|id| (id.clone(), short("e", id))).collect();
        let mut reads: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for relationship in self.relationships.values().filter(|relationship| relationship["kind"] == "reads") {
            if let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) {
                reads.entry(from.to_owned()).or_default().insert(short("e", to));
            }
        }
        let entities = self
            .entities
            .into_iter()
            .map(|(id, mut entity)| {
                rename(&mut entity["data"], &["via"], &ids);
                if let Some(read) = reads.get(&id) {
                    entity["data"]["reads"] = json!(read);
                }
                strip_line(&mut entity["data"]);
                let mut compact = json!({"id": ids[&id], "kind": entity["kind"], "label": entity["label"], "data": entity["data"]});
                // Where its declaration starts and ends, which is how its text is read and where it is
                // opened; without those, where it is declared.
                if let Some(evidence) = entity["evidence"].as_array() {
                    let declared: Vec<&Value> = evidence
                        .iter()
                        .filter(|item| item["kind"].as_str().is_some_and(|kind| kind.starts_with("declaration")))
                        .collect();
                    let kept = if declared.is_empty() {
                        evidence.iter().take(1).collect()
                    } else {
                        declared
                    };
                    if !kept.is_empty() {
                        compact["evidence"] = json!(kept);
                    }
                }
                compact
            })
            .collect();
        let relationships = self
            .relationships
            .into_iter()
            .filter(|(_, relationship)| relationship["kind"] != "reads")
            .filter_map(|(id, mut relationship)| {
                strip_line(&mut relationship["data"]);
                let from = ids.get(relationship["from"].as_str()?)?;
                let to = ids.get(relationship["to"].as_str()?)?;
                let mut compact = json!({"id": short("r", &id), "kind": relationship["kind"], "from": from, "to": to});
                rename(&mut relationship["data"], &["in", "member", "external"], &ids);
                if relationship["data"].as_object().is_some_and(|data| !data.is_empty()) {
                    compact["data"] = relationship["data"].clone();
                }
                Some(compact)
            })
            .collect();
        let mut extraction = extraction("architecture/v0", entities, relationships, Some(metadata));
        extraction["vocabularies"] = json!([VOCABULARY]);
        extraction
    }
}

/// The short ID of a full one: `prefix` and the last 16 hex digits of its SHA-256.
fn short_id(prefix: &str, id: &str) -> String {
    let digest = sha256(id);
    format!("{prefix}{}", &digest[digest.len().saturating_sub(16)..])
}

/// Replaces the full IDs in `data`'s `fields` with the short IDs `ids` gives them; others stay.
fn rename(data: &mut Value, fields: &[&str], ids: &BTreeMap<String, String>) {
    for field in fields {
        if let Some(short) = data[*field].as_str().and_then(|id| ids.get(id)) {
            data[*field] = json!(short);
        }
    }
}

/// Drops a source line number: it shifts whenever lines above it change, and a comparison
/// would report every call and statement below an edit as modified.
fn strip_line(data: &mut Value) {
    if let Some(data) = data.as_object_mut() {
        data.remove("line");
    }
}

impl Model {
    /// Links each member that sends an HTTP request to the actions whose route its address ends
    /// with (`requests`), so a flow goes on from the page to the server. An address is matched from
    /// its end, since where an application is served (its path base) is deployment configuration: a
    /// route parameter matches any segment, and an unknown part of the address (`{baseUrl}`) matches
    /// any segment, or, leading the address, the rest of the route. Exact matches win over those
    /// through unknown parts; a request that more than three actions match is left unlinked, and one
    /// that several match is linked to each as a `candidate`.
    fn link_requests(&mut self) {
        let routes: Vec<(String, Option<String>, Vec<String>)> = self
            .entities
            .iter()
            .filter(|(_, entity)| entity["kind"] == "member")
            .filter_map(|(id, entity)| {
                let route = entity["data"]["route"].as_str()?;
                Some((
                    id.clone(),
                    entity["data"]["httpMethod"].as_str().map(str::to_owned),
                    segments(route),
                ))
            })
            .collect();
        if routes.is_empty() {
            return;
        }
        let mut senders: BTreeMap<&str, Vec<String>> = BTreeMap::new();
        for relationship in self
            .relationships
            .values()
            .filter(|relationship| relationship["kind"] == "contacts")
        {
            if let (Some(from), Some(to)) = (relationship["from"].as_str(), relationship["to"].as_str()) {
                senders.entry(to).or_default().push(from.to_owned());
            }
        }
        let mut links = Vec::new();
        for (id, entity) in &self.entities {
            if entity["kind"] != "external" || entity["data"]["category"] != "http" {
                continue;
            }
            let Some(target) = entity["data"]["target"].as_str() else {
                continue;
            };
            let method = entity["data"]["method"].as_str().unwrap_or("REQUEST");
            let path = segments(address_path(target));
            let relative = is_relative(target);
            let (mut exact, mut loose) = (Vec::new(), Vec::new());
            for (action, verb, route) in &routes {
                if verb
                    .as_deref()
                    .is_some_and(|verb| method != "REQUEST" && !verb.eq_ignore_ascii_case(method))
                {
                    continue;
                }
                match route_match(route, &path, relative) {
                    Some(true) => exact.push(action.clone()),
                    Some(false) => loose.push(action.clone()),
                    None => {}
                }
            }
            let chosen = if exact.is_empty() { loose } else { exact };
            if chosen.is_empty() || chosen.len() > 3 {
                continue;
            }
            for sender in senders.get(id.as_str()).into_iter().flatten() {
                for action in &chosen {
                    let mut data = json!({"external": id});
                    if chosen.len() > 1 {
                        data["candidate"] = json!(true);
                    }
                    links.push((sender.clone(), action.clone(), data));
                }
            }
        }
        for (from, to, data) in links {
            self.link("requests", &from, &to, data);
        }
    }
}

/// The path of a request's address: without its scheme, host, query and fragment.
fn address_path(target: &str) -> &str {
    let path = match target.split_once("://") {
        Some((_, rest)) => rest.split_once('/').map_or("", |(_, path)| path),
        None => target,
    };
    path.split(['?', '#']).next().unwrap_or("")
}

/// Whether an address is relative to the page's own address (`api/x`, not `/api/x` or `https://…`): the
/// path the page is served at, which the address leaves out, is deployment configuration.
fn is_relative(target: &str) -> bool {
    !target.contains("://") && !target.starts_with('/') && !target.starts_with('{')
}

fn segments(path: &str) -> Vec<String> {
    path.split('/').filter(|segment| !segment.is_empty()).map(str::to_owned).collect()
}

/// Whether `route` matches the end of `path`: `Some(true)` when every literal segment of the
/// route meets the same text, `Some(false)` when an unknown part of the address stands for one,
/// `None` when it doesn't match. A `relative` address may end before the route does: the path the
/// page is served at stands for the rest. At least one literal segment has to match, so an address
/// that is all unknown matches nothing.
fn route_match(route: &[String], path: &[String], relative: bool) -> Option<bool> {
    let unknown = |segment: &str| segment.starts_with('{') && segment.ends_with('}');
    let (mut exact, mut literal) = (true, false);
    let (mut i, mut j) = (route.len(), path.len());
    while i > 0 {
        if j == 0 {
            return (relative && literal).then_some(false);
        }
        let (step, part) = (&route[i - 1], &path[j - 1]);
        if unknown(part) {
            // A leading unknown part (`{baseUrl}`) may stand for the rest of the route.
            if j == 1 && i > 1 {
                return literal.then_some(false);
            }
            // An unknown value is what a route parameter takes; only in place of a literal is the match unsure.
            if !step.starts_with('{') {
                exact = false;
            }
        } else if step.starts_with('{') {
            // A route parameter matches any one segment.
        } else if step.eq_ignore_ascii_case(part) {
            literal = true;
        } else {
            return None;
        }
        i -= 1;
        j -= 1;
    }
    literal.then_some(exact)
}

/// The languages the joined parts come from: the prefixes of their names.
fn languages(parts: &[Value]) -> Vec<String> {
    let languages: BTreeSet<String> = parts
        .iter()
        .filter_map(|part| part["name"].as_str()?.split_once('-').map(|(language, _)| language.to_owned()))
        .collect();
    languages.into_iter().collect()
}

/// `member` of interface `owner`, as the same member of `implementation`.
fn counterpart(member: &str, owner: &str, implementation: &str) -> Option<String> {
    let owner = owner.strip_prefix("code:T:")?;
    let implementation = implementation.strip_prefix("code:T:")?;
    let (kind, rest) = member.strip_prefix("code:")?.split_once(':')?;
    let suffix = rest.strip_prefix(owner)?.strip_prefix('.')?;
    Some(format!("code:{kind}:{implementation}.{suffix}"))
}

#[cfg(test)]
mod tests {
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
            is_relative("api/attachment")
                && !is_relative("/api/attachment")
                && !is_relative("https://host/api")
                && !is_relative("{base}/api")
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
}
