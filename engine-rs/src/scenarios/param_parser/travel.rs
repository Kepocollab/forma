//! Travel prompt customization: budget, days, travelers, currency, destination.

use super::scan::*;

pub(super) fn travel(base_title: &str, program: &str, raw: &str, lower: &str, nums: &[Num]) -> (String, String) {
    let mut out = program.to_string();
    let days = nums.iter().find(|number| followed(raw, number, &DAYS)).map(|number| number.value);
    let travelers = nums.iter().find(|number| followed(raw, number, &PEOPLE)).map(|number| number.value);
    let budget = nums
        .iter()
        .find(|number| !number.percent && number.value >= 50.0 && money_like(raw, number))
        .map(|number| number.value)
        .or_else(|| {
            nums.iter()
                .find(|number| {
                    !number.percent
                        && number.value >= 200.0
                        && !followed(raw, number, &DAYS)
                        && !followed(raw, number, &PEOPLE)
                })
                .map(|number| number.value)
        });

    if let Some(days) = days {
        let days = clamp(whole(days), 2, 90);
        let max = clamp(ceil_to(days as f64 * 1.25, 5.0), 30, 120);
        out = set_statement(&out, "$days", &format!("$days = {days}"));
        out = set_statement(
            &out,
            "slDays",
            &format!("slDays = SliderControl(\"days\", \"Trip length\", $days, 2, {max}, 1, null, \" days\")"),
        );
    }
    if let Some(travelers) = travelers {
        let travelers = clamp(whole(travelers), 1, 12);
        let max = clamp(ceil_to(travelers as f64, 2.0), 6, 14);
        out = set_statement(&out, "$travelers", &format!("$travelers = {travelers}"));
        out = set_statement(
            &out,
            "slTravelers",
            &format!("slTravelers = SliderControl(\"travelers\", \"Travelers\", $travelers, 1, {max}, 1, null, null)"),
        );
    }
    if let Some(budget) = budget {
        let budget = clamp(whole(budget), 500, 100_000);
        let max = if budget <= 8000 {
            8000
        } else {
            ((budget as f64 * 1.5 / 5000.0).ceil() as i64 * 5000).max(15000)
        };
        out = set_statement(&out, "$budget", &format!("$budget = {budget}"));
        out = set_statement(
            &out,
            "slBudget",
            &format!("slBudget = SliderControl(\"budget\", \"Trip budget\", $budget, 500, {max}, 100, \"$\", null)"),
        );
    }
    let mut title = base_title.to_string();
    if let Some(place) = destination(raw) {
        title = format!("{place} Trip Budget");
        out = retitle(&out, base_title, &title);
    }
    (title, apply_currency(&out, currency(lower)))
}

