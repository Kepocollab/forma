//! Storyboard prompts, as in `src/plan/storyboard.ts`.

use super::prompt::detect_lang;
use super::tokens::{has_key, has_pair, number_at, seconds_at, tokenize, Sep, Token};
use crate::json::quote;

const SUBJECT_KEYS: &[&str] = &["presenter", "present", "introduce", "showcase", "presente", "lancer", "launch", "pour", "for", "about", "sur"];
const SUBJECT_STOP: &[&str] = &["le", "la", "les", "l", "un", "une", "de", "du", "des", "notre", "nos", "mon", "ma", "mes", "the", "a", "an", "our", "my", "en", "in", "et", "and"];
const KIND_ORDER: [&str; 6] = ["prompt", "diagram", "schedule", "board", "blocks", "schedule"];
const FORMA_FR: [&str; 6] = ["La demande", "Le diagramme", "Le planning", "Le kanban", "Les blocs", "La sortie"];
const FORMA_EN: [&str; 6] = ["The request", "The diagram", "The schedule", "The board", "The blocks", "The launch"];
const STORY_FR: [&str; 6] = ["L’accroche", "La démonstration", "Le résultat", "Les détails", "La preuve", "L’appel à l’action"];
const STORY_EN: [&str; 6] = ["The hook", "The demo", "The result", "The details", "The proof", "The call to action"];

pub fn is_storyboard_prompt(prompt: &str) -> bool {
    let tokens = tokenize(prompt);
    has_key(&tokens, &["storyboard", "storyboards", "scenarimage"]) || has_pair(&tokens, "story", "board")
}

fn subject_of(tokens: &[Token]) -> String {
    for i in (0..tokens.len()).rev() {
        if !SUBJECT_KEYS.contains(&tokens[i].key.as_str()) {
            continue;
        }
        let mut words: Vec<&str> = Vec::new();
        for token in &tokens[i + 1..] {
            if words.len() >= 4 || token.sep != Sep::None || SUBJECT_KEYS.contains(&token.key.as_str()) {
                break;
            }
            if words.is_empty() && SUBJECT_STOP.contains(&token.key.as_str()) {
                continue;
            }
            if token.num.is_some() {
                break;
            }
            words.push(&token.raw);
        }
        if !words.is_empty() {
            return words.join(" ");
        }
    }
    String::new()
}

fn shot_count(tokens: &[Token]) -> i64 {
    for i in 0..tokens.len() {
        let unit = tokens.get(i + 1).map_or("", |t| t.key.as_str());
        if let Some(value) = number_at(tokens, i) {
            if matches!(unit, "plans" | "scenes" | "shots" | "sequences" | "cases" | "panels" | "frames") {
                return value.clamp(1.0, 6.0) as i64;
            }
        }
    }
    3
}

fn round(value: f64) -> i64 {
    (value + 0.5).floor() as i64
}

/// A short hook (20 %) then equal parts: 15 s → 0–3, 3–9, 9–15.
pub fn shot_boundaries(total: i64, count: i64) -> Vec<i64> {
    if count <= 1 {
        return vec![0, total];
    }
    let first = round(total as f64 * 0.2).max(1);
    let mut out = vec![0, first];
    for k in 1..count {
        out.push(first + round(((total - first) * k) as f64 / (count - 1) as f64));
    }
    out
}

pub fn build_storyboard_program(prompt: &str) -> String {
    let tokens = tokenize(prompt);
    let lang = detect_lang(&tokens);
    let fr = lang == "fr";
    let total = (0..tokens.len()).find_map(|i| seconds_at(&tokens, i)).map_or(15, |s| s.clamp(3.0, 180.0) as i64);
    let count = shot_count(&tokens);
    let subject = subject_of(&tokens);
    let product = if !subject.is_empty() { subject.clone() } else if fr { "Votre projet".into() } else { "Your project".into() };
    let about_forma = subject.to_lowercase().contains("forma") || has_key(&tokens, &["diagramme", "diagram", "planning"]);
    let titles = match (about_forma, fr) {
        (true, true) => FORMA_FR,
        (true, false) => FORMA_EN,
        (false, true) => STORY_FR,
        (false, false) => STORY_EN,
    };
    let bounds = shot_boundaries(total, count);
    let prompt_line = match (about_forma, fr) {
        (true, true) => "Planifie ma sortie".to_string(),
        (true, false) => "Plan my launch".to_string(),
        (false, true) => format!("Présente {product}"),
        (false, false) => format!("Introduce {product}"),
    };
    let launch = has_key(&tokens, &["presenter", "present", "lancer", "launch", "lancement", "introduce"]);
    let label = match (fr, launch) {
        (true, true) => "Film de lancement",
        (false, true) => "Launch film",
        _ => "Storyboard",
    };
    let title = if fr { format!("{product} en {total} s") } else { format!("{product} in {total} s") };
    let refs: Vec<String> = (1..=count).map(|k| format!("shot{k}")).collect();
    let mut lines = vec![
        "root = Surface([board])".to_string(),
        format!("board = StoryBoard({}, {}, {total}, [{}], {})", quote(label), quote(&title), refs.join(", "), quote(lang)),
    ];
    for k in 0..count as usize {
        let kind = KIND_ORDER.get(k).copied().unwrap_or("schedule");
        let caption = if kind == "prompt" { prompt_line.as_str() } else { "" };
        let shot_title = titles.get(k).map_or_else(|| format!("{} {}", if fr { "Plan" } else { "Shot" }, k + 1), |t| t.to_string());
        let start = bounds.get(k).copied().unwrap_or(0);
        let end = bounds.get(k + 1).copied().unwrap_or(total);
        lines.push(format!("shot{} = StoryShot({}, {start}, {end}, {}, {})", k + 1, quote(&shot_title), quote(kind), quote(caption)));
    }
    lines.join("\n")
}
