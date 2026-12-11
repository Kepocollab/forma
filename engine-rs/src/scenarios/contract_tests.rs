//! Contract tests for scenario state, actions, patches and JSON payloads.

use super::test_support::balanced;
use super::{all_screens, resolve_patch, resolve_program, scenarios_json, PATCHES, SCENARIOS};
use crate::json::Json;

#[test]
fn prompts_and_ids_resolve_to_the_right_screen() {
    for screen in all_screens() {
        let (id, _, program) = resolve_program("", screen.prompt);
        assert_eq!(id, screen.id, "prompt {:?} mis-resolved", screen.prompt);
        assert_eq!(program, screen.program);
    }
    for screen in all_screens() {
        let (id, _, _) = resolve_program(screen.id, "ignored words");
        assert_eq!(id, screen.id);
    }
    assert_eq!(resolve_program("checklist", "").0, "laptop-checklist");
    assert_eq!(resolve_program("portfolio", "").0, "allocation");
    assert_eq!(resolve_program("", "totally unrelated").0, "savings");
    assert_eq!(resolve_program("", "").0, "savings");
}

#[test]
fn frozen_state_and_actions_match_the_contract() {
    let savings = super::savings::PROGRAM;
    for state in ["$income = 5200", "$rate = 24", "$months = 36", "$risk = \"Balanced\""] {
        assert!(savings.contains(state), "savings missing {state}");
    }
    for call in [
        "@MonthlyAmount($income, $rate)",
        "@CompoundTotal(",
        "@FormatCurrency(",
        "@Percent(",
        "@CopySummary(",
        "@PatchSurface(\"savings-stress\", \"Stress-test +2% yield\")",
        "@ToAssistant(\"Open allocation breakdown\", { scenario: \"allocation\" })",
    ] {
        assert!(savings.contains(call), "savings missing {call}");
    }

    let laptop = super::laptop::PROGRAM;
    assert!(laptop.contains("$priority = \"Battery\""));
    assert!(laptop.contains("$selected = \"air-m4\""));
    assert!(laptop.contains("WeightedMatrix("));
    assert!(laptop.contains("MatrixCriterion("));
    assert!(laptop.contains("MatrixCandidate("));
    assert!(laptop.contains("ChoiceBar("));
    assert!(laptop.contains("SparkBar("));
    assert!(laptop.contains("@PatchSurface(\"laptop-budget\", \"Tighten budget under $1,500\")"));
    assert!(laptop.contains("@ToAssistant(\"Lock finalist checklist\", { scenario: \"laptop-checklist\" })"));

    let sprint = super::sprint::PROGRAM;
    assert!(sprint.contains("$focus = 22"));
    assert!(sprint.contains("$mode = \"Maker\""));
    for var in ["$c1 = true", "$c2 = false", "$c3 = false", "$c4 = false"] {
        assert!(sprint.contains(var), "sprint missing {var}");
    }
    assert!(sprint.contains("SliderControl("));
    assert!(sprint.contains("ChoiceBar("));
    assert!(sprint.contains("@HoursPerDay($focus, 5)"));
    assert!(sprint.contains("TimelineBoard("));
    assert!(sprint.contains("TimelineItem("));
    assert!(sprint.contains("@PatchSurface(\"sprint-protect\", \"Protect mornings only\")"));
    assert!(sprint.contains("@ToAssistant(\"Review weekly energy budget\", { scenario: \"savings\" })"));
}

#[test]
fn patches_resolve_and_stay_delta_sized() {
    for patch in PATCHES.iter() {
        let (id, title, program) = resolve_patch(patch.id).expect("patch resolves by id");
        assert_eq!(id, patch.id);
        assert_eq!(title, patch.title);
        assert_eq!(program, patch.program);
        assert!(balanced(program), "{} has unbalanced brackets", patch.id);
        assert!(!program.starts_with("root ="), "{} must not resend root", patch.id);
        assert!(
            program.lines().count() <= 5,
            "{} should stay a small delta",
            patch.id
        );
    }
    assert_eq!(resolve_patch("stress my yield").map(|p| p.0), Some("savings-stress"));
    assert_eq!(resolve_patch("protect my mornings").map(|p| p.0), Some("sprint-protect"));
    assert_eq!(resolve_patch("trim the budget").map(|p| p.0), Some("laptop-budget"));
    assert!(resolve_patch("").is_none());
    assert!(resolve_patch("unrelated").is_none());
}

#[test]
fn scenarios_endpoint_payload_is_valid_json() {
    let json = Json::parse(&scenarios_json()).expect("array json");
    let items = match json {
        Json::Arr(items) => items,
        other => panic!("expected array, got {other:?}"),
    };
    assert_eq!(items.len(), 3);
    for (item, screen) in items.iter().zip(SCENARIOS.iter()) {
        assert_eq!(item.get("id").and_then(Json::as_str), Some(screen.id));
        assert_eq!(item.get("title").and_then(Json::as_str), Some(screen.title));
        assert_eq!(item.get("prompt").and_then(Json::as_str), Some(screen.prompt));
        assert_eq!(item.get("tag").and_then(Json::as_str), Some(screen.tag));
    }
}
