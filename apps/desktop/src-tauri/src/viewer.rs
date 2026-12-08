//! The viewer the bundled `projections` CLI serves for the open repository.

use std::path::Path;
use std::sync::Mutex;

use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};

use crate::environment;

/// The running viewer process, if this app started one.
#[derive(Default)]
pub struct Viewer(Mutex<Option<CommandChild>>);

impl Viewer {
    /// Starts the viewer for `root`, stopping the one shown before, and returns its page's URL. It runs with trust,
    /// which the person gave when they opened the repository, and shows `projection`'s current state when given.
    pub async fn start(&self, app: &AppHandle, root: &Path, projection: Option<&str>) -> Result<String, String> {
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
            .map_err(|error| format!("The viewer could not start: {error}"))?;
        *self.0.lock().expect("viewer lock") = Some(child);
        // `projections view` prints the page's URL first, then serves until it is stopped.
        let mut errors = String::new();
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let line = String::from_utf8_lossy(&line).trim().to_owned();
                    if line.starts_with("http://") {
                        // Keep reading its output, so a full pipe never blocks it.
                        tauri::async_runtime::spawn(async move { while events.recv().await.is_some() {} });
                        return Ok(line);
                    }
                }
                CommandEvent::Stderr(line) => errors.push_str(&String::from_utf8_lossy(&line)),
                CommandEvent::Error(error) => errors.push_str(&error),
                CommandEvent::Terminated(_) => break,
                _ => {}
            }
        }
        self.0.lock().expect("viewer lock").take();
        Err(format!("The viewer stopped before it was ready:\n{}", errors.trim()))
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
