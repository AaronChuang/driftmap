//! Whether Driftmap wrote a repository's definitions, and which version of it did: noted beside them, so another version
//! knows to write them again.

use std::path::{Path, PathBuf};

use serde_json::Value;

/// The projections Driftmap writes, by ID, in the order their IDs sort.
pub const OWN_PROJECTIONS: [&str; 1] = ["architecture"];

/// The projections earlier versions wrote as well, which a newer one removes as it writes its own again: the feature
/// slices, now a tab of the architecture's view.
const RETIRED_PROJECTIONS: [&str; 1] = ["feature-slices"];

/// A projection's definition in its folder, the layout the CLI reads.
const DEFINITION: &str = "projection.json";

/// The file beside them naming the version that wrote them; not JSON, so the CLI doesn't read it as a definition.
const STAMP: &str = ".driftmap-version";

/// Where the definition of projection `id` goes in `directory`: `<id>/projection.json`.
pub fn definition_path(directory: &Path, id: &str) -> PathBuf {
    directory.join(id).join(DEFINITION)
}

/// The definition an entry of a definitions directory holds: `<id>/projection.json` in a folder, or a flat `<id>.json`.
pub fn definition_file(entry: &Path) -> Option<PathBuf> {
    let inside = entry.join(DEFINITION);
    if inside.is_file() {
        return Some(inside);
    }
    entry
        .extension()
        .is_some_and(|extension| extension == "json")
        .then(|| entry.to_path_buf())
}

/// Where a version before the folder layout wrote projection `id`'s definition: `<id>.json`.
fn flat_path(directory: &Path, id: &str) -> PathBuf {
    directory.join(format!("{id}.json"))
}

/// The IDs of the projections `directory` defines, in either layout: a folder holding `projection.json`, or a flat
/// `<id>.json`.
fn defined(directory: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return Vec::new();
    };
    let mut ids: Vec<String> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if entry.path().join(DEFINITION).is_file() {
                Some(name)
            } else {
                name.strip_suffix(".json").map(str::to_owned)
            }
        })
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

/// Whether the definition at `path` is a feature model, as every one Driftmap writes is.
fn is_feature_model(path: &Path) -> bool {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .is_some_and(|definition| definition["extractor"] == "feature-model")
}

/// Whether `directory` holds only definitions Driftmap writes, in either layout: its projections, and any an earlier
/// version wrote too, each a feature model, and no other definition.
pub fn by_driftmap(directory: &Path) -> bool {
    let ids = defined(directory);
    let ours = |id: &str| OWN_PROJECTIONS.contains(&id) || RETIRED_PROJECTIONS.contains(&id);
    OWN_PROJECTIONS.iter().all(|id| ids.iter().any(|each| each == id))
        && ids.iter().all(|id| ours(id))
        && ids.iter().all(|id| {
            [definition_path(directory, id), flat_path(directory, id)]
                .iter()
                .filter(|path| path.is_file())
                .all(|path| is_feature_model(path))
        })
}

/// Removes what earlier versions wrote that this one doesn't: flat definitions from before the folder layout (the CLI
/// refuses a projection defined in both layouts), and the retired projections in either layout.
pub fn remove_earlier(directory: &Path) -> Result<(), String> {
    for id in OWN_PROJECTIONS.iter().chain(&RETIRED_PROJECTIONS) {
        let path = flat_path(directory, id);
        if path.is_file() {
            std::fs::remove_file(&path).map_err(|error| format!("{} could not be removed: {error}", path.display()))?;
        }
    }
    for id in RETIRED_PROJECTIONS {
        let folder = directory.join(id);
        if is_feature_model(&folder.join(DEFINITION)) {
            std::fs::remove_dir_all(&folder).map_err(|error| format!("{} could not be removed: {error}", folder.display()))?;
        }
    }
    Ok(())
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
    fn only_driftmaps_own_feature_models_count_as_written_by_it() {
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

    #[test]
    fn definitions_in_folders_count_and_the_flat_ones_are_removed() {
        let model = r#"{"id": "x", "extractor": "feature-model"}"#;
        let folders = directory_of("folders", &[(STAMP, "0.1.5\n")]);
        for id in OWN_PROJECTIONS {
            std::fs::create_dir_all(folders.join(id)).unwrap();
            std::fs::write(definition_path(&folders, id), model).unwrap();
        }
        assert!(by_driftmap(&folders));
        std::fs::create_dir_all(folders.join("mine")).unwrap();
        std::fs::write(definition_path(&folders, "mine"), model).unwrap();
        assert!(
            !by_driftmap(&folders),
            "a projection of the repository's own in a folder beside them"
        );

        let moving = directory_of("moving", &[("architecture.json", model), ("feature-slices.json", model)]);
        for id in OWN_PROJECTIONS {
            std::fs::create_dir_all(moving.join(id)).unwrap();
            std::fs::write(definition_path(&moving, id), model).unwrap();
        }
        std::fs::create_dir_all(moving.join("feature-slices")).unwrap();
        std::fs::write(definition_path(&moving, "feature-slices"), model).unwrap();
        assert!(
            by_driftmap(&moving),
            "both layouts at once, and a retired projection, while a newer version moves them"
        );
        remove_earlier(&moving).unwrap();
        assert!(!moving.join("architecture.json").exists());
        assert!(!moving.join("feature-slices.json").exists());
        assert!(!moving.join("feature-slices").exists(), "the retired projection's folder");
        assert!(by_driftmap(&moving));
        for directory in [folders, moving] {
            let _ = std::fs::remove_dir_all(directory);
        }
    }
}
