//! Driftmap 0.2.0's .NET extractions added a folder of their own to the person's Windows PATH every time they ran (the
//! .NET SDK's first-run step adds its global tools folder), which could grow it past what Windows reads and break every
//! tool that relies on it. On Windows the app takes those entries out of the user's PATH as it starts, and says how many
//! it took out; every other entry stays as it was, its type (an expandable string) too.

use tauri::AppHandle;

/// The entries an extraction added: its `.dotnet\tools` folder inside a temporary extraction directory.
#[cfg_attr(not(windows), allow(dead_code))]
const ADDED: &str = r"\\projections-extraction-[^\\]+\\\.projections-dotnet-";

/// Takes the entries `ADDED` matches out of the user's PATH, in the registry, by PowerShell, which reads and writes the
/// value with its own type and characters; prints how many it took out.
#[cfg_attr(not(windows), allow(dead_code))]
fn script() -> String {
    format!(
        "$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true); \
         if ($null -eq $key) {{ '0'; exit }}; \
         $path = $key.GetValue('Path', $null, 'DoNotExpandEnvironmentNames'); \
         if ($null -eq $path) {{ '0'; exit }}; \
         $kind = $key.GetValueKind('Path'); \
         $entries = @($path -split ';'); \
         $kept = @($entries | Where-Object {{ $_ -notmatch '{ADDED}' }}); \
         $removed = $entries.Count - $kept.Count; \
         if ($removed -gt 0) {{ $key.SetValue('Path', ($kept -join ';'), $kind) }}; \
         $key.Close(); \
         Write-Output $removed"
    )
}

/// Cleans the user's PATH in the background as the app starts, and tells the person when it took entries out: programs
/// started before see the old PATH until they sign out and in again.
#[cfg(windows)]
pub fn repair(app: &AppHandle) {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

    use crate::language;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(output) = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script()])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            return;
        };
        let removed: usize = String::from_utf8_lossy(&output.stdout).trim().parse().unwrap_or(0);
        crate::diagnostics::record("path-repair", serde_json::json!({"removed": removed}));
        if removed == 0 {
            return;
        }
        let message = if language::chinese() {
            format!(
                "Driftmap 0.2.0 抽取 .NET 專案時，會把暫存資料夾加進你的使用者 PATH。剛剛已清掉 {removed} 筆，其他項目都沒動。\n\n已經開著的終端機與程式還在用舊的 PATH：請登出再登入一次（或重新開機）。"
            )
        } else {
            format!(
                "Driftmap 0.2.0 added temporary folders to your user PATH as it extracted .NET projects. It just took {removed} of them out and left the rest as they were.\n\nTerminals and programs already open still have the old PATH: sign out and in again (or restart)."
            )
        };
        app.dialog()
            .message(message)
            .title("Driftmap")
            .kind(MessageDialogKind::Info)
            .show(|_| {});
    });
}

#[cfg(not(windows))]
pub fn repair(_: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_extractions_dotnet_folder_matches() {
        let pattern = regex_lite(ADDED);
        assert!(pattern(r"C:\Temp\projections-extraction-ab12\.projections-dotnet-9f\.dotnet\tools"));
        assert!(!pattern(r"D:\tools\.dotnet\tools"));
        assert!(!pattern(r"C:\Program Files\nodejs\"));
        assert!(script().contains(ADDED), "the script filters by the pattern");
    }

    /// The pattern as PowerShell's `-match` reads it, for its two forms here: literal text, `[^\\]+` and escapes.
    fn regex_lite(pattern: &str) -> impl Fn(&str) -> bool {
        let (head, rest) = pattern.split_once(r"[^\\]+").expect("the pattern has a folder name");
        let unescape = |text: &str| text.replace(r"\\", "\\").replace(r"\.", ".");
        let (head, tail) = (unescape(head), unescape(rest));
        move |text: &str| {
            text.match_indices(&head).any(|(at, _)| {
                let after = &text[at + head.len()..];
                after.find('\\').is_some_and(|end| end > 0 && after[end..].starts_with(&tail))
            })
        }
    }
}
