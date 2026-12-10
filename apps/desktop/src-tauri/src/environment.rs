//! The environment the CLI and Git run with. An app opened from the Finder gets only the system's PATH, without the
//! `dotnet`, `node` and `git` the person installed (Homebrew, nvm, the .NET installer), so on macOS it is read from
//! their login shell, as a terminal would set it.

use std::sync::OnceLock;

/// Variables to set for every process the app starts; empty where the app's own environment already has them.
pub fn login() -> Vec<(String, String)> {
    static LOGIN: OnceLock<Vec<(String, String)>> = OnceLock::new();
    LOGIN.get_or_init(read).clone()
}

#[cfg(target_os = "macos")]
fn read() -> Vec<(String, String)> {
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::Duration;

    const MARK: &str = "__DRIFTMAP_ENVIRONMENT__";
    const NAMES: [&str; 3] = ["PATH", "DOTNET_ROOT", "NUGET_PACKAGES"];
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let script = NAMES
        .map(|name| format!("printf '{MARK}%s={MARK}%s{MARK}' {name} \"${name}\""))
        .join("; ");
    let (send, receive) = mpsc::channel();
    // An interactive login shell reads the files people put their PATH in; a shell that waits on input is abandoned.
    std::thread::spawn(move || {
        let output = Command::new(shell)
            .args(["-ilc", &script])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        let _ = send.send(output);
    });
    let Ok(Ok(output)) = receive.recv_timeout(Duration::from_secs(5)) else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&output.stdout);
    text.split(MARK)
        .collect::<Vec<_>>()
        .windows(2)
        .filter_map(|pair| {
            let name = pair[0].strip_suffix('=')?;
            (NAMES.contains(&name) && !pair[1].is_empty()).then(|| (name.to_owned(), pair[1].to_owned()))
        })
        .collect()
}

#[cfg(not(target_os = "macos"))]
fn read() -> Vec<(String, String)> {
    Vec::new()
}
