//! The bundled CLI's extraction cache for a repository, which setting the repository up again clears: what it extracted
//! from the working tree is reused while the tree and its lockfiles stay the same, so a run that read something else
//! that changed (dependencies installed without a lockfile change, regenerated build outputs) is extracted again.

use std::path::{Path, PathBuf};
use std::process::Command;

use sha2::{Digest, Sha256};

use crate::environment;

/// Deletes the CLI's cached extractions of the repository at `root`, as the CLI names it: by its Git common directory.
/// The last results the viewer shows while it extracts stay.
pub fn clear_extractions(root: &Path) -> Result<(), String> {
    clear(root, "extractions")
}

/// Deletes the last results the viewer kept of the repository at `root`, which it shows while it extracts.
pub fn clear_last(root: &Path) -> Result<(), String> {
    clear(root, "last")
}

/// Deletes the CLI's `kind` of cached files for the repository at `root`.
fn clear(root: &Path, kind: &str) -> Result<(), String> {
    let Some(base) = base() else { return Ok(()) };
    let directory = base.join(kind).join(repository_name(&common_directory(root)?));
    match std::fs::remove_dir_all(&directory) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(format!("{} could not be removed: {error}", directory.display())),
        _ => Ok(()),
    }
}

/// The CLI's per-user cache directory: `PROJECTIONS_CACHE_DIR`, otherwise `%LOCALAPPDATA%\projections` on Windows,
/// `~/Library/Caches/projections` on macOS and `$XDG_CACHE_HOME/projections` (or `~/.cache/projections`) elsewhere.
fn base() -> Option<PathBuf> {
    let absolute = |name: &str| std::env::var_os(name).map(PathBuf::from).filter(|path| path.is_absolute());
    if let Some(chosen) = absolute("PROJECTIONS_CACHE_DIR") {
        return Some(chosen);
    }
    let base = if cfg!(windows) {
        absolute("LOCALAPPDATA")
    } else if cfg!(target_os = "macos") {
        absolute("HOME").map(|home| home.join("Library").join("Caches"))
    } else {
        absolute("XDG_CACHE_HOME").or_else(|| absolute("HOME").map(|home| home.join(".cache")))
    };
    base.map(|base| base.join("projections"))
}

/// The repository's Git common directory, canonical, as the CLI reads it.
fn common_directory(root: &Path) -> Result<PathBuf, String> {
    let output = Command::new("git")
        .args(["rev-parse", "--git-common-dir"])
        .current_dir(root)
        .envs(environment::login())
        .output()
        .map_err(|error| format!("Git could not run: {error}"))?;
    let named = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    let directory = if named.is_absolute() { named } else { root.join(named) };
    let canonical = std::fs::canonicalize(&directory).map_err(|error| format!("{} could not be read: {error}", directory.display()))?;
    Ok(simplified(canonical))
}

/// A Windows path without the verbatim prefix `canonicalize` gives it, as the CLI spells it.
fn simplified(path: PathBuf) -> PathBuf {
    let Some(text) = path.to_str() else { return path };
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) if rest.len() >= 3 && rest.as_bytes()[1] == b':' && rest.as_bytes()[2] == b'\\' => PathBuf::from(rest),
        _ => path,
    }
}

/// The CLI's short name for a repository's cache: its common directory's path, hashed.
fn repository_name(common_directory: &Path) -> String {
    let digest = Sha256::digest(common_directory.to_string_lossy().as_bytes());
    digest.iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_repository_is_named_as_the_cli_names_it() {
        // The first 24 hex digits of sha256("/repo/.git"), as `extraction_cache::repository_name` writes them.
        assert_eq!(repository_name(Path::new("/repo/.git")), "6b4ca2db35cfaf43d6963005");
    }

    #[test]
    fn windows_verbatim_prefixes_are_dropped() {
        assert_eq!(simplified(PathBuf::from(r"\\?\C:\repo\.git")), PathBuf::from(r"C:\repo\.git"));
        assert_eq!(
            simplified(PathBuf::from(r"\\?\UNC\server\share\.git")),
            PathBuf::from(r"\\server\share\.git")
        );
        assert_eq!(simplified(PathBuf::from("/repo/.git")), PathBuf::from("/repo/.git"));
    }
}
