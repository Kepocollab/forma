//! Frozen OpenUI Lang 1.0 programs and prompt/intent resolution.
//!
//! Six everyday scenarios, two chained follow-up screens and six in-place
//! `mergeStatements` patches. All programs are positional OpenUI Lang 1.0:
//! `root = Surface(...)` first, one statement per line.

use crate::json::quote;

mod chained;
mod laptop;
mod param_parser;
mod patches;
mod rent_vs_buy;
mod savings;
mod sprint;
mod subscriptions;
mod travel;
mod universal;
#[cfg(test)]
mod contract_tests;
#[cfg(test)]
mod lang_tests;
#[cfg(test)]
mod test_support;

pub struct Scenario {
    pub id: &'static str,
    pub title: &'static str,
    pub prompt: &'static str,
    pub tag: &'static str,
    pub keywords: &'static [&'static str],
    pub program: &'static str,
}

pub struct Patch {
    pub id: &'static str,
    pub title: &'static str,
    pub program: &'static str,
}

pub static SCENARIOS: [Scenario; 6] = [
    savings::SCENARIO,
    rent_vs_buy::SCENARIO,
    laptop::SCENARIO,
    sprint::SCENARIO,
    travel::SCENARIO,
    subscriptions::SCENARIO,
];

pub static CHAINED: [Scenario; 2] = [chained::ALLOCATION, chained::LAPTOP_CHECKLIST];

pub static PATCHES: [Patch; 6] = [
    patches::SAVINGS_STRESS,
    patches::LAPTOP_BUDGET,
    patches::SPRINT_PROTECT,
    patches::TRAVEL_CUT,
    patches::RENT_STRESS,
    patches::SUB_TRIM,
];

pub fn all_screens() -> impl Iterator<Item = &'static Scenario> {
    SCENARIOS.iter().chain(CHAINED.iter())
}

/// Resolve an explicit id first, then score the prompt against keywords.
/// Unknown ids and empty prompts fall back to the savings simulator.
/// With a non-empty prompt the chosen program is customized positionally
/// (travel destination, amounts, currencies, horizons) before streaming.
pub fn resolve_program(scenario_id: &str, prompt: &str) -> (String, String, String) {
    let raw = scenario_id.trim().to_ascii_lowercase();
    let canonical = canonical_id(&raw);
    let chosen = all_screens()
        .find(|screen| screen.id == raw)
        .or_else(|| all_screens().find(|screen| screen.id == canonical));
    let chosen = match chosen {
        Some(screen) => screen,
        None => {
            if let Some(universal) = universal::universal_program(prompt) {
                return universal;
            }
            let haystack = normalize(prompt);
            let mut best: Option<(&'static Scenario, usize)> = None;
            for screen in all_screens() {
                let score = screen
                    .keywords
                    .iter()
                    .filter(|keyword| haystack.contains(**keyword))
                    .map(|keyword| keyword.split_whitespace().count())
                    .sum::<usize>();
                if score > 0 && best.map_or(true, |(_, top)| score > top) {
                    best = Some((screen, score));
                }
            }
            best.map(|(screen, _)| screen).unwrap_or(&SCENARIOS[0])
        }
    };
    let prompt = prompt.trim();
    let (title, program) = if prompt.is_empty() {
        (chosen.title.to_string(), chosen.program.to_string())
    } else {
        param_parser::customize_program(chosen.id, chosen.title, chosen.program, prompt)
    };
    (chosen.id.to_string(), title, program)
}

/// Resolve a patch by id, with a tolerant fallback on obvious intent words.
pub fn resolve_patch(patch_id: &str) -> Option<(&'static str, &'static str, &'static str)> {
    let id = patch_id.trim().to_ascii_lowercase();
    if let Some(patch) = PATCHES.iter().find(|patch| patch.id == id) {
        return Some((patch.id, patch.title, patch.program));
    }
    let fallback = if id.contains("budget") || id.contains("price") || id.contains("laptop") {
        "laptop-budget"
    } else if id.contains("travel") || id.contains("trip") || id.contains("flight") {
        "travel-cut"
    } else if id.contains("rent") || id.contains("mortgage") || id.contains("housing") {
        "rent-stress"
    } else if id.contains("subscription") || id.contains("burn") {
        "sub-trim"
    } else if id.contains("stress") || id.contains("yield") {
        "savings-stress"
    } else if id.contains("morning") || id.contains("protect") {
        "sprint-protect"
    } else {
        return None;
    };
    PATCHES
        .iter()
        .find(|patch| patch.id == fallback)
        .map(|patch| (patch.id, patch.title, patch.program))
}

/// JSON array served by `GET /api/scenarios`.
pub fn scenarios_json() -> String {
    let rows: Vec<String> = SCENARIOS
        .iter()
        .map(|screen| {
            format!(
                "{{\"id\":{},\"title\":{},\"prompt\":{},\"tag\":{}}}",
                quote(screen.id),
                quote(screen.title),
                quote(screen.prompt),
                quote(screen.tag)
            )
        })
        .collect();
    format!("[{}]", rows.join(","))
}

fn canonical_id(raw: &str) -> &str {
    match raw {
        "finalist" | "finalist-checklist" | "checklist" => "laptop-checklist",
        "portfolio" | "portfolio-split" | "split" => "allocation",
        "laptop-matrix" | "laptops" | "gear" => "laptop",
        "deep-work" | "deepwork" | "planner" | "week" => "sprint",
        "finance" | "money" | "runway" => "savings",
        "travel-budget" | "trip" | "vacation" => "travel",
        "rent" | "rent-buy" | "housing" | "mortgage" | "home" => "rent-vs-buy",
        "subscription" | "subs" | "burn" | "recurring" => "subscriptions",
        _ => raw,
    }
}

fn normalize(text: &str) -> String {
    let cleaned: String = text
        .to_lowercase()
        .chars()
        .map(|ch| if ch.is_alphanumeric() { ch } else { ' ' })
        .collect();
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}
