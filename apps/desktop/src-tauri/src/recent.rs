//! The repositories opened before, which the start page lists. Opening one means the person trusted it.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// How many repositories the list keeps.
const KEPT: usize = 10;

#[derive(Clone, Serialize, Deserialize)]
pub struct Entry {
    pub path: String,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("recent.json"))
}

/// The repositories, newest first; empty when none was opened or the list can't be read.
pub fn list(app: &AppHandle) -> Vec<Entry> {
    file(app)
        .and_then(|file| std::fs::read_to_string(file).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Whether `root` was opened, and so trusted, before.
pub fn trusted(app: &AppHandle, root: &Path) -> bool {
    let root = root.to_string_lossy();
    list(app).iter().any(|entry| entry.path == root)
}

/// Puts `root` first in the list. The list is a convenience, so a failure to save it is ignored.
pub fn remember(app: &AppHandle, root: &Path) {
    let root = root.to_string_lossy().into_owned();
    let mut entries = list(app);
    entries.retain(|entry| entry.path != root);
    entries.insert(0, Entry { path: root });
    entries.truncate(KEPT);
    let Some(file) = file(app) else { return };
    if let Some(directory) = file.parent() {
        let _ = std::fs::create_dir_all(directory);
    }
    if let Ok(text) = serde_json::to_string_pretty(&entries) {
        let _ = std::fs::write(file, text);
    }
}
