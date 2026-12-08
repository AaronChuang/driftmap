//! Driftmap's desktop app: opens a repository, sets up its projections on the first open, and shows the viewer that
//! the bundled `projections` CLI serves for it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod environment;
mod recent;
mod setup;
mod viewer;

use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// The start page's URL, to return to it from a viewer.
struct StartPage(Url);

/// The address a viewer page's "Repositories" button opens, which the window turns into a return to the start page.
const START_LINK: &str = "driftmap://start";

/// What each viewer page (served from 127.0.0.1) gets: a button back to the repositories, and `driftmapSaveFile`,
/// which saves the PNG a diagram's "Save PNG" draws where the person chooses.
const VIEWER_SCRIPT: &str = include_str!("viewer-tools.js");

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(viewer::Viewer::default())
        .invoke_handler(tauri::generate_handler![choose_repository, open_repository, recent_repositories, save_file])
        .setup(|app| {
            let handle = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Driftmap")
                .inner_size(1440.0, 900.0)
                .min_inner_size(900.0, 600.0)
                .initialization_script(VIEWER_SCRIPT)
                .on_navigation(move |url| {
                    if url.as_str().trim_end_matches('/') != START_LINK {
                        return true;
                    }
                    let handle = handle.clone();
                    tauri::async_runtime::spawn(async move { show_start(&handle) });
                    false
                })
                .build()?;
            app.manage(StartPage(window.url()?));
            let open = MenuItemBuilder::with_id("open", "Open Repository…").accelerator("CmdOrCtrl+O").build(app)?;
            let start = MenuItemBuilder::with_id("start", "Start Page").accelerator("CmdOrCtrl+Shift+O").build(app)?;
            let application = SubmenuBuilder::new(app, "Driftmap").about(None).separator().quit().build()?;
            let file = SubmenuBuilder::new(app, "File").item(&open).item(&start).separator().close_window().build()?;
            let edit = SubmenuBuilder::new(app, "Edit")
                .undo()
                .redo()
                .separator()
                .cut()
                .copy()
                .paste()
                .select_all()
                .build()?;
            app.set_menu(MenuBuilder::new(app).items(&[&application, &file, &edit]).build()?)?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { report(&app, choose(&app).await) });
            }
            "start" => show_start(app),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("Driftmap could not start");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<viewer::Viewer>().stop();
        }
    });
}

/// Stops the viewer and shows the start page.
fn show_start(app: &AppHandle) {
    app.state::<viewer::Viewer>().stop();
    if let (Some(window), Some(page)) = (app.get_webview_window("main"), app.try_state::<StartPage>()) {
        let _ = window.navigate(page.0.clone());
        let _ = window.set_title("Driftmap");
    }
}

/// Asks for a repository folder and opens it.
#[tauri::command]
async fn choose_repository(app: AppHandle) -> Result<(), String> {
    choose(&app).await
}

/// Opens a repository from the recent list.
#[tauri::command]
async fn open_repository(app: AppHandle, path: String) -> Result<(), String> {
    open(&app, Path::new(&path)).await
}

/// Saves a file a viewer page hands over (base64 `data`) where the person chooses; the path, or none when they cancel.
#[tauri::command]
async fn save_file(app: AppHandle, name: String, data: String) -> Result<Option<String>, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|error| error.to_string())?;
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Ok(downloads) = app.path().download_dir() {
        dialog = dialog.set_directory(downloads);
    }
    let Some(path) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, bytes).map_err(|error| format!("{} could not be written: {error}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

/// The repositories opened before, newest first.
#[tauri::command]
fn recent_repositories(app: AppHandle) -> Vec<String> {
    recent::list(&app).into_iter().map(|entry| entry.path).collect()
}

async fn choose(app: &AppHandle) -> Result<(), String> {
    let Some(folder) = app.dialog().file().set_title("Open a repository").blocking_pick_folder() else {
        return Ok(());
    };
    let folder = folder.into_path().map_err(|error| error.to_string())?;
    open(app, &folder).await
}

/// Opens the repository holding `folder`: asks to trust it the first time, sets up its projections when it has none,
/// starts its viewer and shows it.
async fn open(app: &AppHandle, folder: &Path) -> Result<(), String> {
    let root = repository_root(folder)?;
    if !recent::trusted(app, &root) && !confirm_trust(app, &root) {
        return Ok(());
    }
    recent::remember(app, &root);
    status(app, "Checking the repository's projections…");
    setup::ensure_definitions(app, &root, |text| status(app, text)).await?;
    status(app, "Starting the viewer…");
    let projection = setup::review_projection(&root);
    let url = app.state::<viewer::Viewer>().start(app, &root, projection.as_deref()).await?;
    let url = Url::parse(&url).map_err(|error| format!("The viewer gave an invalid address {url}: {error}"))?;
    let window = app.get_webview_window("main").ok_or("The main window is missing")?;
    window.navigate(url).map_err(|error| error.to_string())?;
    let name = root.file_name().map_or_else(|| root.display().to_string(), |name| name.to_string_lossy().into_owned());
    let _ = window.set_title(&format!("{name} — Driftmap"));
    Ok(())
}

/// The top of the Git repository holding `folder`.
fn repository_root(folder: &Path) -> Result<PathBuf, String> {
    let output = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(folder)
        .envs(environment::login())
        .output()
        .map_err(|error| format!("Git is needed to open a repository, and it could not run: {error}"))?;
    if !output.status.success() {
        return Err(format!("{} is not in a Git repository", folder.display()));
    }
    Ok(PathBuf::from(String::from_utf8_lossy(&output.stdout).trim()))
}

/// Whether the person trusts the repository: extracting builds it with its own toolchain, which runs its code.
fn confirm_trust(app: &AppHandle, root: &Path) -> bool {
    app.dialog()
        .message(format!(
            "To draw {}, Driftmap builds its projects with their own .NET and Node.js toolchains, which runs code from the repository (its build scripts and MSBuild targets, for example).\n\nOpen it only if you trust it.",
            root.display()
        ))
        .title("Trust this repository?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Trust and Open".into(), "Cancel".into()))
        .blocking_show()
}

fn status(app: &AppHandle, text: &str) {
    let _ = app.emit("status", text);
}

/// Shows a failure from the menu, where no page waits for the result.
fn report(app: &AppHandle, result: Result<(), String>) {
    if let Err(error) = result {
        status(app, "");
        app.dialog()
            .message(error)
            .title("Driftmap")
            .kind(MessageDialogKind::Error)
            .show(|_| {});
    }
}
