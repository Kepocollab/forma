//! Contract tests for scenario state, actions, patches, prompt customization.

use super::param_parser::customize_program;
use super::test_support::{balanced, declarations, reachable_statements};
use super::{all_screens, resolve_patch, resolve_program, scenarios_json, PATCHES, SCENARIOS};
use crate::json::Json;

mod rent;

#[test]
fn ten_week_half_marathon_keeps_distance_and_long_run_day() {
    let (id, _, code) = resolve_program("", "Plan my first half marathon in 10 weeks at 40 km/week. Five milestones, Saturday long runs, adjustable weekly km and a long run metric at 35% of weekly km.");
    assert_eq!(id, "running");
    assert!(code.contains("$weeklyKm = 40"));
    assert!(code.contains("$longDay = \"Saturday\""));
    assert_eq!(code.matches("TimelineItem(").count(), 5);
}

#[test]
fn typed_home_examples_match_the_instant_starters() {
    for (id, prompt) in [
        ("running", "Plan a half marathon"),
        ("running", "Plan my first half marathon in 10 weeks."),
        ("cities", "Compare cities"),
        ("income", "Simulate income"),
        ("sprint", "Plan my week"),
    ] {
        assert_eq!(resolve_program("", prompt), resolve_program(id, ""));
    }
}

#[test]
fn prompts_and_ids_resolve_to_the_right_screen() {
    for screen in all_screens() {
        let (id, title, program) = resolve_program("", screen.prompt);
        assert_eq!(id, screen.id, "prompt {:?} mis-resolved", screen.prompt);
        if screen.id != "travel" {
            assert_eq!(title, screen.title);
            assert_eq!(program, screen.program);
        }
        assert!(program.starts_with("root = Surface("));
    }
    for screen in all_screens() {
        let (id, _, _) = resolve_program(screen.id, "ignored words");
        assert_eq!(id, screen.id);
    }
    assert_eq!(resolve_program("checklist", "").0, "laptop-checklist");
    assert_eq!(resolve_program("portfolio", "").0, "allocation");
    assert_eq!(resolve_program("", "totally unrelated").0, "savings");
    assert_eq!(resolve_program("", "").0, "savings");
    assert_eq!(resolve_program("trip", "").0, "travel");
    assert_eq!(resolve_program("burn", "").0, "subscriptions");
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
    assert!(!savings.contains("aCopy"), "savings must not duplicate copy actions");

    let laptop = super::laptop::PROGRAM;
    assert!(laptop.contains("$selected = \"air-m4\""));
    for call in ["WeightedMatrix(", "MatrixCriterion(", "MatrixCandidate(", "@PatchSurface(", "@ToAssistant("] {
        assert!(laptop.contains(call), "laptop missing {call}");
    }
    assert!(!laptop.contains("aCopy"), "laptop must not duplicate copy actions");
    assert!(!laptop.contains("SectionGrid("), "laptop board is the cockpit");

    let sprint = super::sprint::PROGRAM;
    assert!(sprint.contains("$focus = 22"));
    assert!(sprint.contains("$mode = \"Maker\""));
    for var in ["$c1 = true", "$c2 = false", "$c3 = false", "$c4 = false"] {
        assert!(sprint.contains(var), "sprint missing {var}");
    }
    for call in ["@HoursPerDay($focus, 5)", "TimelineBoard(", "TimelineItem(", "@PatchSurface("] {
        assert!(sprint.contains(call), "sprint missing {call}");
    }

    let travel = super::travel::PROGRAM;
    for state in ["$budget = 3600", "$days = 10", "$travelers = 2", "$pFlights = 35", "$pStay = 35"] {
        assert!(travel.contains(state), "travel missing {state}");
    }
    for call in ["BudgetSplit(", "BudgetSlice(", "@PatchSurface(\"travel-cut\""] {
        assert!(travel.contains(call), "travel missing {call}");
    }
    // LOT 26 anti-overload: static Before-departure checklist removed (-255px);
    // the header badge is reactive to $travelers.
    assert!(!travel.contains("ChecklistBoard("), "travel checklist removed LOT 26");
    assert!(travel.contains("$travelers + \" travelers\""), "travel badge missing reactive travelers");
    assert!(!travel.contains("spark"), "travel spark removed in the 50/50 rebalance, no orphans");

    let rent = super::rent_vs_buy::PROGRAM;
    for state in ["$rent = 2400", "$price = 480000", "$downPct = 20", "$horizon = \"10 yr\"", "$rateMode = \"6.5%\""] {
        assert!(rent.contains(state), "rent missing {state}");
    }
    for call in [
        "ProjectionChart(",
        "ChoiceBar(\"rateMode\", \"Mortgage rate\", $rateMode, [\"5.5%\", \"6.5%\", \"7.5%\", \"8.0%\"])",
        "growth = $rateMode == \"8.0%\" ? 3.0",
        "cash = @Round($price * $downPct / 100, 0) + @Round($price * 0.05, 0)",
        "MetricTile(\"Cash at purchase\"",
        "Not a loan calculation",
    ] {
        assert!(rent.contains(call), "rent missing {call}");
    }
    assert!(!rent.contains("mEquity ="), "chart already displays buy endpoint");
    assert!(!rent.contains("@ToAssistant("), "do not redirect to unrelated suggestions");
    // LOT 26: Horizon is a compact ChoiceBar deriving `years`; duplicate spark gone.
    // `years` (no dollar) is a live derived expression; a `$years` state
    // declaration would freeze the initial horizon and ignore later picks.
    assert!(rent.contains("years = $horizon =="), "rent missing derived years");
    assert!(!rent.contains("$years"), "rent must not freeze a $years state");
    assert!(!rent.contains("SparkBar("), "rent spark removed LOT 26");

    let subs = super::subscriptions::PROGRAM;
    for state in ["$monthlyBurn = 420", "$cap = 300", "$sCloud = 35", "$sTools = 30"] {
        assert!(subs.contains(state), "subscriptions missing {state}");
    }
    for call in [
        "BudgetSplit(", "BudgetSlice(", "@PatchSurface(\"sub-trim\"",
        "projectedCents = @Round(baseCents * (10000 - $cutPct * share) / 10000, 0)",
        "gap = projectedCents - capCents",
        "Still to cut",
        "No subscriptions changed.",
    ] {
        assert!(subs.contains(call), "subscriptions missing {call}");
    }
    assert!(!subs.contains("ChecklistBoard("));
    assert!(!subs.contains("Annual savings"));
    let (_, _, trim) = resolve_patch("sub-trim").expect("trim resolves");
    assert!(trim.contains("$cutPct = 20"));
    assert!(!trim.contains("$monthlyBurn ="), "preserve the user's input");
    assert!(!subs.contains("SparkBar("), "subscriptions spark removed LOT 26");
    assert!(!subs.contains("Target cap"), "subscriptions mCap removed LOT 26");
}

#[test]
fn patches_resolve_and_stay_delta_sized() {
    assert_eq!(PATCHES.len(), 6);
    for patch in PATCHES.iter() {
        let (id, title, program) = resolve_patch(patch.id).expect("patch resolves by id");
        assert_eq!(id, patch.id);
        assert_eq!(title, patch.title);
        assert_eq!(program, patch.program);
        assert!(balanced(program), "{} has unbalanced brackets", patch.id);
        assert!(!program.starts_with("root ="), "{} must not resend root", patch.id);
        assert!(program.lines().count() <= 5, "{} should stay a small delta", patch.id);
    }
    assert_eq!(resolve_patch("stress my yield").map(|p| p.0), Some("savings-stress"));
    assert_eq!(resolve_patch("protect my mornings").map(|p| p.0), Some("sprint-protect"));
    assert_eq!(resolve_patch("trim the budget").map(|p| p.0), Some("laptop-budget"));
    assert_eq!(resolve_patch("trim the subscription burn").map(|p| p.0), Some("sub-trim"));
    assert_eq!(resolve_patch("cut the trip").map(|p| p.0), Some("travel-cut"));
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
    assert_eq!(items.len(), SCENARIOS.len());
    for (item, screen) in items.iter().zip(SCENARIOS.iter()) {
        assert_eq!(item.get("id").and_then(Json::as_str), Some(screen.id));
        assert_eq!(item.get("title").and_then(Json::as_str), Some(screen.title));
        assert_eq!(item.get("prompt").and_then(Json::as_str), Some(screen.prompt));
        assert_eq!(item.get("tag").and_then(Json::as_str), Some(screen.tag));
    }
}

fn valid(program: &str) -> bool {
    balanced(program)
        && reachable_statements(program).contains("root")
        && declarations(program)
            .iter()
            .map(|(name, _)| *name)
            .filter(|name| !name.starts_with('$'))
            .all(|name| reachable_statements(program).contains(name))
}

#[test]
fn prompts_customize_state_and_stay_reachable() {
    let cases = [
        ("travel", "trip to Japan for 5 days with 2 people and a 4500 budget in €"),
        ("savings", "save 30% of my 6000 income over 5 years"),
        ("rent-vs-buy", "rent 2400 for a 480000 home with 20% down over 10 years"),
        ("sprint", "plan 30 hours in manager mode"),
        ("subscriptions", "monthly burn 420 with a 300 cap"),
        ("laptop", "laptop under $2200 with portability priority"),
    ];
    for (id, prompt) in cases {
        let screen = super::all_screens().find(|screen| screen.id == id).expect("screen");
        let (_, program) = customize_program(id, screen.title, screen.program, prompt);
        assert!(valid(&program), "{id} customization broke the program");
    }
}

#[test]
fn prompt_numbers_rewrite_the_expected_states() {
    let travel = super::travel::SCENARIO;
    let (title, program) = customize_program("travel", travel.title, travel.program, "5 days in Japan for 2 people with a 4500 budget in €");
    assert_eq!(title, "Japan Trip Budget");
    for state in ["$budget = 4500", "$days = 5", "$travelers = 2"] {
        assert!(program.contains(state), "travel missing {state}");
    }
    assert!(program.contains("\"€\"") && !program.contains("\"$\""));
    assert!(program.contains("Japan Trip Budget"));

    let savings = super::savings::SCENARIO;
    let (_, program) = customize_program("savings", savings.title, savings.program, "save 30% of my 6000 income over 5 years");
    for state in ["$income = 6000", "$rate = 30", "$months = 60"] {
        assert!(program.contains(state), "savings missing {state}");
    }

    let rent = super::rent_vs_buy::SCENARIO;
    let (_, program) = customize_program("rent-vs-buy", rent.title, rent.program, "rent 2400 for a 480000 home with 20% down over 10 years");
    for state in ["$rent = 2400", "$price = 480000", "$downPct = 20", "$horizon = \"10 yr\""] {
        assert!(program.contains(state), "rent missing {state}");
    }
    assert!(!program.contains("$years"), "preset prompt must not freeze $years");
    assert!(program.contains("[\"5 yr\", \"10 yr\", \"15 yr\", \"20 yr\"]"), "preset prompt must not add a duplicate choice");

    let sprint = super::sprint::SCENARIO;
    let (_, program) = customize_program("sprint", sprint.title, sprint.program, "plan 30 hours in manager mode");
    assert!(program.contains("$focus = 30"));
    assert!(program.contains("$mode = \"Manager\""));

    let subs = super::subscriptions::SCENARIO;
    let (_, program) = customize_program("subscriptions", subs.title, subs.program, "monthly burn 420 with a 300 cap");
    assert!(program.contains("$monthlyBurn = 420"));
    assert!(program.contains("$cap = 300"));

    let laptop = super::laptop::SCENARIO;
    let (_, program) = customize_program("laptop", laptop.title, laptop.program, "laptop under $2200 with portability priority");
    assert!(program.contains("$wPortability = 60"));
    assert!(program.contains("\"Cap: $2,200\""));
}

#[test]
fn high_amounts_widen_slider_bounds_instead_of_overflowing() {
    let travel = super::travel::SCENARIO;
    let (_, program) = customize_program("travel", travel.title, travel.program, "trip to Spain with a 9000 budget for 10 days");
    assert!(program.contains("$budget = 9000"));
    assert!(program.contains("$budget, 500, 15000, 100"), "budget slider max must widen");

    let savings = super::savings::SCENARIO;
    let (_, program) = customize_program("savings", savings.title, savings.program, "save 25% of 20000 income for 24 months");
    assert!(program.contains("$income = 20000"));
    assert!(program.contains("$income, 2000, 24000, 100"));
}

#[test]
fn subscription_numbers_respect_their_labels_and_expand_the_range() {
    let subs = super::subscriptions::SCENARIO;
    for (prompt, total, cap) in [
        ("Monthly subscriptions $500, cap $380", 500, 380),
        ("Réduis mes abonnements : 500 € par mois ; plafond 380 €", 500, 380),
        ("Abonnements : 380 € max, je paie 500 € par mois", 500, 380),
        ("Abonnements : plafond À 380 €, je paie 500 € par mois", 500, 380),
        ("Abonnements : plafond de 380 €, je paie 500 € par mois", 500, 380),
        ("Monthly subscriptions: $380 cap, currently $500", 500, 380),
        ("Monthly subscriptions: cap of $380, currently $500", 500, 380),
        ("Monthly subscriptions: $500, $380 cap", 500, 380),
        ("Monthly subscriptions 500 with a 380 cap", 500, 380),
        ("Abonnements 35 € par mois, plafond 28 €", 35, 28),
        ("Abonnements 1 500 €, plafond 1 250 €", 1500, 1250),
        ("Abonnements 0 €, plafond 0 €", 0, 0),
        ("Abonnements avec plafond 380 €", 420, 380),
        ("Reduce monthly subscriptions of 500 by 20%", 500, 400),
        ("Abonnements : 3 abonnements à 65 € au total, plafond 40 €", 65, 40),
    ] {
        let (_, code) = customize_program("subscriptions", subs.title, subs.program, prompt);
        assert!(valid(&code), "{prompt}");
        assert!(code.contains(&format!("$monthlyBurn = {total}\n")), "{prompt}");
        assert!(code.contains(&format!("$cap = {cap}\n")), "{prompt}");
        assert!(code.contains(&format!("$monthlyBurn, 0, {}, 0.01,", total.max(1000))), "{prompt}");
        assert!(code.contains(&format!("$cap, 0, {}, 0.01,", cap.max(1000))), "{prompt}");
    }
}
