//! Keyless plan and storyboard generation: the Rust twin of `src/plan/` so the SSE
//! path streams the very same OpenUI Lang program as the browser's Instant path.

mod dates;
mod names;
mod parse;
mod program;
mod prompt;
mod story;
mod tokens;
mod words;
#[cfg(test)]
mod parity_tests;

/// `(id, title, program)` for a plan or storyboard prompt, else `None`.
pub fn resolve_plan_scenario(prompt: &str, today: &str) -> Option<(String, String, String)> {
    if story::is_storyboard_prompt(prompt) {
        return Some(("storyboard".into(), "Storyboard".into(), story::build_storyboard_program(prompt)));
    }
    if !parse::is_plan_prompt(prompt) {
        return None;
    }
    let plan = prompt::parse_plan_prompt(prompt, today)?;
    let code = program::build_plan_program(&plan);
    Some(("project-plan".into(), plan.title, code))
}

pub fn today() -> String {
    dates::today_iso()
}
