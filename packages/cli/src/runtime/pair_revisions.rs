//! The revisions a pair picker offers: the working tree and a branch's recent commits.

use anyhow::{Result, bail, ensure};
use serde_json::{Value, json};

use super::Runner;

impl Runner {
    /// Revisions for a pair picker: the working tree, then `limit` commits of
    /// `HEAD`'s history (or of the local `branch`), newest first, each with the
    /// tags that point at it, and the branch listed. The working tree is listed
    /// only with the checked-out history.
    pub fn revisions(&self, limit: usize, branch: Option<&str>) -> Result<Value> {
        ensure!((1..=100).contains(&limit), "Revision limit must be 1-100");
        let root = self.repository_root()?;
        let head = self.resolve(&root, "HEAD")?;
        let current = self.git_text(&root, &["branch", "--show-current"])?;
        let listed = match branch {
            Some(name) if name != current => {
                ensure!(
                    !name.starts_with('-') && !self.git_text(&root, &["branch", "--list", "--", name])?.is_empty(),
                    "No local branch {name}"
                );
                Some(self.resolve(&root, &format!("refs/heads/{name}"))?)
            }
            _ => None,
        };
        let mut revisions = Vec::new();
        if listed.is_none() {
            let status = self.git(
                &root,
                &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
                None,
                16 * 1024 * 1024,
            )?;
            let changed = changed_files(&status);
            revisions.push(json!({"ref":"working-tree","commit":head,"title":"Working tree",
                "kind":"working-tree","dirty":changed > 0,"changedFiles":changed}));
        }
        let count = limit.to_string();
        let tip = listed.as_deref().unwrap_or(&head);
        for line in self
            .git_text(&root, &["log", "--max-count", &count, "--format=%H%x09%cI%x09%D%x09%s", tip])?
            .lines()
        {
            let mut parts = line.splitn(4, '\t');
            let (Some(commit), Some(date), Some(names), Some(title)) = (parts.next(), parts.next(), parts.next(), parts.next()) else {
                bail!("Invalid Git history");
            };
            let tags: Vec<&str> = names.split(", ").filter_map(|name| name.strip_prefix("tag: ")).collect();
            let mut revision = json!({"ref":commit,"commit":commit,"title":title,"kind":"commit","date":date});
            if !tags.is_empty() {
                revision["tags"] = json!(tags);
            }
            revisions.push(revision);
        }
        let shown = branch.filter(|_| listed.is_some()).unwrap_or(current.as_str());
        Ok(json!({"revisions": revisions, "branch": (!shown.is_empty()).then_some(shown)}))
    }

    /// A commit's subject (the first line of its message), as a pair picker lists it beside the commit.
    pub fn commit_subject(&self, commit: &str) -> Result<String> {
        let root = self.repository_root()?;
        let commit = self.resolve(&root, commit)?;
        Ok(self
            .git_text(&root, &["log", "--max-count=1", "--format=%s", &commit])?
            .trim_end()
            .to_owned())
    }
}

/// How many paths `git status --porcelain=v1 -z` lists: a rename or copy is one
/// path, though its original path follows it.
fn changed_files(status: &[u8]) -> usize {
    let mut entries = status.split(|byte| *byte == 0).filter(|entry| !entry.is_empty());
    let mut count = 0;
    while let Some(entry) = entries.next() {
        count += 1;
        if matches!(entry.first(), Some(b'R' | b'C')) {
            entries.next();
        }
    }
    count
}
