//! HTTP requests linked to the server actions whose routes their addresses end with.

use super::Model;
use serde_json::json;
use std::collections::BTreeMap;

impl Model {
    /// Links each member that sends an HTTP request to the actions whose route its address ends
    /// with (`requests`), so a flow goes on from the page to the server. An address is matched from
    /// its end, since where an application is served (its path base) is deployment configuration: a
    /// route parameter matches any segment, and an unknown part of the address (`{baseUrl}`) matches
    /// any segment, or, leading the address, the rest of the route. Exact matches win over those
    /// through unknown parts; a request that more than three actions match is left unlinked, and one
    /// that several match is linked to each as a `candidate`.
    pub(super) fn link_requests(&mut self) {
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
pub(super) fn address_path(target: &str) -> &str {
    let path = match target.split_once("://") {
        Some((_, rest)) => rest.split_once('/').map_or("", |(_, path)| path),
        None => target,
    };
    path.split(['?', '#']).next().unwrap_or("")
}

/// Whether an address is relative to the page's own address (`api/x`, not `/api/x` or `https://…`): the
/// path the page is served at, which the address leaves out, is deployment configuration.
pub(super) fn is_relative(target: &str) -> bool {
    !target.contains("://") && !target.starts_with('/') && !target.starts_with('{')
}

pub(super) fn segments(path: &str) -> Vec<String> {
    path.split('/').filter(|segment| !segment.is_empty()).map(str::to_owned).collect()
}

/// Whether `route` matches the end of `path`: `Some(true)` when every literal segment of the
/// route meets the same text, `Some(false)` when an unknown part of the address stands for one,
/// `None` when it doesn't match. A `relative` address may end before the route does: the path the
/// page is served at stands for the rest. At least one literal segment has to match, so an address
/// that is all unknown matches nothing.
pub(super) fn route_match(route: &[String], path: &[String], relative: bool) -> Option<bool> {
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
