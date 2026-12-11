//! Positional prompt-to-state customization for the six cockpit scenarios.
//!
//! Only numbers and clearly anchored words are rewritten. Every result keeps
//! valid OpenUI Lang 1.0: slider bounds widen instead of overflowing, and no
//! statement is ever added or removed.

mod focus;
mod money;
mod scan;
mod travel;

use focus::{laptop, sprint};
use money::{rent, savings, subscriptions};
use scan::scan_numbers;
use travel::travel;

pub fn customize_program(
    scenario_id: &str,
    base_title: &str,
    base_program: &str,
    prompt: &str,
) -> (String, String) {
    let prompt = prompt.trim();
    if prompt.is_empty() {
        return (base_title.to_string(), base_program.to_string());
    }
    let lower = prompt.to_lowercase();
    let nums = scan_numbers(prompt);
    match scenario_id {
        "travel" => travel(base_title, base_program, prompt, &lower, &nums),
        "savings" => (base_title.to_string(), savings(base_program, prompt, &lower, &nums)),
        "rent-vs-buy" => (base_title.to_string(), rent(base_program, prompt, &lower, &nums)),
        "sprint" => (base_title.to_string(), sprint(base_program, &lower, &nums)),
        "subscriptions" => (base_title.to_string(), subscriptions(base_program, prompt, &lower, &nums)),
        "laptop" => (base_title.to_string(), laptop(base_program, &lower, &nums)),
        _ => (base_title.to_string(), base_program.to_string()),
    }
}
