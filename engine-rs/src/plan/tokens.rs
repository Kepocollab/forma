//! Dependency-free tokenizer, line for line with `src/plan/planTokens.ts`.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sep {
    None,
    Comma,
    Stop,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Token {
    pub raw: String,
    pub key: String,
    pub num: Option<f64>,
    pub sep: Sep,
}

impl Token {
    pub fn blank() -> Token {
        Token { raw: String::new(), key: String::new(), num: None, sep: Sep::None }
    }
}

fn fold_char(ch: char) -> Option<&'static str> {
    Some(match ch {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => "a",
        'ç' => "c",
        'è' | 'é' | 'ê' | 'ë' => "e",
        'ì' | 'í' | 'î' | 'ï' => "i",
        'ñ' => "n",
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' => "o",
        'ù' | 'ú' | 'û' | 'ü' => "u",
        'ý' | 'ÿ' => "y",
        'œ' => "oe",
        'æ' => "ae",
        _ => return None,
    })
}

pub fn fold_key(word: &str) -> String {
    let mut out = String::with_capacity(word.len());
    for ch in word.to_lowercase().chars() {
        match fold_char(ch) {
            Some(folded) => out.push_str(folded),
            None => out.push(ch),
        }
    }
    out
}

fn is_letter(ch: char) -> bool {
    ch.to_lowercase().ne(ch.to_uppercase()) || ch.to_lowercase().any(|low| fold_char(low).is_some())
}

pub fn tokenize(text: &str) -> Vec<Token> {
    let mut tokens: Vec<Token> = Vec::new();
    let mut buffer = String::new();
    let mut numeric = false;
    fn flush(tokens: &mut Vec<Token>, buffer: &mut String, numeric: bool) {
        if buffer.is_empty() {
            return;
        }
        let token = if numeric {
            Token { raw: buffer.clone(), key: buffer.clone(), num: buffer.parse::<f64>().ok(), sep: Sep::None }
        } else {
            Token { raw: buffer.clone(), key: fold_key(buffer), num: None, sep: Sep::None }
        };
        tokens.push(token);
        buffer.clear();
    }
    fn push_sep(tokens: &mut Vec<Token>, sep: Sep) {
        if let Some(last) = tokens.last_mut() {
            if last.sep != Sep::None {
                if sep == Sep::Stop {
                    last.sep = Sep::Stop;
                }
                return;
            }
        }
        if !tokens.is_empty() {
            let raw = if sep == Sep::Stop { "." } else { "," };
            tokens.push(Token { raw: raw.into(), key: raw.into(), num: None, sep });
        }
    }
    for ch in text.chars() {
        if ch.is_ascii_digit() {
            if !numeric {
                flush(&mut tokens, &mut buffer, numeric);
            }
            numeric = true;
            buffer.push(ch);
        } else if is_letter(ch) {
            if numeric {
                flush(&mut tokens, &mut buffer, numeric);
            }
            numeric = false;
            buffer.push(ch);
        } else if matches!(ch, '.' | '!' | '?' | ';' | '\n') {
            flush(&mut tokens, &mut buffer, numeric);
            push_sep(&mut tokens, Sep::Stop);
        } else if ch == ',' {
            flush(&mut tokens, &mut buffer, numeric);
            push_sep(&mut tokens, Sep::Comma);
        } else {
            flush(&mut tokens, &mut buffer, numeric);
        }
    }
    flush(&mut tokens, &mut buffer, numeric);
    tokens
}

fn number_word(key: &str) -> Option<f64> {
    Some(match key {
        "un" | "une" | "a" | "an" | "one" => 1.0,
        "deux" | "two" => 2.0,
        "trois" | "three" => 3.0,
        "quatre" | "four" => 4.0,
        "cinq" | "five" => 5.0,
        "six" => 6.0,
        "sept" | "seven" => 7.0,
        "huit" | "eight" => 8.0,
        "neuf" | "nine" => 9.0,
        "dix" | "ten" => 10.0,
        "onze" | "eleven" => 11.0,
        "douze" | "twelve" => 12.0,
        "quinze" | "fifteen" => 15.0,
        "vingt" | "twenty" => 20.0,
        "trente" | "thirty" => 30.0,
        _ => return None,
    })
}

fn day_unit(key: &str) -> Option<f64> {
    match key {
        "jour" | "jours" | "j" | "journee" | "journees" | "day" | "days" | "d" => Some(1.0),
        "semaine" | "semaines" | "sem" | "week" | "weeks" | "wk" | "wks" => Some(7.0),
        _ => None,
    }
}

pub fn number_at(tokens: &[Token], index: usize) -> Option<f64> {
    let token = tokens.get(index)?;
    token.num.or_else(|| number_word(&token.key))
}

/// A duration is a number (digits or word) immediately followed by a day/week unit.
pub fn duration_at(tokens: &[Token], index: usize) -> Option<f64> {
    let value = number_at(tokens, index)?;
    let unit = tokens.get(index + 1)?;
    if unit.sep != Sep::None {
        return None;
    }
    day_unit(&unit.key).map(|factor| value * factor)
}

pub fn has_unresolved_days(text: &str) -> bool {
    let marked = tokenize(&text.replace(&['‐', '‑', '‒', '–', '—', '−', '-'][..], " formaxrange "));
    let tokens: Vec<Token> = marked.iter().enumerate().filter(|(i, token)| {
        token.key != "formaxrange" || i.checked_sub(1).and_then(|j| number_at(&marked, j)).is_none() ||
            marked.get(*i + 1).and_then(|next| day_unit(&next.key)).is_none()
    }).map(|(_, token)| token.clone()).collect();
    (0..tokens.len()).any(|i| {
        if duration_at(&tokens, i).is_none() || i < 2 { return false }
        let between = &tokens[i - 1];
        let left = number_at(&tokens, i - 2).is_some();
        let left_duration = i.checked_sub(3).and_then(|j| duration_at(&tokens, j)).is_some();
        let marked_pair = matches!(between.key.as_str(), "et" | "and") &&
            i.checked_sub(3).is_some_and(|j| matches!(tokens[j].key.as_str(), "entre" | "between"));
        ((matches!(between.key.as_str(), "a" | "to" | "ou" | "or" | "formaxrange") || marked_pair) && (left || left_duration)) ||
            (left && matches!(between.sep, Sep::Comma | Sep::Stop))
    })
}

pub fn seconds_at(tokens: &[Token], index: usize) -> Option<f64> {
    let value = number_at(tokens, index)?;
    let unit = tokens.get(index + 1)?;
    matches!(unit.key.as_str(), "seconde" | "secondes" | "sec" | "secs" | "s" | "second" | "seconds").then_some(value)
}

pub fn has_key(tokens: &[Token], keys: &[&str]) -> bool {
    tokens.iter().any(|token| keys.contains(&token.key.as_str()))
}

pub fn has_pair(tokens: &[Token], first: &str, second: &str) -> bool {
    tokens.windows(2).any(|pair| pair[0].key == first && pair[1].key == second)
}

pub fn split_sentences(tokens: &[Token]) -> Vec<Vec<Token>> {
    let mut out = Vec::new();
    let mut current: Vec<Token> = Vec::new();
    for token in tokens {
        if token.sep == Sep::Stop {
            if !current.is_empty() {
                out.push(std::mem::take(&mut current));
            }
        } else {
            current.push(token.clone());
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

/// Clauses split on commas and on sequential connectors.
pub fn split_clauses(sentence: &[Token]) -> Vec<(Vec<Token>, bool)> {
    let mut out = Vec::new();
    let mut current = Vec::new();
    let mut sequential = false;
    let mut at = 0;
    while let Some(token) = sentence.get(at) {
        let next = sentence.get(at + 1).map(|token| token.key.as_str());
        let long = (token.key == "followed" && next == Some("by")) ||
            (matches!(token.key.as_str(), "suivi" | "suivie") && next == Some("de"));
        let connector = long || matches!(token.key.as_str(), "puis" | "ensuite" | "then");
        if token.sep == Sep::Comma || connector {
            if !current.is_empty() { out.push((std::mem::take(&mut current), sequential)); }
            sequential = connector;
            if long { at += 1; }
        } else {
            current.push(token.clone());
        }
        at += 1;
    }
    if !current.is_empty() { out.push((current, sequential)); }
    out
}
