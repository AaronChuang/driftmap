//! Driftmap's own page for a repository (packages/renderers/archify/driftmap): it draws the diagrams itself, without
//! the viewer's page around them, and reaches the viewer server through `viewer_api`. The viewer's page stays a choice
//! in the File menu, for a projection of the repository's own that another renderer draws.

use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;
use tauri::{State, Url};

/// Whether repositories open on Driftmap's own page rather than the viewer's.
static CHOSEN: AtomicBool = AtomicBool::new(true);

pub fn chosen() -> bool {
    CHOSEN.load(Ordering::Relaxed)
}

pub fn choose(on: bool) {
    CHOSEN.store(on, Ordering::Relaxed);
}

/// The open repository's viewer: its page's address, which its API sits under, the projection shown first, and the
/// repository's root.
#[derive(Default)]
pub struct Server(Mutex<Option<Opened>>);

#[derive(Clone)]
pub struct Opened {
    pub page: Url,
    pub projection: Option<String>,
    pub root: PathBuf,
}

impl Server {
    pub fn set(&self, opened: Opened) {
        *self.0.lock().expect("server lock") = Some(opened);
    }

    pub fn clear(&self) {
        self.0.lock().expect("server lock").take();
    }

    pub fn opened(&self) -> Option<Opened> {
        self.0.lock().expect("server lock").clone()
    }
}

/// Where the window shows an opened repository: Driftmap's own page beside the start page when it is chosen and there
/// is a projection to show, else the viewer's page.
pub fn address(opened: &Opened, start: Option<&Url>) -> Url {
    let own = chosen()
        .then_some(())
        .and(start)
        .zip(opened.projection.as_deref())
        .and_then(|(start, projection)| {
            let mut url = start.join("driftmap/index.html").ok()?;
            url.query_pairs_mut().append_pair("projection", projection);
            Some(url)
        });
    own.unwrap_or_else(|| opened.page.clone())
}

/// Whether `url` is Driftmap's own page.
pub fn is_own(url: &Url) -> bool {
    url.path().ends_with("/driftmap/index.html")
}

/// The base the server's API paths are under: its page's address without the query, ending in `/`.
fn api_base(page: &Url) -> Url {
    let mut base = page.clone();
    base.set_query(None);
    base.set_fragment(None);
    if !base.path().ends_with('/') {
        let path = format!("{}/", base.path());
        base.set_path(&path);
    }
    base
}

/// Forwards a request from Driftmap's own page to the viewer server's API (`api/…`) and answers with its JSON: the page
/// is the app's, on another origin than the server, which answers no other origin.
#[tauri::command]
pub async fn viewer_api(server: State<'_, Server>, method: String, path: String, body: Option<Value>) -> Result<Value, String> {
    let started = std::time::Instant::now();
    let result = forward(&server, &method, &path, body).await;
    // A job's progress and the watch for changes are asked again and again: only their failures are worth a line.
    let polled = method == "GET" && (path.starts_with("api/jobs/") || path.starts_with("api/changes"));
    if !polled || result.is_err() {
        crate::diagnostics::timed("api", started, &result, serde_json::json!({"method": method, "path": path}));
    }
    result
}

async fn forward(server: &Server, method: &str, path: &str, body: Option<Value>) -> Result<Value, String> {
    if !path.starts_with("api/") {
        return Err(format!("Not an API path: {path}"));
    }
    let opened = server.opened().ok_or("No repository is open")?;
    let url = api_base(&opened.page).join(path).map_err(|error| error.to_string())?;
    let client = reqwest::Client::new();
    let request = match method {
        "GET" => client.get(url),
        "POST" => {
            let bytes = serde_json::to_vec(&body.unwrap_or(Value::Null)).map_err(|error| error.to_string())?;
            client.post(url).header("content-type", "application/json").body(bytes)
        }
        _ => return Err(format!("Not a method the viewer answers: {method}")),
    };
    let response = request.send().await.map_err(|error| error.to_string())?;
    let status = response.status();
    let text = response.text().await.map_err(|error| error.to_string())?;
    let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status.is_success() {
        return Ok(value);
    }
    Err(value["diagnostics"][0]["message"]
        .as_str()
        .map_or_else(|| format!("The viewer answered {status}"), str::to_owned))
}

/// The commit two revisions of the open repository last share, for Driftmap's own page to compare a branch from where
/// it left another: the viewer server finds no merge base of two revisions the page names.
#[tauri::command]
pub async fn merge_base(server: State<'_, Server>, first: String, second: String) -> Result<String, String> {
    let opened = server.opened().ok_or("No repository is open")?;
    if [&first, &second].iter().any(|name| name.is_empty() || name.starts_with('-')) {
        return Err(format!("Not a revision: {first} or {second}"));
    }
    let output = Command::new("git")
        .args(["merge-base", &first, &second])
        .current_dir(&opened.root)
        .envs(crate::environment::login())
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_api_is_under_the_page_without_its_query() {
        let page = Url::parse("http://127.0.0.1:4100/token?driftmap-locale=zh-TW").unwrap();
        assert_eq!(
            api_base(&page).join("api/jobs").unwrap().as_str(),
            "http://127.0.0.1:4100/token/api/jobs"
        );
        let opened = Opened {
            page: page.clone(),
            projection: Some("architecture".into()),
            root: PathBuf::from("."),
        };
        let start = Url::parse("tauri://localhost/index.html").unwrap();
        choose(false);
        assert_eq!(address(&opened, Some(&start)), page);
        choose(true);
        let own = address(&opened, Some(&start));
        assert_eq!(own.as_str(), "tauri://localhost/driftmap/index.html?projection=architecture");
        assert!(is_own(&own));
    }
}
