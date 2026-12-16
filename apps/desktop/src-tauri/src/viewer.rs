//! The viewer the bundled `projections` CLI serves for the open repository.

use std::path::Path;
use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};

use crate::environment;
use crate::language;

/// The running viewer process, if this app started one.
#[derive(Default)]
pub struct Viewer(Mutex<Option<CommandChild>>);

impl Viewer {
    /// Starts the viewer for `root`, stopping the one shown before, and returns its page's URL. It runs with trust,
    /// which the person gave when they opened the repository, and shows `projection`'s current state when given.
    pub async fn start(&self, app: &AppHandle, root: &Path, projection: Option<&str>) -> Result<String, String> {
        let started = std::time::Instant::now();
        let result = self.launch(app, root, projection).await;
        crate::diagnostics::timed("viewer", started, &result, serde_json::json!({}));
        result
    }

    async fn launch(&self, app: &AppHandle, root: &Path, projection: Option<&str>) -> Result<String, String> {
        self.stop();
        let mut args = vec!["view", "--trust"];
        if let Some(projection) = projection {
            args.extend(["-p", projection, "--choice", "now"]);
        }
        let (mut events, child) = app
            .shell()
            .sidecar("projections")
            .map_err(|error| error.to_string())?
            .args(args)
            .current_dir(root)
            .envs(environment::login())
            .spawn()
            .map_err(|error| {
                if language::chinese() {
                    format!("檢視器無法啟動：{error}")
                } else {
                    format!("The viewer could not start: {error}")
                }
            })?;
        *self.0.lock().expect("viewer lock") = Some(child);
        // `projections view` prints the page's URL first, then serves until it is stopped. When a viewer already runs
        // for the repository (one an earlier run of the app left behind), it prints that viewer's URL and exits.
        let mut errors = String::new();
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let line = String::from_utf8_lossy(&line).trim().to_owned();
                    let Some(start) = line.find("http://") else {
                        errors.push_str(&line);
                        errors.push('\n');
                        continue;
                    };
                    if start > 0 {
                        self.0.lock().expect("viewer lock").take();
                    }
                    // Keep reading its output, so a full pipe never blocks it, and record what it says.
                    tauri::async_runtime::spawn(async move {
                        while let Some(event) = events.recv().await {
                            record_output(event);
                        }
                    });
                    return Ok(line[start..].to_owned());
                }
                CommandEvent::Stderr(line) => errors.push_str(&String::from_utf8_lossy(&line)),
                CommandEvent::Error(error) => errors.push_str(&error),
                CommandEvent::Terminated(_) => break,
                _ => {}
            }
        }
        self.0.lock().expect("viewer lock").take();
        let errors = errors.trim();
        Err(match (errors.is_empty(), language::chinese()) {
            (true, true) => "檢視器在準備好之前就停止了，沒有說明原因。".to_owned(),
            (true, false) => "The viewer stopped before it was ready, without saying why.".to_owned(),
            (false, true) => format!("檢視器在準備好之前就停止了：\n{errors}"),
            (false, false) => format!("The viewer stopped before it was ready:\n{errors}"),
        })
    }

    /// Stops the viewer this app started, if it runs.
    pub fn stop(&self) {
        if let Some(child) = self.0.lock().expect("viewer lock").take() {
            terminate(child);
        }
    }
}

/// Asks the viewer to stop, so it removes its record and stops its extractions; Windows has no such request.
#[cfg(unix)]
fn terminate(child: CommandChild) {
    // SAFETY: `kill` only sends a signal to the process ID the child was started with.
    unsafe {
        libc::kill(child.pid() as libc::pid_t, libc::SIGTERM);
    }
}

#[cfg(not(unix))]
fn terminate(child: CommandChild) {
    let _ = child.kill();
}

/// Records what the viewer says once it serves: each line it writes, and how it ended.
fn record_output(event: CommandEvent) {
    let (stream, line) = match event {
        CommandEvent::Stdout(line) => ("stdout", String::from_utf8_lossy(&line).trim().to_owned()),
        CommandEvent::Stderr(line) => ("stderr", String::from_utf8_lossy(&line).trim().to_owned()),
        CommandEvent::Error(error) => ("error", error),
        CommandEvent::Terminated(payload) => ("exit", format!("{:?} {:?}", payload.code, payload.signal)),
        _ => return,
    };
    if !line.is_empty() {
        crate::diagnostics::record("viewer.output", serde_json::json!({"stream": stream, "line": line}));
    }
}
