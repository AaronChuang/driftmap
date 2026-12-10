//! Whether Driftmap wrote a repository's definitions, and which version of it did: noted beside them, so another version
//! knows to write them again.

use std::path::Path;

use serde_json::Value;

/// The definitions Driftmap writes, by file name.
const OWN_FILES: [&str; 2] = ["architecture.json", "feature-slices.json"];

/// The file beside them naming the version that wrote them; not JSON, so the CLI doesn't read it as a definition.
const STAMP: &str = ".driftmap-version";

/// Whether `directory` holds exactly the definitions Driftmap writes: its two files, each a feature model, and no
/// other definition.
pub fn by_driftmap(directory: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(directory) else { return false };
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".json"))
        .collect();
    names.sort();
    names == OWN_FILES
        && OWN_FILES.iter().all(|name| {
            std::fs::read_to_string(directory.join(name))
                .ok()
                .and_then(|content| serde_json::from_str::<Value>(&content).ok())
                .is_some_and(|definition| definition["extractor"] == "feature-model")
        })
}

/// The version of Driftmap that wrote the definitions in `directory`; `None` for ones written before it noted that.
pub fn version(directory: &Path) -> Option<String> {
    let text = std::fs::read_to_string(directory.join(STAMP)).ok()?;
    Some(text.trim().to_owned()).filter(|version| !version.is_empty())
}

/// Notes `version` as the writer of the definitions in `directory`.
pub fn note(directory: &Path, version: &str) -> Result<(), String> {
    let path = directory.join(STAMP);
    std::fs::write(&path, format!("{version}\n")).map_err(|error| format!("{} could not be written: {error}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh directory of `files` (name, content) under the system's temporary directory.
    fn directory_of(name: &str, files: &[(&str, &str)]) -> std::path::PathBuf {
        let directory = std::env::temp_dir().join(format!("driftmap-setup-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        for (file, content) in files {
            std::fs::write(directory.join(file), content).unwrap();
        }
        directory
    }

    #[test]
    fn only_driftmaps_own_two_feature_models_count_as_written_by_it() {
        let model = r#"{"id": "x", "extractor": "feature-model"}"#;
        let ours = directory_of(
            "ours",
            &[("architecture.json", model), ("feature-slices.json", model), (STAMP, "0.1.2\n")],
        );
        assert!(by_driftmap(&ours));
        assert_eq!(version(&ours).as_deref(), Some("0.1.2"));
        let unstamped = directory_of("unstamped", &[("architecture.json", model), ("feature-slices.json", model)]);
        assert!(by_driftmap(&unstamped));
        assert_eq!(version(&unstamped), None);
        let more = directory_of(
            "more",
            &[("architecture.json", model), ("feature-slices.json", model), ("mine.json", model)],
        );
        assert!(!by_driftmap(&more), "a definition of the repository's own beside them");
        let other = directory_of(
            "other",
            &[
                ("architecture.json", r#"{"extractor": "dotnet-di"}"#),
                ("feature-slices.json", model),
            ],
        );
        assert!(
            !by_driftmap(&other),
            "a file of Driftmap's name the repository changed to another extractor"
        );
        for directory in [ours, unstamped, more, other] {
            let _ = std::fs::remove_dir_all(directory);
        }
    }
}
