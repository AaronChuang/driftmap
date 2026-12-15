//! What the person decided for a repository, kept in its `.projections/` beside Driftmap's definitions so setting it up
//! again keeps them: the parts to leave out of the architecture, and the install commands they agreed to let Driftmap run.
//! Plain lines rather than JSON, so neither the CLI nor `written::defined` reads them as a definition.

use std::path::Path;

use serde_json::Value;

/// The parts left out, one input path per line (a tsconfig, a project file, a source root).
const SKIPPED: &str = ".driftmap-skipped";

/// The install commands agreed to, one `folder<TAB>command` per line.
const AGREED: &str = ".driftmap-installs";

/// The directory both live in, relative to the repository's root.
const DIRECTORY: &str = ".projections";

fn lines(root: &Path, file: &str) -> Vec<String> {
    std::fs::read_to_string(root.join(DIRECTORY).join(file))
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect()
}

fn write(root: &Path, file: &str, lines: &[String]) -> Result<(), String> {
    let directory = root.join(DIRECTORY);
    std::fs::create_dir_all(&directory).map_err(|error| format!("{} could not be created: {error}", directory.display()))?;
    let path = directory.join(file);
    let text: String = lines.iter().map(|line| format!("{line}\n")).collect();
    std::fs::write(&path, text).map_err(|error| format!("{} could not be written: {error}", path.display()))
}

/// The parts left out of the repository's architecture, by input path.
pub fn skipped(root: &Path) -> Vec<String> {
    lines(root, SKIPPED)
}

/// Leaves the part read from `subject` out, or takes it back in.
pub fn set_skipped(root: &Path, subject: &str, skip: bool) -> Result<(), String> {
    let mut listed = skipped(root);
    listed.retain(|each| each != subject);
    if skip {
        listed.push(subject.to_owned());
    }
    write(root, SKIPPED, &listed)
}

/// Whether the person agreed to Driftmap running `command` in `folder`.
pub fn agreed(root: &Path, folder: &str, command: &str) -> bool {
    lines(root, AGREED).contains(&format!("{folder}\t{command}"))
}

/// Notes that the person agreed to Driftmap running `command` in `folder`, so it asks no more until the command changes.
pub fn agree(root: &Path, folder: &str, command: &str) -> Result<(), String> {
    let line = format!("{folder}\t{command}");
    let mut listed = lines(root, AGREED);
    if !listed.contains(&line) {
        listed.push(line);
    }
    write(root, AGREED, &listed)
}

/// `inputs` without the parts `skipped` names: each language's projects or roots, and a .NET project's database contexts
/// and containers with it; a language left with none goes.
pub fn leave_out(inputs: &mut Value, skipped: &[String]) {
    let kept = |value: &Value| !value.as_str().is_some_and(|path| skipped.iter().any(|each| each == path));
    let Some(groups) = inputs.as_object_mut() else { return };
    for group in groups.values_mut() {
        for list in ["projects", "roots", "applications"] {
            if let Some(items) = group.get_mut(list).and_then(Value::as_array_mut) {
                items.retain(kept);
            }
        }
        if let Some(contexts) = group.get_mut("contexts").and_then(Value::as_array_mut) {
            contexts.retain(|context| kept(&context["project"]));
        }
    }
    groups.retain(|_, group| {
        let listed = |name: &str| group[name].as_array().is_some_and(|items| !items.is_empty());
        listed("projects") || listed("roots")
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_skipped_part_leaves_its_language_and_a_language_left_empty_goes() {
        let mut inputs = json!({
            "typescript": {"projects": ["frontend/tsconfig.app.json", "website/tsconfig.json"]},
            "go": {"roots": ["launcher"]},
            "dotnet": {
                "projects": ["src/Web/Web.csproj", "src/Lib/Lib.csproj"],
                "contexts": [{"project": "src/Web/Web.csproj", "context": "Shop"}],
                "applications": ["src/Web/Web.csproj"],
                "configuration": "Release"
            }
        });
        let skipped = [
            "website/tsconfig.json".to_owned(),
            "launcher".to_owned(),
            "src/Web/Web.csproj".to_owned(),
        ];
        leave_out(&mut inputs, &skipped);
        assert_eq!(
            inputs,
            json!({
                "typescript": {"projects": ["frontend/tsconfig.app.json"]},
                "dotnet": {"projects": ["src/Lib/Lib.csproj"], "contexts": [], "applications": [], "configuration": "Release"}
            })
        );
    }

    #[test]
    fn choices_are_kept_as_lines_and_read_back() {
        let root = std::env::temp_dir().join(format!("driftmap-choices-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        set_skipped(&root, "website/tsconfig.json", true).unwrap();
        set_skipped(&root, "launcher", true).unwrap();
        set_skipped(&root, "launcher", false).unwrap();
        assert_eq!(skipped(&root), ["website/tsconfig.json"]);
        assert!(!agreed(&root, "desktop", "npm ci"));
        agree(&root, "desktop", "npm ci").unwrap();
        agree(&root, "desktop", "npm ci").unwrap();
        assert!(agreed(&root, "desktop", "npm ci"));
        assert!(
            !agreed(&root, "desktop", "pnpm install --frozen-lockfile"),
            "another command asks again"
        );
        let _ = std::fs::remove_dir_all(root);
    }
}
