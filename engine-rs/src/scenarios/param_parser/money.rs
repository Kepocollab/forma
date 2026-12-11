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

pub(super) fn rent(program: &str, raw: &str, _lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let down = nums.iter().find(|number| number.percent && number.value >= 1.0 && number.value <= 80.0).map(|number| number.value);
    let years = nums.iter().find(|number| !number.percent && followed(raw, number, &YEARS)).map(|number| number.value);
    let mut price_index = None;
    let mut price_value = 0.0;
    for (index, number) in nums.iter().enumerate() {
        if !number.percent && number.value >= 50_000.0 && number.value > price_value && !followed(raw, number, &YEARS) {
            price_value = number.value;
            price_index = Some(index);
        }
    }
    let rent_value = nums
        .iter()
        .enumerate()
        .find(|(index, number)| {
            Some(*index) != price_index
                && !number.percent
                && number.value >= 200.0
                && number.value < 50_000.0
                && !followed(raw, number, &YEARS)
        })
        .map(|(_, number)| number.value);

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
    if price_index.is_some() {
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
    if let Some(years) = years {
        let years = clamp(whole(years), 3, 20);
        out = set_statement(&out, "$years", &format!("$years = {years}"));
    }
    out
}

pub(super) fn subscriptions(program: &str, raw: &str, lower: &str, nums: &[Num]) -> String {
    let mut out = program.to_string();
    let cap_index = nums
        .iter()
        .position(|number| {
            !number.percent
                && (preceded(raw, number, &["cap", "target", "objectif", "max", "under"])
                    || followed(raw, number, &["cap", "target", "objectif"]))
        });
    let cap = cap_index.map(|index| nums[index].value);
    let burn = nums
        .iter()
        .enumerate()
        .find(|(index, number)| {
            Some(*index) != cap_index
                && !number.percent
                && number.value >= 20.0
                && (preceded(raw, number, &["burn", "stack", "subscription", "subscriptions", "abonnement", "monthly", "recurring", "spend"])
                    || followed(raw, number, &["burn", "stack", "subscription", "subscriptions", "abonnement", "monthly"]))
        })
        .map(|(_, number)| number.value)
        .or_else(|| {
            nums.iter()
                .enumerate()
                .find(|(index, number)| Some(*index) != cap_index && !number.percent && number.value >= 20.0)
                .map(|(_, number)| number.value)
        });
    if let Some(burn) = burn {
        let burn = clamp(whole(burn), 50, 10_000);
        let max = clamp(ceil_to(burn as f64 * 1.2, 10.0), 1000, 15_000);
        out = set_statement(&out, "$monthlyBurn", &format!("$monthlyBurn = {burn}"));
        out = set_statement(
            &out,
            "slBurn",
            &format!("slBurn = SliderControl(\"monthlyBurn\", \"Monthly subscriptions\", $monthlyBurn, 50, {max}, 10, \"$\", \"/ mo\")"),
        );
    }
    if let Some(cap) = cap {
        let cap = clamp(whole(cap), 50, 10_000);
        let max = clamp(ceil_to(cap as f64 * 1.2, 10.0), 800, 15_000);
        out = set_statement(&out, "$cap", &format!("$cap = {cap}"));
        out = set_statement(
            &out,
            "slCap",
            &format!("slCap = SliderControl(\"cap\", \"Monthly cap\", $cap, 50, {max}, 10, \"$\", \"/ mo\")"),
        );
    }
    apply_currency(&out, currency(lower))
}

