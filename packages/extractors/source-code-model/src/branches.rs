//! How many ways through a piece of code there are: one, and one more for each decision it makes (a branch, a loop, a
//! caught exception, a short-circuit operator), as cyclomatic complexity counts them. Code declared inside it as a
//! member of its own (a nested function or class) is counted with that member, not here; a lambda is counted here.

use tree_sitter::Node;

/// What a language counts as a decision.
pub struct Decisions {
    /// Nodes that each make one: `if`, a loop, a `catch`, a `case`.
    pub kinds: &'static [&'static str],
    /// Nodes that make one when an operator among their children is one of `operators` (`&&`, `||`, `?:`).
    pub binary: &'static [&'static str],
    pub operators: &'static [&'static str],
    /// Nodes of `kinds` that make none when their first child is one of these: a `when`'s `else`, a `switch`'s `default`.
    pub otherwise: &'static [&'static str],
    /// Nodes holding a member of their own, not counted here.
    pub nested: &'static [&'static str],
}

pub const KOTLIN: Decisions = Decisions {
    kinds: &["if_expression", "when_entry", "for_statement", "while_statement", "do_while_statement", "catch_block"],
    binary: &["binary_expression"],
    operators: &["&&", "||", "?:"],
    otherwise: &["else"],
    nested: &["function_declaration", "class_declaration", "object_declaration"],
};

pub const JAVA: Decisions = Decisions {
    kinds: &[
        "if_statement",
        "ternary_expression",
        "for_statement",
        "enhanced_for_statement",
        "while_statement",
        "do_statement",
        "catch_clause",
        "switch_label",
    ],
    binary: &["binary_expression"],
    operators: &["&&", "||"],
    otherwise: &["default"],
    nested: &["method_declaration", "class_declaration", "interface_declaration", "enum_declaration", "record_declaration"],
};

pub const PYTHON: Decisions = Decisions {
    kinds: &[
        "if_statement",
        "elif_clause",
        "conditional_expression",
        "for_statement",
        "while_statement",
        "except_clause",
        "case_clause",
        "boolean_operator",
        "for_in_clause",
        "if_clause",
    ],
    binary: &[],
    operators: &[],
    otherwise: &[],
    nested: &["function_definition", "class_definition"],
};

pub const GO: Decisions = Decisions {
    kinds: &["if_statement", "for_statement", "expression_case", "type_case", "communication_case"],
    binary: &["binary_expression"],
    operators: &["&&", "||"],
    otherwise: &[],
    nested: &["function_declaration", "method_declaration"],
};

/// The ways through `node`: one, plus each decision under it.
pub fn branches(node: Node<'_>, decisions: &Decisions) -> u32 {
    let mut count = 1;
    let mut cursor = node.walk();
    let mut pending: Vec<Node<'_>> = node.children(&mut cursor).collect();
    while let Some(next) = pending.pop() {
        if decisions.nested.contains(&next.kind()) {
            continue;
        }
        if decides(next, decisions) {
            count += 1;
        }
        let mut cursor = next.walk();
        pending.extend(next.children(&mut cursor));
    }
    count
}

fn decides(node: Node<'_>, decisions: &Decisions) -> bool {
    if decisions.kinds.contains(&node.kind()) {
        return node.child(0).is_none_or(|first| !decisions.otherwise.contains(&first.kind()));
    }
    if !decisions.binary.contains(&node.kind()) {
        return false;
    }
    let mut cursor = node.walk();
    node.children(&mut cursor).any(|child| !child.is_named() && decisions.operators.contains(&child.kind()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The ways through the first `kind` node of `source`.
    fn count(language: tree_sitter::Language, source: &str, kind: &str, decisions: &Decisions) -> u32 {
        let mut parser = tree_sitter::Parser::new();
        parser.set_language(&language).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let mut pending = vec![tree.root_node()];
        while let Some(node) = pending.pop() {
            if node.kind() == kind {
                return branches(node, decisions);
            }
            let mut cursor = node.walk();
            pending.extend(node.children(&mut cursor));
        }
        panic!("no {kind}")
    }

    #[test]
    fn kotlin_counts_branches_loops_catches_and_short_circuits_but_no_else() {
        let source = r#"
fun f(a: Int?, b: Boolean) {
    if (b && a != null) println(a)
    val x = a ?: 0
    when (x) {
        1 -> {}
        2 -> {}
        else -> {}
    }
    for (i in 0..x) {}
    try { g() } catch (e: Exception) {}
    fun nested() { if (b) {} }
}
"#;
        // One, and: if, &&, ?:, two when entries, for, catch; not the nested function's if.
        assert_eq!(count(tree_sitter_kotlin_ng::LANGUAGE.into(), source, "function_declaration", &KOTLIN), 8);
    }

    #[test]
    fn java_counts_cases_but_not_default() {
        let source = "class A { int f(int x) { switch (x) { case 1: return 1; default: return x > 0 || x < -1 ? 2 : 3; } } }";
        // One, and: case 1, ||, the ternary.
        assert_eq!(count(tree_sitter_java::LANGUAGE.into(), source, "method_declaration", &JAVA), 4);
    }

    #[test]
    fn go_counts_cases_but_not_default() {
        let source = "package p\nfunc f(x int) int {\n\tfor i := 0; i < x && x > 1; i++ {}\n\tswitch x {\n\tcase 1:\n\t\treturn 1\n\tdefault:\n\t}\n\tif x > 2 { return 2 }\n\treturn 0\n}\n";
        // One, and: for, &&, case 1, if.
        assert_eq!(count(tree_sitter_go::LANGUAGE.into(), source, "function_declaration", &GO), 5);
    }

    #[test]
    fn python_counts_elif_comprehension_filters_and_boolean_operators() {
        let source = "if a and b:\n    pass\nelif c:\n    pass\nys = [y for y in xs if y]\ndef inner():\n    if z: pass\n";
        // One, and: if, and, elif, the comprehension's for and if; not the nested function's if.
        assert_eq!(count(tree_sitter_python::LANGUAGE.into(), source, "module", &PYTHON), 6);
    }
}
