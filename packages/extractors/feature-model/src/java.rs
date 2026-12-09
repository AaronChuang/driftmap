//! The Java parts of a feature model: a source code model per project. Its members carry their own entries
//! (`data.entry`, from Spring's annotations) and its types their own project, so the join adds neither.

use super::list;
use serde_json::{Value, json};

/// The Java parts of a feature model, named within the language: a code model per directory in `roots`, the whole
/// repository when none is named.
pub fn parts(inputs: &Value) -> Vec<(String, Value)> {
    let roots: Vec<&Value> = list(&inputs["roots"]).filter(|root| root.is_string()).collect();
    let roots = if roots.is_empty() { vec![&Value::Null] } else { roots };
    roots
        .into_iter()
        .enumerate()
        .map(|(n, root)| {
            let mut part_inputs = json!({"language": "java"});
            if root.is_string() {
                part_inputs["root"] = root.clone();
            }
            (format!("code-{}", n + 1), json!({"extractor": "source-code-model", "inputs": part_inputs}))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_root_is_a_code_model_and_none_reads_the_whole_repository() {
        let named = parts(&json!({"roots": ["orders", "billing"]}));
        assert_eq!(
            named[1],
            ("code-2".to_owned(), json!({"extractor": "source-code-model", "inputs": {"language": "java", "root": "billing"}}))
        );
        assert_eq!(parts(&json!({}))[0].1, json!({"extractor": "source-code-model", "inputs": {"language": "java"}}));
    }
}
