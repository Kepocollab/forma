//! Focus and purchase prompt customization: sprint hours/mode and laptop weights.

use super::scan::*;

pub(super) fn sprint(program: &str, lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let hours = nums
        .iter()
        .find(|number| followed(lower, number, &["hour", "hours", "heure", "heures", "hr", "hrs"]))
        .or_else(|| nums.iter().find(|number| !number.percent && number.value >= 4.0 && number.value <= 60.0))
        .map(|number| number.value);
    if let Some(hours) = hours {
        let hours = clamp(whole(hours), 8, 40);
        out = set_statement(&out, "$focus", &format!("$focus = {hours}"));
    }
    let mode = if lower.contains("manager") {
        Some("Manager")
    } else if lower.contains("hybrid") || lower.contains("mixte") {
        Some("Hybrid")
    } else if lower.contains("maker") {
        Some("Maker")
    } else {
        None
    };
    if let Some(mode) = mode {
        out = set_statement(&out, "$mode", &format!("$mode = \"{mode}\""));
    }
    out
}

pub(super) fn laptop(program: &str, lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let budget = nums.iter().find(|number| !number.percent && number.value >= 300.0).map(|number| whole(number.value));
    let weights = if lower.contains("portability") || lower.contains("portable") || lower.contains("light") || lower.contains("léger") {
        Some((25, 15, 60))
    } else if lower.contains("value") || lower.contains("price") || lower.contains("cheap") || lower.contains("prix") {
        Some((20, 60, 20))
    } else if lower.contains("battery") || lower.contains("batterie") || lower.contains("autonom") {
        Some((60, 20, 20))
    } else {
        None
    };
    if let Some((battery, value, portability)) = weights {
        out = set_statement(&out, "$wBattery", &format!("$wBattery = {battery}"));
        out = set_statement(&out, "$wValue", &format!("$wValue = {value}"));
        out = set_statement(&out, "$wPortability", &format!("$wPortability = {portability}"));
    }
    if let Some(budget) = budget {
        let budget = clamp(budget, 300, 20_000);
        out = set_statement(
            &out,
            "header",
            &format!("header = SurfaceHeader(\"Laptop & Gear Decision Matrix\", \"Cap: ${}\", \"Copy shortlist\", @CopySummary(\"Shortlist\", \"MacBook Air 14 leads on battery and silence.\"))", grouped(budget)),
        );
    }
    out
}
