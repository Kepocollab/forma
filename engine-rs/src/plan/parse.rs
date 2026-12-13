//! `parsePlanPrompt` / `isPlanPrompt` main loop (see `src/plan/planPrompt.ts`).

use super::names::{icon_for_name, slug_id};
use super::prompt::{
    count_durations, default_tasks, detect_lang, display_name, eligible, find_start_date, is_parallel, match_task, name_around,
    refs_in, status_in, ParsedPlan, TaskSpec,
};
use super::tokens::{duration_at, has_key, has_unresolved_days, split_clauses, split_sentences, tokenize, Token};
use super::words::*;

pub fn parse(prompt: &str, today: &str) -> Option<ParsedPlan> {
    if has_unresolved_days(prompt) {
        return None;
    }
    let tokens = tokenize(prompt);
    let lang = detect_lang(&tokens);
    let mut used: Vec<usize> = Vec::new();
    let start = find_start_date(prompt, &tokens, today, &mut used).unwrap_or_else(|| today.to_string());
    let live: Vec<Token> = tokens
        .iter()
        .enumerate()
        .map(|(index, token)| if used.contains(&index) { Token { sep: token.sep, ..Token::blank() } } else { token.clone() })
        .collect();
    let mut tasks: Vec<TaskSpec> = Vec::new();
    let mut taken: Vec<String> = Vec::new();
    let mut chain_tail: Option<usize> = None;
    let mut milestone_refs: Vec<String> = Vec::new();
    let wants_launch = has_key(&tokens, LAUNCH_KEYS);

    for sentence in split_sentences(&live) {
        let mut pending_refs: Vec<String> = Vec::new();
        let mut pending_parallel = false;
        let mut branch_tail: Option<usize> = None;
        let mut parallel_ends: Vec<String> = Vec::new();
        let sentence_launch = has_key(&sentence, LAUNCH_KEYS) && count_durations(&sentence) == 0;
        for (words, sequential) in split_clauses(&sentence) {
            let durations: Vec<(usize, f64)> = (0..words.len()).filter_map(|i| duration_at(&words, i).map(|days| (i, days))).collect();
            let refs = refs_in(&words, &tasks);
            let parallel = is_parallel(&words);
            let status = status_in(&words);
            if durations.is_empty() {
                if !refs.is_empty() {
                    pending_refs = refs.clone();
                }
                pending_parallel = pending_parallel || parallel;
                if sentence_launch && !refs.is_empty() {
                    milestone_refs = refs.clone();
                }
                if let Some(status) = status {
                    for token in &words {
                        if !eligible(token) {
                            continue;
                        }
                        if let Some(hit) = match_task(&token.key, &tasks) {
                            tasks[hit].status = status;
                        }
                    }
                }
                continue;
            }
            let siblings = (parallel || pending_parallel) && durations.len() > 1;
            let shared = if sequential {
                if !parallel_ends.is_empty() { parallel_ends.clone() }
                else { branch_tail.or(chain_tail).map(|index| vec![tasks[index].id.clone()]).unwrap_or_default() }
            } else { chain_tail.map(|index| tasks[index].after.clone()).unwrap_or_default() };
            let joined = if !siblings && sequential { &parallel_ends[..] } else { &[] };
            let mut created = Vec::new();
            let mut from = 0;
            for (at, days) in durations {
                if !(1.0..=365.0).contains(&days) {
                    return None;
                }
                let name_tokens = name_around(&words, from, at);
                from = at + 2;
                if name_tokens.is_empty() {
                    return None;
                }
                let name = display_name(&name_tokens);
                let id = slug_id(&name, &taken);
                taken.push(id.clone());
                let explicit = if !refs.is_empty() { refs.clone() } else { pending_refs.clone() };
                let in_parallel = parallel || pending_parallel;
                let main = chain_tail.map(|index| tasks[index].clone());
                let fork = !explicit.is_empty() && main.as_ref().is_some_and(|task| !explicit.contains(&task.id));
                let after: Vec<String> = if !explicit.is_empty() {
                    explicit
                } else if siblings {
                    shared.clone()
                } else if !joined.is_empty() {
                    joined.to_vec()
                } else if let Some(branch) = branch_tail {
                    vec![tasks[branch].id.clone()]
                } else if in_parallel {
                    main.map(|task| task.after).unwrap_or_default()
                } else {
                    main.map(|task| vec![task.id]).unwrap_or_default()
                };
                created.push(id.clone());
                tasks.push(TaskSpec {
                    after: after.into_iter().filter(|dep| *dep != id).collect(),
                    id,
                    icon: icon_for_name(&name),
                    name,
                    days: days as i64,
                    status: status.unwrap_or("todo"),
                    fixed: false,
                });
                if in_parallel || fork || branch_tail.is_some() {
                    branch_tail = Some(tasks.len() - 1);
                } else {
                    chain_tail = Some(tasks.len() - 1);
                }
            }
            parallel_ends = if siblings { created } else { Vec::new() };
            pending_refs.clear();
            pending_parallel = false;
        }
    }

    if tasks.is_empty() {
        if !(wants_launch && has_key(&tokens, PLAN_WORDS)) {
            return None;
        }
        tasks = default_tasks(lang);
        taken.extend(tasks.iter().map(|task| task.id.clone()));
    }
    let has_milestone = tasks.iter().any(|task| {
        let first = tokenize(&task.name);
        LAUNCH_KEYS.contains(&first.first().map_or("", |t| t.key.as_str()))
    });
    if wants_launch && !has_milestone {
        let noun = tokens.iter().find(|t| MILESTONE_NOUNS.contains(&t.key.as_str()));
        let name = match noun {
            Some(token) => display_name(std::slice::from_ref(token)),
            None => (if lang == "fr" { "Sortie" } else { "Launch" }).to_string(),
        };
        let sinks: Vec<String> = tasks
            .iter()
            .filter(|task| !tasks.iter().any(|other| other.after.contains(&task.id)))
            .map(|task| task.id.clone())
            .collect();
        tasks.push(TaskSpec {
            id: slug_id(&name, &taken),
            name,
            days: 1,
            after: if milestone_refs.is_empty() { sinks } else { milestone_refs },
            status: "todo",
            icon: "flag",
            fixed: true,
        });
    }
    let title = match (lang, wants_launch) {
        ("fr", true) => "Lancement",
        ("fr", false) => "Projet",
        (_, true) => "Launch",
        _ => "Project",
    };
    Some(ParsedPlan { lang, title: title.into(), start, tasks })
}

/// Strict gate so existing starters (travel, running, budget…) keep their own flows.
pub fn is_plan_prompt(prompt: &str) -> bool {
    let tokens = tokenize(prompt);
    if has_key(&tokens, TRAVEL_KEYS) || has_key(&tokens, &["storyboard"]) {
        return false;
    }
    let durations = count_durations(&tokens);
    if durations >= 2 {
        return true;
    }
    // A single "5-day launch plan" stays with the universal day planner.
    durations == 0 && has_key(&tokens, LAUNCH_KEYS) && has_key(&tokens, GATE_PLAN_WORDS)
}
