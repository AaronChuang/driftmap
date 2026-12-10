//! The language Driftmap speaks: Traditional Chinese or English, as the person chose in the Language menu. Until they
//! choose, it is the system's, and the choice is kept in the app's `settings.json`.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

/// Whether the app speaks Chinese; English otherwise.
static CHINESE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Language {
    Chinese,
    English,
}

impl Language {
    /// The BCP 47 tag the pages and renderers are given.
    pub fn tag(self) -> &'static str {
        match self {
            Self::Chinese => "zh-TW",
            Self::English => "en",
        }
    }

    fn from_tag(tag: &str) -> Option<Self> {
        let tag = tag.to_ascii_lowercase();
        if tag.starts_with("zh") {
            Some(Self::Chinese)
        } else if tag.starts_with("en") {
            Some(Self::English)
        } else {
            None
        }
    }
}

/// The language now.
pub fn current() -> Language {
    if CHINESE.load(Ordering::Relaxed) {
        Language::Chinese
    } else {
        Language::English
    }
}

/// `chinese` or `english`, by the language now.
pub fn text(chinese: &'static str, english: &'static str) -> &'static str {
    match current() {
        Language::Chinese => chinese,
        Language::English => english,
    }
}

/// Whether the app speaks Chinese now, for messages that are formatted.
pub fn chinese() -> bool {
    current() == Language::Chinese
}

fn settings_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("settings.json"))
}

fn settings(app: &AppHandle) -> Value {
    settings_file(app)
        .and_then(|file| std::fs::read_to_string(file).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(|| json!({}))
}

/// Takes the chosen language, else the system's (English when it is neither Chinese nor English).
pub fn load(app: &AppHandle) {
    let chosen = settings(app)["language"].as_str().and_then(Language::from_tag);
    let system = sys_locale::get_locale().as_deref().and_then(Language::from_tag);
    set(chosen.or(system).unwrap_or(Language::English));
}

fn set(language: Language) {
    CHINESE.store(language == Language::Chinese, Ordering::Relaxed);
}

/// Speaks `language` from now on, and keeps the choice. Keeping it is a convenience, so a failure to save is ignored.
pub fn choose(app: &AppHandle, language: Language) {
    set(language);
    let mut settings = settings(app);
    settings["language"] = json!(language.tag());
    let Some(file) = settings_file(app) else { return };
    if let Some(directory) = file.parent() {
        let _ = std::fs::create_dir_all(directory);
    }
    if let Ok(text) = serde_json::to_string_pretty(&settings) {
        let _ = std::fs::write(file, text);
    }
}
