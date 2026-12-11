//! OpenUI Lang 1.0 shape and reachability tests for every screen.

use super::all_screens;
use super::test_support::{
    balanced, declarations, has_named_arg_equals, reachable_statements,
};
use super::{PATCHES, SCENARIOS};

fn merge(base: &str, patch: &str) -> String {
    let mut lines: Vec<String> = base.lines().map(str::to_string).collect();
    for statement in patch.lines() {
        let name = statement.split_once(" = ").map(|(name, _)| name).unwrap_or("");
        let prefix = format!("{name} = ");
        if let Some(slot) = lines.iter_mut().find(|line| line.starts_with(&prefix)) {
            *slot = statement.to_string();
        } else {
            lines.push(statement.to_string());
        }
    }
    lines.join("\n")
}

#[test]
fn every_patch_merges_with_zero_orphans() {
    let targets = [
        ("savings-stress", "savings"),
        ("laptop-budget", "laptop"),
        ("sprint-protect", "sprint"),
        ("travel-cut", "travel"),
        ("rent-stress", "rent-vs-buy"),
        ("sub-trim", "subscriptions"),
    ];
    for (patch_id, base_id) in targets {
        let patch = PATCHES.iter().find(|patch| patch.id == patch_id).expect("patch");
        let base = SCENARIOS.iter().find(|screen| screen.id == base_id).expect("base");
        let base_names: Vec<&str> = declarations(base.program).iter().map(|(name, _)| *name).collect();
        for (name, _) in declarations(patch.program) {
            assert!(base_names.contains(&name), "{patch_id} replaces unknown {name}");
        }
        let merged = merge(base.program, patch.program);
        assert!(balanced(&merged), "{patch_id} merge is unbalanced");
        let reachable = reachable_statements(&merged);
        assert!(reachable.contains("root"));
        for (name, _) in declarations(&merged) {
            if !name.starts_with('$') {
                assert!(reachable.contains(name), "{patch_id} orphaned {name}");
            }
        }
    }
}

#[test]
fn every_screen_is_well_formed_openui_lang() {
    for screen in all_screens() {
        let program = screen.program;
        assert!(
            program.starts_with("root = Surface("),
            "{} must stream `root = Surface(` first",
            screen.id
        );
        assert!(balanced(program), "{} has unbalanced parens/brackets", screen.id);
        assert!(!program.contains('\r'), "{} must use LF newlines", screen.id);

        let statements = declarations(program);
        assert_eq!(statements[0].0, "root", "{} root must be first", screen.id);
        for (name, expr) in &statements {
            assert!(!name.is_empty(), "{} has an empty statement name", screen.id);
            assert!(
                name.chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '$'),
                "{} has an invalid statement name: {name}",
                screen.id
            );
            assert!(
                !expr.contains(" = "),
                "{} keeps one statement per line: {name}",
                screen.id
            );
            assert!(
                !has_named_arg_equals(expr),
                "{} uses positional args only: {name}",
                screen.id
            );
        }

        let mut names: Vec<&str> = statements.iter().map(|(name, _)| *name).collect();
        let total = names.len();
        names.sort_unstable();
        names.dedup();
        assert_eq!(total, names.len(), "{} has duplicate statements", screen.id);
    }
}

#[test]
fn no_statement_is_orphaned() {
    for screen in all_screens() {
        assert!(reachable_statements(screen.program).contains("root"));
        for (name, _) in declarations(screen.program) {
            if name.starts_with('$') {
                continue;
            }
            assert!(
                reachable_statements(screen.program).contains(name),
                "{} declares unreachable statement {name}",
                screen.id
            );
        }
    }
}
