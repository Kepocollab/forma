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

#[test]
fn exact_dates_parallel_groups_and_ambiguous_durations_match_the_local_parser() {
    use super::parse::parse;
    let today = "2027-04-20";
    let exact = parse("Start 2027-05-03. Cutting 3 days then Sanding 2 days.", today).expect("two exact durations");
    assert_eq!(exact.start, "2027-05-03");
    let days = exact.tasks.iter().map(|task| (task.id.as_str(), task.days)).collect::<Vec<_>>();
    assert_eq!(days, vec![("cutting", 3), ("sanding", 2)]);

    let group = parse("Inventory 2 days, then Cutting 3 days and Polishing 4 days in parallel, then Packing 2 days after Cutting and Polishing.", today)
        .expect("a named parallel group");
    let edges = group.tasks.iter().map(|task| (task.id.as_str(), task.after.iter().map(String::as_str).collect::<Vec<_>>())).collect::<Vec<_>>();
    assert_eq!(edges, vec![("inventory", vec![]), ("cutting", vec!["inventory"]),
        ("polishing", vec!["inventory"]), ("packing", vec!["cutting", "polishing"])]);

    assert!(parse("Inventory 2 days then cutting for 3–5 days then inspection 1 day.", today).is_none());
}
