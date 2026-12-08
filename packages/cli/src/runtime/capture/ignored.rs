//! Definitions kept out of Git: a person's own projections, in a definition directory their repository's
//! `info/exclude` (or a `.gitignore`) ignores, are still the working tree's definitions, though nothing else Git
//! ignores is.

use std::path::Path;

use anyhow::Result;

use super::super::{Runner, definition_directories};

impl Runner {
    /// The ignored files in the definition directories, as `git ls-files -z` lists them, limited to `pathspec`
    /// (`--` and the paths a capture is limited to; empty for the whole tree).
    pub(super) fn ignored_definitions(&self, repository: &Path, pathspec: &[&str]) -> Result<Vec<u8>> {
        let directories = definition_directories();
        let mut arguments = vec![
            "--literal-pathspecs",
            "ls-files",
            "-z",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--",
        ];
        arguments.extend(directories.iter().map(String::as_str));
        let listed = self.git(repository, &arguments, None, 16 * 1024 * 1024)?;
        let limits: Vec<&str> = pathspec.iter().copied().filter(|path| *path != "--").collect();
        let mut kept = Vec::new();
        for file in listed.split(|byte| *byte == 0).filter(|file| !file.is_empty()) {
            let name = String::from_utf8_lossy(file);
            if limits.is_empty() || limits.iter().any(|limit| within(&name, limit)) {
                kept.extend_from_slice(file);
                kept.push(0);
            }
        }
        Ok(kept)
    }
}

/// Whether the repository path `file` is `limit` or inside it.
fn within(file: &str, limit: &str) -> bool {
    let limit = limit.trim_end_matches('/');
    limit.is_empty() || file == limit || file.strip_prefix(limit).is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use super::within;

    #[test]
    fn a_file_is_within_its_own_path_and_its_directories_only() {
        assert!(within(".projections/architecture.json", ".projections"));
        assert!(within(".projections/architecture.json", ".projections/architecture.json"));
        assert!(!within(".projections-bookmarks.json", ".projections"));
        assert!(within("a.json", ""));
    }
}
