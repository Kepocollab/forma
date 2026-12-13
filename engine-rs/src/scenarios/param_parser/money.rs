//! Money prompt customization: savings, rent-vs-buy and subscription burn.

use super::scan::*;

pub(super) fn savings(program: &str, raw: &str, lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let income = nums
        .iter()
        .find(|number| {
            !number.percent
                && (preceded(raw, number, &["income", "salary", "earn", "salaire", "revenu", "gagne"])
                    || followed(raw, number, &["income", "salary", "month", "monthly", "mois", "mensuel"])
                    || currency_before(raw, number))
        })
        .map(|number| number.value)
        .or_else(|| {
            nums.iter()
                .find(|number| {
                    !number.percent
                        && number.value >= 500.0
                        && !followed(raw, number, &MONTHS)
                        && !followed(raw, number, &YEARS)
                })
                .map(|number| number.value)
        });
    let rate = nums.iter().find(|number| number.percent && number.value > 0.0 && number.value <= 100.0).map(|number| number.value);
    let horizon = nums
        .iter()
        .find(|number| !number.percent && followed(raw, number, &MONTHS))
        .map(|number| (number.value, false))
        .or_else(|| nums.iter().find(|number| !number.percent && followed(raw, number, &YEARS)).map(|number| (number.value, true)));

    if let Some(income) = income {
        let income = clamp(whole(income), 2000, 100_000);
        let max = if income <= 12000 { 12000 } else { ceil_to(income as f64 * 1.2, 1000.0) };
        out = set_statement(&out, "$income", &format!("$income = {income}"));
        out = set_statement(
            &out,
            "slIncome",
            &format!("slIncome = SliderControl(\"income\", \"Monthly income\", $income, 2000, {max}, 100, \"$\", null)"),
        );
    }
    if let Some(rate) = rate {
        let rate = clamp(whole(rate), 5, 60);
        out = set_statement(&out, "$rate", &format!("$rate = {rate}"));
    }
    if let Some((value, in_years)) = horizon {
        let months = if in_years { whole(value * 12.0) } else { whole(value) };
        let months = clamp(months, 6, 240);
        let max = if months <= 60 { 60 } else { ceil_to(months as f64, 12.0) };
        out = set_statement(&out, "$months", &format!("$months = {months}"));
        out = set_statement(
            &out,
            "slHorizon",
            &format!("slHorizon = SliderControl(\"months\", \"Horizon\", $months, 6, {max}, 6, null, \" months\")"),
        );
    }
    apply_currency(&out, currency(lower))
}

const RENT_PRESETS: [i64; 4] = [5, 10, 15, 20];

// Only an adjacent unit describes a duration. "1800/month" and
// "1800 per month" describe rent even when a horizon follows.
fn unit_after(raw: &str, number: &Num) -> String {
    raw[number.end..]
        .trim_start_matches(|c: char| c.is_whitespace() || c == '-')
        .chars()
        .take_while(|c| c.is_alphabetic())
        .collect::<String>()
        .to_lowercase()
}

fn rent_years_expression(choices: &[i64]) -> String {
    let mut branches: Vec<i64> = choices.iter().copied().filter(|years| *years != 10).collect();
    branches.sort_unstable();
    let mut expression = "10".to_string();
    for (index, years) in branches.iter().enumerate().rev() {
        let branch = format!("$horizon == \"{years} yr\" ? {years} : {expression}");
        expression = if index == 0 { branch } else { format!("({branch})") };
    }
    expression
}

fn apply_rent_horizon(program: &str, years: i64) -> String {
    let mut out = set_statement(program, "$horizon", &format!("$horizon = \"{years} yr\""));
    if RENT_PRESETS.contains(&years) {
        return out;
    }
    let mut choices: Vec<i64> = RENT_PRESETS.to_vec();
    choices.push(years);
    choices.sort_unstable();
    choices.dedup();
    let options: Vec<String> = choices.iter().map(|choice| format!("\"{choice} yr\"")).collect();
    out = set_statement(
        &out,
        "horizonPick",
        &format!("horizonPick = ChoiceBar(\"horizon\", \"Horizon\", $horizon, [{}])", options.join(", ")),
    );
    out = set_statement(&out, "years", &format!("years = {}", rent_years_expression(&choices)));
    out
}

pub(super) fn rent(program: &str, raw: &str, lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let down = nums.iter().find(|number| number.percent && number.value >= 1.0 && number.value <= 80.0).map(|number| number.value);
    let mut years = None;
    let mut months = None;
    let mut rent_value = None;
    let mut price_value = 0.0_f64;
    for number in nums.iter().filter(|n| !n.percent) {
        let value = number.value;
        match unit_after(raw, number).as_str() {
            "year" | "years" | "yr" | "yrs" | "an" | "ans" | "année" | "années" | "annee" | "annees" => {
                years.get_or_insert(value);
            }
            "month" | "months" | "mois" => {
                months.get_or_insert(value);
            }
            _ if value >= 50_000.0 => price_value = price_value.max(value),
            _ if value >= 200.0 => {
                rent_value.get_or_insert(value);
            }
            _ => {}
        }
    }

    if let Some(rent_value) = rent_value {
        let rent_value = clamp(whole(rent_value), 300, 20_000);
        let max = clamp(ceil_to(rent_value as f64 * 1.2, 100.0), 6000, 30_000);
        out = set_statement(&out, "$rent", &format!("$rent = {rent_value}"));
        out = set_statement(
            &out,
            "slRent",
            &format!("slRent = SliderControl(\"rent\", \"Monthly rent\", $rent, 300, {max}, 100, \"$\", \"/ mo\")"),
        );
    }
    if price_value > 0.0 {
        let price = clamp(whole(price_value), 150_000, 5_000_000);
        let max = clamp(ceil_to(price as f64 * 1.2, 50_000.0), 1_200_000, 6_000_000);
        out = set_statement(&out, "$price", &format!("$price = {price}"));
        out = set_statement(
            &out,
            "slPrice",
            &format!("slPrice = SliderControl(\"price\", \"Home price\", $price, 150000, {max}, 10000, \"$\", null)"),
        );
    }
    if let Some(down) = down {
        let down = clamp(whole(down), 5, 40);
        out = set_statement(&out, "$downPct", &format!("$downPct = {down}"));
    }
    if let Some(years) = years.or_else(|| months.map(|value| value / 12.0)) {
        // Shared 3..=40 bound with TS (Rust previously clamped at 20).
        let years = clamp(whole(years), 3, 40);
        out = apply_rent_horizon(&out, years);
    }
    apply_currency(&out, currency(lower))
}

// A prefix must touch its amount. Never reach across a comma or a verb.
fn cap_prefix(left: &str, labels: &[&str]) -> bool {
    let end = left.trim_end_matches(|c: char| c.is_whitespace() || ":=$€£".contains(c));
    let connectors = ["of", "is", "at", "to", "de", "du", "est", "à", "monthly", "mensuel"];
    let mut rest = end;
    for _ in 0..3 {
        let word = rest.rsplit(|c: char| !c.is_alphanumeric()).next().unwrap_or("");
        if labels.iter().any(|label| word.eq_ignore_ascii_case(label)) { return true; }
        if !connectors.contains(&word.to_lowercase().as_str()) { break; }
        rest = rest[..rest.len() - word.len()].trim_end();
    }
    false
}

fn subscription_unit(lower: &str) -> Option<&'static str> {
    // Bounded monthly vocabulary, shared with the browser. Unknown units
    // are not silently assumed to be another monthly amount.
    let allowed = include_str!("../../../../src/engine/programs/subscriptionWords.txt");
    if lower.chars().any(|c| !c.is_alphabetic() && !c.is_ascii_digit() && !c.is_whitespace()
        && !"$€£%:;,.=!?()/".contains(c)) { return None; }
    if lower.match_indices('k').any(|(i, _)| !lower[..i].ends_with(|c: char| c.is_ascii_digit())) { return None; }
    for word in lower.split(|c: char| !c.is_alphabetic()).filter(|w| !w.is_empty()) {
        if !allowed.split_whitespace().any(|w| w == word) { return None; }
    }
    match (lower.contains('€') || has_word(lower, &["eur", "euro", "euros"]),
        lower.contains('$') || has_word(lower, &["usd", "dollar", "dollars"]),
        lower.contains('£') || has_word(lower, &["gbp", "pound", "pounds", "livre", "livres"])) {
        (true, false, false) => Some("€"), (false, _, false) => Some("$"), (false, false, true) => Some("£"),
        _ => None,
    }
}

fn subscription_question(lower: &str) -> String {
    let question = if lower.contains("abonnement") || lower.contains("plafond") {
        "Précise la dépense et le plafond par mois dans une seule devise."
    } else { "Specify the monthly spend and cap in one currency." };
    format!("root = Surface([header])\nheader = SurfaceHeader(\"{question}\")\n")
}

pub(super) fn subscriptions(program: &str, raw: &str, lower: &str, nums: &[Num]) -> String {
    let Some(symbol) = subscription_unit(lower) else { return subscription_question(lower); };
    let labels = ["cap", "plafond", "target", "limit", "limite", "objectif", "max", "maximum", "under", "sous"];
    let mut amounts = Vec::new();
    for (i, n) in nums.iter().enumerate() {
        let start = if i == 0 { 0 } else { nums[i - 1].end };
        let end = nums.get(i + 1).map_or(raw.len(), |next| next.start);
        let left = raw[start..n.start].trim_end();
        let right = raw[n.end..end].trim_start();
        let unit = right.split_whitespace().next().unwrap_or("");
        if n.percent || right.starts_with('%') { continue; }
        let adjacent = right.split(|c: char| !c.is_alphabetic()).next().unwrap_or("").to_ascii_lowercase();
        if ["mo", "month", "months", "mois"].contains(&adjacent.as_str()) { return subscription_question(lower); }
        let cents = whole(n.value * 100.0);
        let symbols = ['$', '€', '£'];
        let money = left.ends_with(&symbols[..]) || right.starts_with(&symbols[..]);
        if !money && has_word(unit, &["subscription", "subscriptions", "abonnement", "abonnements"]) { continue; }
        let suffix = right.trim_start_matches(&symbols[..]).trim_start()
            .split(|c: char| !c.is_alphanumeric()).next().unwrap_or("");
        let after = labels[..8].iter().any(|label| suffix.eq_ignore_ascii_case(label));
        amounts.push((cents, cap_prefix(left, &labels), after));
    }
    let mut burn = None;
    let mut cap = None;
    for (i, &(cents, before, after)) in amounts.iter().enumerate() {
        let is_cap = before || (after && !amounts.get(i + 1).is_some_and(|next| next.1));
        let role = if is_cap { &mut cap } else { &mut burn };
        if cents > 9_007_199_254_740_991 || role.replace(cents).is_some() {
            return subscription_question(lower);
        }
    }
    let cap = cap.or_else(|| {
        let pct = nums.iter().find(|n| n.percent && n.value <= 100.0)?.value;
        Some(whole(burn? as f64 * (100.0 - pct) / 100.0))
    });
    let mut out = program.to_string();
    for (key, value) in [("monthlyBurn", burn), ("cap", cap)] {
        if let Some(cents) = value {
            let amount = cents as f64 / 100.0;
            out = set_statement(&out, &format!("${key}"), &format!("${key} = {amount}"));
            if amount > 1000.0 {
                out = out.replace(&format!("${key}, 0, 1000, 0.01,"), &format!("${key}, 0, {amount}, 0.01,"));
            }
        }
    }
    apply_currency(&out, symbol)
}

#[cfg(test)]
mod tests {
    use crate::scenarios::resolve_program;

    #[test]
    fn ambiguous_money_does_not_invent_a_comparison() {
        for prompt in [
            "Abonnements : je paie 90 € tous les 3 mois, plafond mensuel 40 €",
            "Abonnements : 90 € / 3 mois, plafond mensuel 40 €",
            "Monthly subscriptions: £5 per day, cap £140",
            "Monthly subscriptions: 500 MXN vs 380 USD",
            "Monthly subscriptions: 500 MXN, cap 380 USD",
            "Monthly subscriptions: 500 XYZ, cap 380 XYZ",
            "Abonnements : 1 k€ par mois, plafond 900 €",
            "Abonnements : 1,2 k€, plafond 900 €",
            "Monthly subscriptions: $1 K, cap $900",
            "Abonnements : 35 € ou 50 €", "Monthly subscriptions: $70 cap, $35 cap",
            "Abonnements : 500 $, plafond 380 €", "Monthly subscriptions: $500, cap €380",
            "Abonnements : plafond de 40 €/mois, service 500 €/an",
            "Monthly subscriptions: $40/month cap, service $500/year",
            "Monthly subscriptions: cap $40, annual cost $500", "Abonnements : 500 euros, plafond 380 dollars",
        ] {
            let (id, _, code) = resolve_program("", prompt);
            assert_eq!(id, "subscriptions", "{prompt}");
            assert!(code.contains("Précise") || code.contains("Specify"));
            assert!(!code.contains("MetricTile("));
        }
    }

    #[test]
    fn subscription_cents_are_preserved_by_the_full_resolver() {
        for prompt in [
            "Abonnements 35,49 €, plafond 35,10 €",
            "Abonnements : 35,10 € max, je paie 35,49 €",
            "Monthly subscriptions: $35.10 cap, currently $35.49",
            "Monthly subscriptions: $35.49, cap $35.10",
        ] {
            let (id, _, code) = resolve_program("", prompt);
            assert_eq!(id, "subscriptions", "{prompt}");
            assert!(code.contains("$monthlyBurn = 35.49\n"), "{prompt}");
            assert!(code.contains("$cap = 35.1\n"), "{prompt}");
            assert!(code.contains("gap = projectedCents - capCents"), "{prompt}");
        }
    }
}
