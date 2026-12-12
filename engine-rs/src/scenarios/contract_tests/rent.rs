use super::{customize_program, resolve_patch, resolve_program, valid};

#[test]
fn rent_currency_is_shared_by_the_summary_metrics_and_chart() {
    let (_, _, code) = resolve_program("", "Louer ou acheter, 2400 € par mois sur 5 ans");
    assert!(!code.contains("\"$\""));
    assert!(code.contains("@FormatCurrency($rent, \"€\")"));
    assert!(code.contains("@FormatCurrency(cash, \"€\")"));
    assert!(code.contains("\"€\", \"Buy\", \"Rent\")"));
}

#[test]
fn rent_prompts_resolve_without_a_preset_id_and_separate_rent_from_duration() {
    for (prompt, years, rent) in [
        ("Rent vs Buy, rent 1800 per month", 10, 1800),
        ("Rent vs Buy, rent 1800/month for 12 yrs", 12, 1800),
        ("Rent vs Buy over a 144-month horizon", 12, 2400),
        ("Louer ou acheter sur 12 ans", 12, 2400),
        ("Louer 1\u{202f}800 € vs acheter 480\u{202f}000 € sur 12 ans", 12, 1800),
        ("Louer ou acheter, loyer 1,8k €/mois sur 10,5 ans", 11, 1800),
        ("Acheter ou louer sur 9 années", 9, 2400),
        ("Louer vs acheter sur 12 annees", 12, 2400),
        ("Louer ou acheter, loyer 1 800 par mois sur 12 ans", 12, 1800),
    ] {
        let (id, _, code) = resolve_program("", prompt);
        assert_eq!(id, "rent-vs-buy", "{prompt}");
        assert!(code.contains(&format!("$horizon = \"{years} yr\"")), "{prompt}");
        assert!(code.contains(&format!("$rent = {rent}\n")), "{prompt}");
        assert!(code.contains("$price = 480000"), "{prompt}");
    }
}

#[test]
fn rent_horizon_custom_choices_stay_live_unique_and_reachable() {
    let rent = super::super::rent_vs_buy::SCENARIO;
    let presets = "[\"5 yr\", \"10 yr\", \"15 yr\", \"20 yr\"]";
    let base_expr = "years = $horizon == \"5 yr\" ? 5 : ($horizon == \"15 yr\" ? 15 : ($horizon == \"20 yr\" ? 20 : 10))";

    for prompt in ["Rent vs Buy for 12 years", "Louer ou acheter sur 12 ans", "sur 12 années"] {
        let (_, program) = customize_program("rent-vs-buy", rent.title, rent.program, prompt);
        assert!(program.contains("$horizon = \"12 yr\""), "{prompt} must select 12 yr: {program}");
        assert!(program.contains("[\"5 yr\", \"10 yr\", \"12 yr\", \"15 yr\", \"20 yr\"]"), "{prompt} must add one sorted 12 yr choice");
        assert!(program.contains("($horizon == \"12 yr\" ? 12 :"), "{prompt} must add a live 12 branch");
        assert!(!program.contains("$years"), "{prompt} must not freeze $years");
        assert!(valid(&program), "{prompt} customization must stay reachable");
    }

    for (prompt, label) in [
        ("Rent vs Buy for 15 years", "15 yr"),
        ("Rent vs Buy for 10 years", "10 yr"),
        ("Rent vs Buy for 5 years", "5 yr"),
        ("Louer ou acheter sur 15 ans", "15 yr"),
    ] {
        let (_, program) = customize_program("rent-vs-buy", rent.title, rent.program, prompt);
        assert!(program.contains(&format!("$horizon = \"{label}\"")), "{prompt} must select {label}");
        assert!(program.contains(presets), "{prompt} must keep exactly the preset choices");
        assert!(program.contains(base_expr), "{prompt} must keep the base derived expression");
        assert!(!program.contains("$years"), "{prompt} must not freeze $years");
    }

    // Upper bound: Rust previously clamped at 20 while TS allowed 40.
    // The union (3..=40) is preserved on both sides so no supported prompt shrinks.
    for (prompt, label) in [("Rent vs Buy for 25 years", "25 yr"), ("Rent vs Buy for 30 years", "30 yr")] {
        let (_, program) = customize_program("rent-vs-buy", rent.title, rent.program, prompt);
        assert!(program.contains(&format!("$horizon = \"{label}\"")), "{prompt} must select {label}");
        assert!(program.contains(&format!("\"{label}\"")), "{prompt} must add the custom choice");
        assert!(valid(&program), "{prompt} customization must stay reachable");
    }
    let (_, capped) = customize_program("rent-vs-buy", rent.title, rent.program, "Rent vs Buy for 45 years");
    assert!(capped.contains("$horizon = \"40 yr\""), "years above the cap clamp to 40");

    let (_, months) = customize_program("rent-vs-buy", rent.title, rent.program, "rent 2400 over 120 months");
    assert!(months.contains("$horizon = \"10 yr\""), "120 months must derive the 10 yr horizon");
    assert!(months.contains("$rent = 2400"), "months prompt keeps the rent amount");

    let (_, _, stress) = resolve_patch("rent-stress").expect("rent stress resolves");
    assert_eq!(stress.trim(), "$rateMode = \"8.0%\"");
    assert!(rent.program.contains("growth, years * 12"), "chart reads rate and live years");
    assert!(rent.program.contains("6.5, years * 12"), "comparison reads live years");
    assert!(!stress.contains("$years"), "stress patch must not freeze $years");
}
