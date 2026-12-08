//! Lines of a repository file at a revision, for a renderer that shows a declaration's text where the extraction
//! keeps only where it is.

use std::fs;

use anyhow::{Context, Result, bail, ensure};

use super::Runner;

/// The most lines one read returns.
pub const MAX_SOURCE_LINES: usize = 2000;

impl Runner {
    /// Lines `from` to `to` (1-based, inclusive) of `path`, a path relative to the project as extractions name files,
    /// at `revision`: a commit's object ID, or `working-tree` for the file on disk. Joined by `\n`; lines past the
    /// file's end are left out.
    pub fn source_lines(&self, revision: &str, path: &str, from: usize, to: usize) -> Result<String> {
        ensure!(
            from >= 1 && to >= from && to - from < MAX_SOURCE_LINES,
            "Ask for 1 to {MAX_SOURCE_LINES} lines, from line 1 on"
        );
        let relative = crate::project::resolve(path).with_context(|| format!("{path} is not a file of this project"))?;
        let root = self.repository_root()?;
        let text = if revision == "working-tree" {
            let file = root.join(&relative);
            let real = fs::canonicalize(&file).with_context(|| format!("No file {relative} in the working tree"))?;
            ensure!(real.starts_with(fs::canonicalize(&root)?), "{relative} is outside the repository");
            ensure!(real.is_file(), "{relative} is not a file");
            fs::read_to_string(&real).with_context(|| format!("Cannot read {relative}"))?
        } else {
            if revision.len() < 7 || revision.len() > 64 || !revision.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                bail!("{revision} is not a commit");
            }
            self.git_text(&root, &["show", &format!("{revision}:{relative}")])
                .with_context(|| format!("No file {relative} at {revision}"))?
        };
        Ok(text
            .lines()
            .skip(from - 1)
            .take(to - from + 1)
            .map(|line| line.strip_suffix('\r').unwrap_or(line))
            .collect::<Vec<_>>()
            .join("\n"))
    }
}
