//! Same fixtures as `src/plan/planParity.test.ts`: TS and Rust must emit identical programs.

use super::resolve_plan_scenario;
use std::path::PathBuf;

#[test]
fn rust_programs_match_the_typescript_fixtures() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/plan/parity");
    let rows = std::fs::read_to_string(dir.join("prompts.txt")).expect("parity prompts");
    let mut checked = 0;
    for line in rows.lines().filter(|line| !line.trim().is_empty()) {
        let mut parts = line.splitn(3, '|');
        let (name, today, prompt) = (parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap());
        let expected = std::fs::read_to_string(dir.join(format!("{name}.openui"))).expect("fixture");
        let (_, _, code) = resolve_plan_scenario(prompt, today).unwrap_or_else(|| panic!("{name} not resolved"));
        assert_eq!(code, expected.trim_end(), "fixture {name}");
        checked += 1;
    }
    assert!(checked >= 7);
}

#[test]
fn other_prompts_keep_their_own_flows() {
    assert!(resolve_plan_scenario("Plan a half marathon", "2026-12-12").is_none());
    assert!(resolve_plan_scenario("Compare cities", "2026-12-12").is_none());
    assert!(resolve_plan_scenario("Budget voyage 3 jours à Lisbonne et 2 jours à Porto", "2026-12-12").is_none());
}

#[test]
fn a_single_duration_launch_plan_keeps_the_universal_planner() {
    assert!(resolve_plan_scenario("5-day product launch plan", "2026-12-12").is_none());
}
