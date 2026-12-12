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

fn running_plan(prompt: &str) -> Option<(String, String, String)> {
    let text = normalize(prompt);
    let words: Vec<_> = text.split_whitespace().collect();
    if !words.windows(2).any(|w| w == ["half", "marathon"])
        || !words.windows(2).any(|w| w[0] == "10" && matches!(w[1], "week" | "weeks"))
    {
        return None;
    }
    let km = words.windows(3).enumerate().find_map(|(i, w)| {
        let weekly = w[2] == "week" || (w[2] == "per" && words.get(i + 3) == Some(&"week"));
        if w[1] == "km" && weekly { w[0].parse::<u16>().ok() } else { None }
    })?;
    if !(18..=56).contains(&km) || km % 2 != 0 { return None; }
    let (id, title, source) = resolve_program("running", "");
    let mut code = source.replace("$weeklyKm = 32", &format!("$weeklyKm = {km}"));
    for day in ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] {
        if text.contains(&format!("{} long run", day.to_ascii_lowercase())) {
            code = code.replace("$longDay = \"Sunday\"", &format!("$longDay = \"{day}\""));
            break;
        }
    }
    Some((id, title, code))
}

/// Resolve an explicit id first, then score the prompt against keywords.
/// Unknown ids and empty prompts fall back to the savings simulator.
/// With a non-empty prompt the chosen program is customized positionally
/// (travel destination, amounts, currencies, horizons) before streaming.
pub fn resolve_program(scenario_id: &str, prompt: &str) -> (String, String, String) {
    let raw = scenario_id.trim().to_ascii_lowercase();
    if raw.is_empty() {
        let phrase = prompt.trim().trim_end_matches(['.', '!', '?']).to_ascii_lowercase();
        let starter = match phrase.as_str() {
            "plan a half marathon" | "plan my first half marathon in 10 weeks" => "running",
            "compare cities" => "cities",
            "plan my week" => "sprint",
            "simulate income" => "income",
            _ => "",
        };
        if !starter.is_empty() {
            return resolve_program(starter, "");
        }
        if let Some(plan) = running_plan(prompt) {
            return plan;
        }
        if let Some(generated) = crate::plan::resolve_plan_scenario(prompt, &crate::plan::today()) {
            return generated;
        }
    }
    // These one-click examples share the exact same Lang sources as the browser.
    let sample = match raw.as_str() {
        "running" => ("Half marathon · 10 weeks", include_str!("../../src/engine/programs/running.openui")),
        "cities" => ("Lisbon, Porto or Valencia?", include_str!("../../src/engine/programs/cities.openui")),
        "income" => ("Freelance income", include_str!("../../src/engine/programs/income.openui")),
        _ => ("", ""),
    };
    if !sample.1.is_empty() {
        return (raw, sample.0.into(), sample.1.into());
    }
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
            match_catalog(prompt)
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

fn match_catalog(prompt: &str) -> &'static Scenario {
    let haystack = normalize(prompt);
    let has_word = |word: &str| haystack.split_whitespace().any(|token| token == word);
    if has_word("louer") && has_word("acheter") {
        return &rent_vs_buy::SCENARIO;
    }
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
