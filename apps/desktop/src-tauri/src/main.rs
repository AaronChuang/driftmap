//! Driftmap's desktop app: opens a repository, sets up its projections on the first open, and shows the viewer that
//! the bundled `projections` CLI serves for it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cache;
mod choices;
mod diagnostics;
mod environment;
mod language;
mod page;
mod path_repair;
mod recent;
mod repair;
mod setup;
mod viewer;
mod written;

use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::language::{Language, text};

/// The start page's URL, to return to it from a viewer, as the page reports it once loaded (`note_start_page`). Each
/// platform's webview serves the app from its own address, and the window's URL can't stand for it: on Windows it is
/// still `about:blank` when the window is built, and going back to that showed an empty page.
#[derive(Default)]
struct StartPage(std::sync::Mutex<Option<Url>>);

/// The repository the viewer shows, if one is open.
#[derive(Default)]
struct Shown(std::sync::Mutex<Option<PathBuf>>);

/// The query parameter that tells a viewer page the language to speak; it keeps it for the pages after.
const LOCALE_PARAMETER: &str = "driftmap-locale";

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
        .manage(Shown::default())
        .manage(StartPage::default())
        .manage(page::Server::default())
        .invoke_handler(tauri::generate_handler![
            choose_repository,
            open_repository,
            recent_repositories,
            save_file,
            current_language,
            note_start_page,
            page::viewer_api,
            page::merge_base,
            repair::install_packages,
            repair::skipped_parts,
            repair::skip_part,
            repair::reset_repository,
            diagnostics::diagnostics_record
        ])
        .setup(|app| {
            language::load(app.handle());
            diagnostics::start(app.handle());
            path_repair::repair(app.handle());
            let handle = app.handle().clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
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
            app.set_menu(menu(app.handle())?)?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { report(&app, choose(&app).await) });
            }
            "start" => show_start(app),
            "rewrite" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { report(&app, rewrite(&app).await) });
            }
            "own-page" => choose_own_page(app),
            "export-diagnostics" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { report(&app, diagnostics::export(&app)) });
            }
            "language-zh" => choose_language(app, Language::Chinese),
            "language-en" => choose_language(app, Language::English),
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

/// The app's menus, in the language now.
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let open = MenuItemBuilder::with_id("open", text("開啟專案…", "Open Repository…"))
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let start = MenuItemBuilder::with_id("start", text("起始頁", "Start Page"))
        .accelerator("CmdOrCtrl+Shift+O")
        .build(app)?;
    let rewrite = MenuItemBuilder::with_id("rewrite", text("重新分析這個專案…", "Analyze This Repository Again…")).build(app)?;
    let own = CheckMenuItemBuilder::with_id("own-page", text("改用 viewer 的頁面顯示", "Show on the Viewer's Page"))
        .checked(!page::chosen())
        .build(app)?;
    let chinese = language::chinese();
    let zh = CheckMenuItemBuilder::with_id("language-zh", "繁體中文")
        .checked(chinese)
        .build(app)?;
    let en = CheckMenuItemBuilder::with_id("language-en", "English")
        .checked(!chinese)
        .build(app)?;
    let application = SubmenuBuilder::new(app, "Driftmap")
        .about(None)
        .separator()
        .quit_with_text(text("結束 Driftmap", "Quit Driftmap"))
        .build()?;
    let file = SubmenuBuilder::new(app, text("檔案", "File"))
        .item(&open)
        .item(&start)
        .item(&rewrite)
        .item(&own)
        .separator()
        .close_window_with_text(text("關閉視窗", "Close Window"))
        .build()?;
    let edit = SubmenuBuilder::new(app, text("編輯", "Edit"))
        .undo_with_text(text("還原", "Undo"))
        .redo_with_text(text("重做", "Redo"))
        .separator()
        .cut_with_text(text("剪下", "Cut"))
        .copy_with_text(text("拷貝", "Copy"))
        .paste_with_text(text("貼上", "Paste"))
        .select_all_with_text(text("全選", "Select All"))
        .build()?;
    let languages = SubmenuBuilder::new(app, text("語言", "Language")).item(&zh).item(&en).build()?;
    let export = MenuItemBuilder::with_id("export-diagnostics", text("匯出診斷記錄…", "Export Diagnostic Log…")).build(app)?;
    let help = SubmenuBuilder::new(app, text("說明", "Help")).item(&export).build()?;
    MenuBuilder::new(app)
        .items(&[&application, &file, &edit, &languages, &help])
        .build()
}

/// Speaks `language` from now on: the menus, the start page, and the viewer page shown, which reloads in it.
fn choose_language(app: &AppHandle, chosen: Language) {
    language::choose(app, chosen);
    if let Ok(menu) = menu(app) {
        let _ = app.set_menu(menu);
    }
    let _ = app.emit("language", chosen.tag());
    let Some(window) = app.get_webview_window("main") else { return };
    if let Ok(url) = window.url()
        && (url.host_str() == Some("127.0.0.1") || page::is_own(&url))
    {
        let _ = window.navigate(localized(url));
    }
}

/// `url` with the language now, for a viewer page to speak it.
fn localized(mut url: Url) -> Url {
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(key, _)| key != LOCALE_PARAMETER)
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    url.query_pairs_mut()
        .clear()
        .extend_pairs(kept)
        .append_pair(LOCALE_PARAMETER, language::current().tag());
    url
}

/// Notes the start page's address, which it reports once loaded, for the way back to it.
#[tauri::command]
fn note_start_page(app: AppHandle, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|error| error.to_string())?;
    *app.state::<StartPage>().0.lock().expect("start page lock") = Some(url);
    Ok(())
}

/// The language the start page speaks, as a BCP 47 tag.
#[tauri::command]
fn current_language() -> &'static str {
    language::current().tag()
}

/// The repository the viewer shows, if one is open.
fn shown_root(app: &AppHandle) -> Option<PathBuf> {
    app.state::<Shown>().0.lock().expect("shown lock").clone()
}

/// Where the window shows the open repository (`page::address`), if one is open.
fn shown_address(app: &AppHandle) -> Option<Url> {
    let opened = app.state::<page::Server>().opened()?;
    let start = app.state::<StartPage>().0.lock().expect("start page lock").clone();
    Some(page::address(&opened, start.as_ref()))
}

/// Switches between Driftmap's own page and the viewer's, and shows the open repository on the page now chosen.
fn choose_own_page(app: &AppHandle) {
    page::choose(!page::chosen());
    if let Ok(menu) = menu(app) {
        let _ = app.set_menu(menu);
    }
    if let (Some(window), Some(url)) = (app.get_webview_window("main"), shown_address(app)) {
        let _ = window.navigate(localized(url));
    }
}

/// Stops the viewer and shows the start page.
fn show_start(app: &AppHandle) {
    app.state::<viewer::Viewer>().stop();
    app.state::<page::Server>().clear();
    app.state::<Shown>().0.lock().expect("shown lock").take();
    let page = app.state::<StartPage>().0.lock().expect("start page lock").clone();
    if let (Some(window), Some(page)) = (app.get_webview_window("main"), page) {
        let _ = window.navigate(page);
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
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|error| error.to_string())?;
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Ok(downloads) = app.path().download_dir() {
        dialog = dialog.set_directory(downloads);
    }
    let Some(path) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, bytes).map_err(|error| {
        if language::chinese() {
            format!("無法寫入 {}：{error}", path.display())
        } else {
            format!("{} could not be written: {error}", path.display())
        }
    })?;
    Ok(Some(path.display().to_string()))
}

/// The repositories opened before, newest first.
#[tauri::command]
fn recent_repositories(app: AppHandle) -> Vec<String> {
    recent::list(&app).into_iter().map(|entry| entry.path).collect()
}

async fn choose(app: &AppHandle) -> Result<(), String> {
    let Some(folder) = app
        .dialog()
        .file()
        .set_title(text("開啟專案", "Open a repository"))
        .blocking_pick_folder()
    else {
        return Ok(());
    };
    let folder = folder.into_path().map_err(|error| error.to_string())?;
    open(app, &folder).await
}

/// Opens the repository holding `folder`: asks to trust it the first time, sets up its projections when it has none,
/// starts its viewer and shows it.
async fn open(app: &AppHandle, folder: &Path) -> Result<(), String> {
    let started = std::time::Instant::now();
    let result = open_shown(app, folder).await;
    diagnostics::timed(
        "open",
        started,
        &result,
        serde_json::json!({"folder": folder.display().to_string()}),
    );
    result
}

async fn open_shown(app: &AppHandle, folder: &Path) -> Result<(), String> {
    let root = repository_root(folder)?;
    if !recent::trusted(app, &root) && !confirm_trust(app, &root) {
        return Ok(());
    }
    recent::remember(app, &root);
    status(app, text("正在檢查專案的 projections…", "Checking the repository's projections…"));
    let started = std::time::Instant::now();
    let setup = setup::ensure_definitions(app, &root, |text| status(app, text)).await;
    diagnostics::timed("setup", started, &setup, serde_json::json!({"root": root.display().to_string()}));
    setup?;
    status(app, text("正在啟動檢視器…", "Starting the viewer…"));
    let projection = setup::review_projection(&root);
    let url = app.state::<viewer::Viewer>().start(app, &root, projection.as_deref()).await?;
    *app.state::<Shown>().0.lock().expect("shown lock") = Some(root.clone());
    let url = Url::parse(&url).map_err(|error| format!("The viewer gave an invalid address {url}: {error}"))?;
    app.state::<page::Server>().set(page::Opened {
        page: url,
        projection,
        root: root.clone(),
    });
    let window = app.get_webview_window("main").ok_or("The main window is missing")?;
    window
        .navigate(localized(shown_address(app).ok_or("No repository is open")?))
        .map_err(|error| error.to_string())?;
    let name = root
        .file_name()
        .map_or_else(|| root.display().to_string(), |name| name.to_string_lossy().into_owned());
    let _ = window.set_title(&format!("{name} — Driftmap"));
    Ok(())
}

/// Finds the shown repository's projects again, writes Driftmap's definitions for them anew and clears its cached
/// extractions, then opens it again: the fix for definitions an earlier setup got wrong, or for a cached extraction of
/// the working tree that something its key doesn't see has outdated, once the person agrees.
async fn rewrite(app: &AppHandle) -> Result<(), String> {
    let Some(root) = shown_root(app) else {
        return Err(text("請先開啟一個專案。", "Open a repository first.").into());
    };
    let agreed = app
        .dialog()
        .message(if language::chinese() {
            format!(
                "Driftmap 會重新尋找 {} 裡的專案，覆寫 .projections 裡它產生的設定，清掉這個專案的抽取快取與上次的結果，然後重新開啟並從頭分析一次。專案的程式碼與其他檔案不會被動到；略過的部分與同意過的安裝指令也會保留。",
                root.display()
            )
        } else {
            format!(
                "Driftmap finds the projects in {} again, rewrites the definitions it wrote in .projections, clears the repository's cached extractions and last results, and opens it again, analyzing it afresh. The repository's code and other files are left as they are, and so are the parts left out and the installs agreed to.",
                root.display()
            )
        })
        .title(text("重新分析這個專案？", "Analyze this repository again?"))
        .buttons(MessageDialogButtons::OkCancelCustom(
            text("重新分析", "Analyze Again").into(),
            text("取消", "Cancel").into(),
        ))
        .blocking_show();
    if !agreed {
        return Ok(());
    }
    // On the start page, which shows what the setup is doing.
    show_start(app);
    diagnostics::record("reset", serde_json::json!({"root": root.display().to_string()}));
    setup::rewrite_definitions(app, &root, |text| status(app, text)).await?;
    cache::clear_extractions(&root)?;
    cache::clear_last(&root)?;
    open(app, &root).await
}

/// The top of the Git repository holding `folder`.
fn repository_root(folder: &Path) -> Result<PathBuf, String> {
    let output = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(folder)
        .envs(environment::login())
        .output()
        .map_err(|error| {
            if language::chinese() {
                format!("開啟專案需要 Git，但 Git 無法執行：{error}")
            } else {
                format!("Git is needed to open a repository, and it could not run: {error}")
            }
        })?;
    if !output.status.success() {
        let reason = String::from_utf8_lossy(&output.stderr);
        if let Some(command) = safe_directory_command(&reason) {
            return Err(if language::chinese() {
                format!(
                    "Git 拒絕讀取 {}：這個資料夾的擁有者不是目前的使用者（例如放在 WSL 裡的專案），Git 預設不信任它。\n\n在終端機執行下面這行，把它加進 Git 的信任清單，再開一次：\n\n{command}",
                    folder.display()
                )
            } else {
                format!(
                    "Git refuses to read {}: the folder is owned by another user (a project inside WSL, for example), which Git does not trust by default.\n\nRun this in a terminal to trust it, then open it again:\n\n{command}",
                    folder.display()
                )
            });
        }
        return Err(if language::chinese() {
            format!("{} 不在 Git repository 裡", folder.display())
        } else {
            format!("{} is not in a Git repository", folder.display())
        });
    }
    Ok(PathBuf::from(String::from_utf8_lossy(&output.stdout).trim()))
}

/// The command Git suggests when it refuses a repository another user owns (`safe.directory`), if that is why it failed.
fn safe_directory_command(stderr: &str) -> Option<String> {
    if !stderr.contains("dubious ownership") {
        return None;
    }
    stderr
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("git config") && line.contains("safe.directory"))
        .map(str::to_owned)
}

/// Whether the person trusts the repository: extracting builds it with its own toolchain, which runs its code.
fn confirm_trust(app: &AppHandle, root: &Path) -> bool {
    app.dialog()
        .message(if language::chinese() {
            format!(
                "為了畫出 {} 的架構，Driftmap 會用它自己的 .NET 與 Node.js 工具鏈建置專案，這會執行 repository 裡的程式碼（例如建置腳本與 MSBuild targets）。\n\n只開啟你信任的專案。",
                root.display()
            )
        } else {
            format!(
                "To draw {}, Driftmap builds its projects with their own .NET and Node.js toolchains, which runs code from the repository (its build scripts and MSBuild targets, for example).\n\nOpen it only if you trust it.",
                root.display()
            )
        })
        .title(text("信任這個專案？", "Trust this repository?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            text("信任並開啟", "Trust and Open").into(),
            text("取消", "Cancel").into(),
        ))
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

#[cfg(test)]
mod tests {
    use super::safe_directory_command;

    #[test]
    fn a_repository_another_user_owns_gets_the_command_git_suggests() {
        let stderr = "fatal: detected dubious ownership in repository at '//wsl.localhost/Ubuntu/home/dev/shop'\n\
            '//wsl.localhost/Ubuntu/home/dev/shop' is owned by:\n\t'S-1-5-21-1'\nbut the current user is:\n\t'S-1-5-21-2'\n\
            To add an exception for this directory, call:\n\n\
            \tgit config --global --add safe.directory '%(prefix)///wsl.localhost/Ubuntu/home/dev/shop'\n";
        assert_eq!(
            safe_directory_command(stderr).as_deref(),
            Some("git config --global --add safe.directory '%(prefix)///wsl.localhost/Ubuntu/home/dev/shop'")
        );
        assert_eq!(
            safe_directory_command("fatal: not a git repository (or any of the parent directories): .git\n"),
            None
        );
    }
}
