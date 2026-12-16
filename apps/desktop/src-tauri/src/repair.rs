//! What Driftmap's own page asks the app to do about a part that wasn't extracted, or about the whole repository:
//! install a project's packages (once the person agrees to the exact command), leave a part out or take it back in, and
//! set the repository up again from scratch. Installing and leaving out change only what the next extraction reads:
//! the page extracts again in place, keeping what it shows meanwhile. Setting up again opens the repository anew.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::language::{self, text};
use crate::{cache, choices, environment, setup};

/// The lockfiles that name a project's package manager, nearest first wins, with the install that leaves the lockfile
/// as it is.
const LOCKFILES: [(&str, &str); 6] = [
    ("bun.lock", "bun install --frozen-lockfile"),
    ("bun.lockb", "bun install --frozen-lockfile"),
    ("pnpm-lock.yaml", "pnpm install --frozen-lockfile"),
    ("yarn.lock", "yarn install --frozen-lockfile"),
    ("package-lock.json", "npm ci"),
    ("npm-shrinkwrap.json", "npm ci"),
];

/// The install for a folder no lockfile above names: npm's, without writing a lockfile into the repository.
const UNLOCKED: &str = "npm install --no-package-lock";

/// How many lines of a failed install's output the error keeps.
const OUTPUT_LINES: usize = 20;

/// Where to install the packages of `directory` (relative to `root`, `.` for the root) and with which command: in the
/// folder of the nearest lockfile at or above it within the repository, else in the directory itself.
pub fn install_plan(root: &Path, directory: &str) -> (String, &'static str) {
    let start = if directory == "." {
        String::new()
    } else {
        directory.trim_matches('/').to_owned()
    };
    let mut folder = start.clone();
    loop {
        let found = LOCKFILES.iter().find(|(file, _)| root.join(&folder).join(file).is_file());
        if let Some((_, command)) = found {
            return (if folder.is_empty() { ".".into() } else { folder }, command);
        }
        if folder.is_empty() {
            break;
        }
        folder = folder.rsplit_once('/').map(|(parent, _)| parent.to_owned()).unwrap_or_default();
    }
    (if start.is_empty() { ".".into() } else { start }, UNLOCKED)
}

/// The repository the window shows.
fn shown(app: &AppHandle) -> Result<PathBuf, String> {
    crate::shown_root(app).ok_or_else(|| text("請先開啟一個專案。", "Open a repository first.").into())
}

/// Installs the packages of `directory` once the person agrees to the exact command (or agreed to it before), and
/// clears the extraction cache, which can't tell that packages were installed, for the page to extract again.
#[tauri::command]
pub async fn install_packages(app: AppHandle, directory: String) -> Result<(), String> {
    let root = shown(&app)?;
    let (folder, command) = install_plan(&root, &directory);
    if !choices::agreed(&root, &folder, command) {
        let agreed = app
            .dialog()
            .message(if language::chinese() {
                format!("Driftmap 會在 {folder} 執行：\n\n{command}\n\n安裝套件時會執行套件自己的安裝腳本，只在信任這個專案時同意。這個專案之後執行同一個指令不會再問。")
            } else {
                format!("Driftmap will run, in {folder}:\n\n{command}\n\nInstalling runs the packages' own install scripts: agree only if you trust the repository. It won't ask again for the same command here.")
            })
            .title(text("安裝套件？", "Install the packages?"))
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(text("安裝", "Install").into(), text("取消", "Cancel").into()))
            .blocking_show();
        if !agreed {
            return Ok(());
        }
        choices::agree(&root, &folder, command)?;
    }
    let place = root.join(&folder);
    let started = std::time::Instant::now();
    let installed = tauri::async_runtime::spawn_blocking(move || run(&place, command))
        .await
        .map_err(|error| error.to_string())
        .and_then(|result| result);
    crate::diagnostics::timed(
        "install",
        started,
        &installed,
        serde_json::json!({"folder": folder, "command": command}),
    );
    installed?;
    cache::clear_extractions(&root)
}

/// Runs `command` in `folder` with the person's own toolchain; its last lines of output when it fails.
fn run(folder: &Path, command: &str) -> Result<(), String> {
    let words: Vec<&str> = command.split(' ').collect();
    let mut process = if cfg!(windows) {
        // npm, pnpm and yarn are batch files on Windows, which only cmd runs.
        let mut process = Command::new("cmd");
        process.arg("/C").args(&words);
        process
    } else {
        let mut process = Command::new(words[0]);
        process.args(&words[1..]);
        process
    };
    hide_window(&mut process);
    let output = process
        .current_dir(folder)
        .envs(environment::login())
        .stdin(Stdio::null())
        .output()
        .map_err(|error| {
            if language::chinese() {
                format!("{command} 無法執行（找不到 {}？）：{error}", words[0])
            } else {
                format!("{command} could not run ({} not found?): {error}", words[0])
            }
        })?;
    if output.status.success() {
        return Ok(());
    }
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let lines: Vec<&str> = text.lines().collect();
    let tail = lines[lines.len().saturating_sub(OUTPUT_LINES)..].join("\n");
    Err(if language::chinese() {
        format!("{command} 失敗：\n{tail}")
    } else {
        format!("{command} failed:\n{tail}")
    })
}

#[cfg(windows)]
fn hide_window(process: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    process.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_window(_: &mut Command) {}

/// The parts the repository's architecture leaves out, by input path.
#[tauri::command]
pub fn skipped_parts(app: AppHandle) -> Vec<String> {
    shown(&app).map(|root| choices::skipped(&root)).unwrap_or_default()
}

/// Leaves the part read from `subject` out of the architecture, or takes it back in (`skip` false), and writes the
/// definitions again without it, for the page to extract again. With `report`, a failure is shown in a dialog,
/// for a page with nowhere of its own to say it.
#[tauri::command]
pub async fn skip_part(app: AppHandle, subject: String, skip: bool, report: Option<bool>) -> Result<(), String> {
    let result = set_skip(&app, &subject, skip).await;
    if report == Some(true) {
        crate::report(&app, result);
        return Ok(());
    }
    result
}

async fn set_skip(app: &AppHandle, subject: &str, skip: bool) -> Result<(), String> {
    crate::diagnostics::record("skip", serde_json::json!({"subject": subject, "skip": skip}));
    let root = shown(app)?;
    choices::set_skipped(&root, subject, skip)?;
    setup::rewrite_definitions(app, &root, |_| {}).await
}

/// Sets the repository up again from scratch, once the person agrees: what the File menu's item does, a failure shown
/// in a dialog as there.
#[tauri::command]
pub async fn reset_repository(app: AppHandle) {
    crate::report(&app, crate::rewrite(&app).await);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_nearest_lockfile_names_where_and_how_to_install() {
        let root = std::env::temp_dir().join(format!("driftmap-install-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for folder in ["desktop/src", "website", "apps/web"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
        }
        std::fs::write(root.join("desktop/package-lock.json"), "{}").unwrap();
        std::fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
        assert_eq!(install_plan(&root, "desktop"), ("desktop".into(), "npm ci"));
        assert_eq!(install_plan(&root, "desktop/src"), ("desktop".into(), "npm ci"));
        assert_eq!(install_plan(&root, "apps/web"), (".".into(), "pnpm install --frozen-lockfile"));
        std::fs::remove_file(root.join("pnpm-lock.yaml")).unwrap();
        assert_eq!(install_plan(&root, "website"), ("website".into(), UNLOCKED));
        assert_eq!(install_plan(&root, "."), (".".into(), UNLOCKED));
        let _ = std::fs::remove_dir_all(root);
    }
}
