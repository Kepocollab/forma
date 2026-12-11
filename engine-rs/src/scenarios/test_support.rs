//! Shared structural helpers for the scenario test suites.

use std::collections::BTreeSet;

pub(crate) fn declarations(program: &str) -> Vec<(&str, &str)> {
    program
        .lines()
        .map(|line| {
            line.split_once(" = ")
                .unwrap_or_else(|| panic!("statement must be `name = expression`: {line}"))
        })
        .map(|(name, expr)| (name.trim(), expr))
        .collect()
}

pub(crate) fn balanced(program: &str) -> bool {
    let mut stack = Vec::new();
    let mut quote: Option<char> = None;
    let mut escape = false;
    for ch in program.chars() {
        if let Some(open) = quote {
            if escape {
                escape = false;
            } else if ch == '\\' {
                escape = true;
            } else if ch == open {
                quote = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => quote = Some(ch),
            '(' | '[' | '{' => stack.push(ch),
            ')' => {
                if stack.pop() != Some('(') {
                    return false;
                }
            }
            ']' => {
                if stack.pop() != Some('[') {
                    return false;
                }
            }
            '}' => {
                if stack.pop() != Some('{') {
                    return false;
                }
            }
            _ => {}
        }
    }
    quote.is_none() && stack.is_empty()
}

/// Text with quoted literals removed, so labels never look like references.
pub(crate) fn strip_strings(text: &str) -> String {
    let mut out = String::new();
    let mut quote: Option<char> = None;
    let mut escape = false;
    for ch in text.chars() {
        if let Some(open) = quote {
            if escape {
                escape = false;
            } else if ch == '\\' {
                escape = true;
            } else if ch == open {
                quote = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => quote = Some(ch),
            _ => out.push(ch),
        }
    }
    out
}

/// Remove `$state` tokens so they cannot masquerade as statement references.
pub(crate) fn strip_state(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut index = 0;
    while index < chars.len() {
        if chars[index] == '$' {
            index += 1;
            while index < chars.len() && (chars[index].is_alphanumeric() || chars[index] == '_') {
                index += 1;
            }
            out.push(' ');
        } else {
            out.push(chars[index]);
            index += 1;
        }
    }
    out
}

pub(crate) fn has_named_arg_equals(expr: &str) -> bool {
    let chars: Vec<char> = expr.chars().collect();
    let mut quote: Option<char> = None;
    let mut escape = false;
    for (index, ch) in chars.iter().enumerate() {
        if let Some(open) = quote {
            if escape {
                escape = false;
            } else if *ch == '\\' {
                escape = true;
            } else if *ch == open {
                quote = None;
            }
            continue;
        }
        match *ch {
            '"' | '\'' => quote = Some(*ch),
            '=' => {
                let prev = index.checked_sub(1).and_then(|i| chars.get(i)).copied();
                let next = chars.get(index + 1).copied();
                if prev != Some('=') && next != Some('=') {
                    return true;
                }
            }
            _ => {}
        }
    }
    false
}

pub(crate) fn reachable_statements(program: &str) -> BTreeSet<String> {
    let statements = declarations(program);
    let declared: BTreeSet<String> = statements
        .iter()
        .filter(|(name, _)| !name.starts_with('$'))
        .map(|(name, _)| (*name).to_string())
        .collect();
    let mut reached = BTreeSet::new();
    let mut queue = vec!["root".to_string()];
    while let Some(name) = queue.pop() {
        if !reached.insert(name.clone()) {
            continue;
        }
        let mut expression = None;
        for (declared_name, expr) in &statements {
            if *declared_name == name.as_str() {
                expression = Some(*expr);
                break;
            }
        }
        let Some(expr) = expression else {
            continue;
        };
        let cleaned = strip_strings(&strip_state(expr));
        for token in cleaned.split(|ch: char| !(ch.is_alphanumeric() || ch == '_')) {
            if declared.contains(token) && !reached.contains(token) {
                queue.push(token.to_string());
            }
        }
    }
    reached
}
