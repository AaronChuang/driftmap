//! The diagnostic log: what the app and its page did, failed at and took how long over, one session to a file, kept so a
//! person who hit a problem can export it and send it on without reproducing it. Each line is a JSON object: when it
//! happened (`t`, milliseconds since the session started), what kind of event it is, and that kind's fields. The newest
//! sessions are kept; a session past its size stops recording more and says so once.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value, json};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::language::{self, text};

/// How many sessions are kept, the one running included.
const KEPT: usize = 10;

/// The most a session's file holds, in bytes; past it the session records nothing more.
const MOST_BYTES: u64 = 5 * 1024 * 1024;

/// How many entries the page may send at once.
const MOST_ENTRIES: usize = 500;

struct Session {
    file: File,
    started: Instant,
    bytes: u64,
    full: bool,
}

static SESSION: OnceLock<Mutex<Option<Session>>> = OnceLock::new();

fn session() -> &'static Mutex<Option<Session>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

/// Where the sessions are kept: the app's log folder.
fn folder(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_log_dir().ok()
}

/// The sessions kept, oldest first.
fn sessions(folder: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.file_name().is_some_and(|name| name.to_string_lossy().starts_with("session-")))
        .collect();
    found.sort();
    found
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or_default()
}

/// Starts this run's session, letting go of the oldest beyond [`KEPT`], and records what the app runs on.
pub fn start(app: &AppHandle) {
    let Some(folder) = folder(app) else { return };
    if fs::create_dir_all(&folder).is_err() {
        return;
    }
    let old = sessions(&folder);
    for path in old.iter().take((old.len() + 1).saturating_sub(KEPT)) {
        let _ = fs::remove_file(path);
    }
    let Ok(file) = File::create(folder.join(format!("session-{}.jsonl", now_ms()))) else {
        return;
    };
    *session().lock().expect("diagnostics lock") = Some(Session {
        file,
        started: Instant::now(),
        bytes: 0,
        full: false,
    });
    record(
        "session",
        json!({
            "version": app.package_info().version.to_string(),
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "osVersion": os_version(),
            "cpus": std::thread::available_parallelism().map(usize::from).unwrap_or(0),
            "webview": tauri::webview_version().unwrap_or_default(),
            "language": language::current().tag(),
            "startedAt": now_ms().to_string(),
        }),
    );
}

/// The operating system's version, as its own command tells it.
fn os_version() -> String {
    let command = if cfg!(windows) {
        std::process::Command::new("cmd").args(["/C", "ver"]).output()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("sw_vers").arg("-productVersion").output()
    } else {
        std::process::Command::new("uname").arg("-r").output()
    };
    command
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .unwrap_or_default()
}

/// Records an event of `kind` with `data`'s fields.
pub fn record(kind: &str, data: Value) {
    let mut guard = session().lock().expect("diagnostics lock");
    let Some(session) = guard.as_mut() else { return };
    if session.full {
        return;
    }
    let mut entry = Map::new();
    entry.insert("t".into(), json!(session.started.elapsed().as_millis()));
    entry.insert("kind".into(), json!(kind));
    if let Value::Object(fields) = data {
        entry.extend(fields);
    }
    let mut line = Value::Object(entry).to_string();
    line.push('\n');
    if session.bytes + line.len() as u64 > MOST_BYTES {
        session.full = true;
        let _ = session.file.write_all(b"{\"kind\":\"full\"}\n");
        return;
    }
    if session.file.write_all(line.as_bytes()).is_ok() {
        session.bytes += line.len() as u64;
    }
}

/// Records how long `started` was ago, with `data`, as an event of `kind`: what a step took, and how it ended.
pub fn timed<T>(kind: &str, started: Instant, result: &Result<T, String>, data: Value) {
    let mut fields = match data {
        Value::Object(fields) => fields,
        _ => Map::new(),
    };
    fields.insert("ms".into(), json!(started.elapsed().as_millis()));
    if let Err(error) = result {
        fields.insert("error".into(), json!(error));
    }
    record(kind, Value::Object(fields));
}

/// What the page records: its events, each an object with its `kind`, in the order they happened.
#[tauri::command]
pub fn diagnostics_record(entries: Vec<Value>) {
    for entry in entries.into_iter().take(MOST_ENTRIES) {
        let kind = entry["kind"].as_str().unwrap_or("page").to_owned();
        let mut fields = match entry {
            Value::Object(fields) => fields,
            _ => continue,
        };
        fields.remove("kind");
        record(&format!("page.{kind}"), Value::Object(fields));
    }
}

/// Writes every kept session, newest first, to one file where the person chooses, then offers to show it, so they can
/// read it before sending it on.
pub fn export(app: &AppHandle) -> Result<(), String> {
    let folder = folder(app).ok_or("The app has no log folder")?;
    let mut joined = String::new();
    for path in sessions(&folder).iter().rev() {
        let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        joined.push_str(&format!("# {name}\n"));
        joined.push_str(&fs::read_to_string(path).unwrap_or_default());
        joined.push('\n');
    }
    let Some(chosen) = app
        .dialog()
        .file()
        .set_file_name(format!("driftmap-diagnostics-{}.txt", now_ms()))
        .blocking_save_file()
    else {
        return Ok(());
    };
    let path = chosen.into_path().map_err(|error| error.to_string())?;
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&path)
        .map_err(|error| format!("{} could not be written: {error}", path.display()))?;
    file.write_all(joined.as_bytes())
        .map_err(|error| format!("{} could not be written: {error}", path.display()))?;
    let show = app
        .dialog()
        .message(if language::chinese() {
            format!(
                "診斷記錄已存到：\n{}\n\n裡面有專案的路徑、名稱與錯誤訊息。傳給開發者之前，可以先打開看看內容。",
                path.display()
            )
        } else {
            format!(
                "The diagnostic log is saved in:\n{}\n\nIt holds the repository's paths, names and error messages. You can read it before sending it on.",
                path.display()
            )
        })
        .title(text("已匯出診斷記錄", "Diagnostic log exported"))
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            text("顯示檔案", "Show the File").into(),
            text("完成", "Done").into(),
        ))
        .blocking_show();
    if show && let Some(parent) = path.parent() {
        reveal(parent);
    }
    Ok(())
}

/// Opens `folder` in the system's file manager.
fn reveal(folder: &Path) {
    let program = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let _ = std::process::Command::new(program).arg(folder).spawn();
}
