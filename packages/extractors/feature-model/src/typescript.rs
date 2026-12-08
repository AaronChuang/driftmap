//! The TypeScript parts of a feature model: a code model per program. Its members carry
//! their own entries (`data.entry`, from Angular templates and lifecycle hooks), so the
//! join adds none.

use super::list;
use serde_json::{Value, json};

/// The TypeScript parts of a feature model, named within the language: a code model per
/// tsconfig in `projects`.
pub fn parts(inputs: &Value) -> Vec<(String, Value)> {
    list(&inputs["projects"])
        .filter(|tsconfig| tsconfig.is_string())
        .enumerate()
        .map(|(n, tsconfig)| {
            (
                format!("code-{}", n + 1),
                json!({"extractor": "typescript-code-model", "inputs": {"tsconfig": tsconfig}}),
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_program_is_a_code_model() {
        let parts = parts(&json!({"projects": ["web/tsconfig.app.json", "admin/tsconfig.app.json"]}));
        assert_eq!(
            parts[1],
            (
                "code-2".to_owned(),
                json!({"extractor": "typescript-code-model", "inputs": {"tsconfig": "admin/tsconfig.app.json"}})
            )
        );
    }
}
