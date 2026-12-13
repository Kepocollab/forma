//! Natural-language plan parser, statement for statement with `src/plan/planPrompt.ts`.

use super::dates::{month_from_word, parse_iso_day, to_iso, Day};
use super::names::{icon_for_name, slug_id};
use super::tokens::{duration_at, has_key, has_pair, tokenize, Sep, Token};
use super::words::*;

#[derive(Clone, Debug, PartialEq)]
pub struct TaskSpec {
    pub id: String,
    pub name: String,
    pub days: i64,
    pub after: Vec<String>,
    pub status: &'static str,
    pub icon: &'static str,
    pub fixed: bool,
}

pub struct ParsedPlan {
    pub lang: &'static str,
    pub title: String,
    pub start: String,
    pub tasks: Vec<TaskSpec>,
}

pub fn detect_lang(tokens: &[Token]) -> &'static str {
    let fr = tokens.iter().filter(|t| FR_MARKERS.contains(&t.key.as_str())).count();
    let en = tokens.iter().filter(|t| EN_MARKERS.contains(&t.key.as_str())).count();
    if fr > en { "fr" } else { "en" }
}

fn year_at(tokens: &[Token], index: usize) -> Option<i64> {
    let num = tokens.get(index)?.num?;
    (1900.0..=2999.0).contains(&num).then_some(num as i64)
}

fn day_at(tokens: &[Token], index: usize) -> Option<i64> {
    let num = tokens.get(index)?.num?;
    (1.0..=31.0).contains(&num).then_some(num as i64)
}

fn key_at(tokens: &[Token], index: usize) -> &str {
    tokens.get(index).map_or("", |token| token.key.as_str())
}

fn iso_from_parts(year: Option<i64>, month: i64, day: i64, today: &str) -> Option<String> {
    let now = parse_iso_day(today)?;
    let mut y = year.unwrap_or(now.year);
    if year.is_none() && (month < now.month || (month == now.month && day < now.day)) {
        y += 1;
    }
    let iso = to_iso(Day { year: y, month, day });
    parse_iso_day(&iso).map(|_| iso)
}

fn iso_pattern(window: &[u8]) -> bool {
    window.iter().enumerate().all(|(i, b)| if i == 4 || i == 7 { *b == b'-' } else { b.is_ascii_digit() })
}

/// "1er mai 2027", "May 1, 2027", "1 May" or "2027-05-01"; marks the tokens it used.
pub(super) fn find_start_date(text: &str, tokens: &[Token], today: &str, used: &mut Vec<usize>) -> Option<String> {
    for (position, window) in text.as_bytes().windows(10).enumerate() {
        if !iso_pattern(window) {
            continue;
        }
        let slice = std::str::from_utf8(window).unwrap_or("");
        if parse_iso_day(slice).is_some() {
            let Some(prefix) = text.get(..position) else { continue };
            let at = tokenize(prefix).len();
            if !slice.split('-').enumerate().all(|(offset, raw)| tokens.get(at + offset).is_some_and(|token| token.raw == raw)) {
                continue;
            }
            used.extend(at..at + 3);
            return Some(slice.to_string());
        }
    }
    for i in 0..tokens.len() {
        if let Some(day) = day_at(tokens, i) {
            let mut j = i + 1;
            if ORDINALS.contains(&key_at(tokens, j)) {
                j += 1;
            }
            let month = tokens.get(j).filter(|t| t.num.is_none()).and_then(|t| month_from_word(&t.key));
            if let Some(month) = month {
                let year = year_at(tokens, j + 1);
                if let Some(iso) = iso_from_parts(year, month, day, today) {
                    used.extend(i..=j + usize::from(year.is_some()));
                    return Some(iso);
                }
            }
        }
        let month = tokens.get(i).filter(|t| t.num.is_none()).and_then(|t| month_from_word(&t.key));
        let after = day_at(tokens, i + 1);
        if let (Some(month), Some(after)) = (month, after) {
            if duration_at(tokens, i + 1).is_some() {
                continue;
            }
            let mut j = i + 2;
            if ORDINALS.contains(&key_at(tokens, j)) {
                j += 1;
            }
            if tokens.get(j).map(|t| t.sep) == Some(Sep::Comma) && year_at(tokens, j + 1).is_some() {
                j += 1;
            }
            let year = year_at(tokens, j);
            if let Some(iso) = iso_from_parts(year, month, after, today) {
                used.extend(i..j + usize::from(year.is_some()));
                return Some(iso);
            }
        }
    }
    None
}

pub(super) fn eligible(token: &Token) -> bool {
    token.sep == Sep::None && token.num.is_none() && !STOP.contains(&token.key.as_str()) && token.key.chars().count() > 1
}

pub(super) fn display_name(words: &[Token]) -> String {
    let raw = words.iter().map(|t| t.raw.as_str()).collect::<Vec<_>>().join(" ");
    let mut chars = raw.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => raw,
    }
}

pub(super) fn name_around(tokens: &[Token], from: usize, num_index: usize) -> Vec<Token> {
    let mut before: Vec<Token> = Vec::new();
    let mut k = num_index;
    while k > from {
        k -= 1;
        if !eligible(&tokens[k]) {
            if !before.is_empty() {
                break;
            }
            continue;
        }
        before.insert(0, tokens[k].clone());
        if before.len() == 3 {
            break;
        }
    }
    if !before.is_empty() {
        return before;
    }
    let mut after = Vec::new();
    let mut k = num_index + 2;
    while matches!(key_at(tokens, k), "de" | "d" | "of" | "du") {
        k += 1;
    }
    while let Some(token) = tokens.get(k).filter(|t| eligible(t)) {
        if after.len() == 3 {
            break;
        }
        after.push(token.clone());
        k += 1;
    }
    after
}

fn stem(key: &str) -> &str {
    key.strip_suffix('s').or_else(|| key.strip_suffix('x')).unwrap_or(key)
}

pub(super) fn match_task(key: &str, tasks: &[TaskSpec]) -> Option<usize> {
    let wanted = stem(key);
    let wanted_len = wanted.chars().count();
    tasks.iter().position(|task| {
        task.name.split(' ').any(|word| {
            let tokens = tokenize(word);
            let k = stem(tokens.first().map_or("", |t| t.key.as_str()));
            k == wanted || (wanted_len >= 4 && k.starts_with(wanted)) || (k.chars().count() >= 4 && wanted.starts_with(k))
        })
    })
}

pub(super) fn refs_in(tokens: &[Token], tasks: &[TaskSpec]) -> Vec<String> {
    let Some(at) = tokens.iter().position(|t| AFTER_KEYS.contains(&t.key.as_str())) else { return Vec::new() };
    let mut ids: Vec<String> = Vec::new();
    for k in at + 1..tokens.len() {
        if duration_at(tokens, k).is_some() {
            break;
        }
        if !eligible(&tokens[k]) {
            continue;
        }
        if let Some(hit) = match_task(&tokens[k].key, tasks) {
            if !ids.contains(&tasks[hit].id) {
                ids.push(tasks[hit].id.clone());
            }
        }
    }
    ids
}

pub(super) fn status_in(tokens: &[Token]) -> Option<&'static str> {
    if has_key(tokens, DONE_KEYS) {
        return Some("done");
    }
    let doing = has_key(tokens, DOING_KEYS) || has_pair(tokens, "en", "cours") || has_pair(tokens, "in", "progress");
    doing.then_some("doing")
}

pub(super) fn is_parallel(tokens: &[Token]) -> bool {
    has_key(tokens, PARALLEL_KEYS) || has_pair(tokens, "meme", "temps") || has_pair(tokens, "same", "time")
}

pub fn count_durations(tokens: &[Token]) -> usize {
    (0..tokens.len()).filter(|&index| duration_at(tokens, index).is_some()).count()
}

pub(super) fn default_tasks(lang: &str) -> Vec<TaskSpec> {
    let names = if lang == "fr" { ["Cadrage", "Prototype", "Tests", "Film"] } else { ["Scoping", "Prototype", "Testing", "Film"] };
    let rows: [(i64, i64); 4] = [(2, -1), (5, 0), (3, 1), (6, 0)];
    let ids: Vec<String> = names.iter().map(|name| slug_id(name, &[])).collect();
    rows.iter()
        .enumerate()
        .map(|(index, (days, dep))| TaskSpec {
            id: ids[index].clone(),
            name: names[index].into(),
            days: *days,
            after: if *dep >= 0 { vec![ids[*dep as usize].clone()] } else { Vec::new() },
            status: "todo",
            icon: icon_for_name(names[index]),
            fixed: false,
        })
        .collect()
}

pub fn parse_plan_prompt(prompt: &str, today: &str) -> Option<ParsedPlan> {
    super::parse::parse(prompt, today)
}
