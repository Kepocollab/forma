//! Universal instant parser: free `A vs B vs C` comparisons and free `N-week` / `N-day` plans.
//! Mirrors `src/engine/universalInstant.ts` byte-for-byte. Housing/travel prompts return `None`.
const EDGE_PUNCT: &[char] = &['.', ',', ';', ':', '!', '?', '(', ')', '[', ']', '{', '}', '"', '\'', '`'];
const TRAVEL_WORDS: &[&str] = &["trip", "trips", "travel", "travels", "traveling", "travelling", "vacation", "vacations", "holiday", "holidays", "flight", "flights", "itinerary", "itineraries", "hotel", "hotels", "destination", "destinations", "voyage", "voyages", "getaway", "getaways", "tour", "tours"];
const HOUSING_PHRASES: &[&str] = &["mortgage", "housing", "home equity", "down payment", "buy a home", "buying a home", "rent vs buy"];
const LEAD_VERBS: &[&str] = &["compare", "comparing", "weigh", "weighing", "evaluate", "assess", "consider", "choose", "pick", "decide", "comparer", "comparez", "compare-moi", "choisir", "choisis", "j’hésite", "j'hésite"];
const FR_MARKERS: &[&str] = &["entre", "contre", "et", "ou", "pour", "avec", "comparer", "comparez", "compare-moi", "choisir", "choisis", "j’hésite", "j'hésite"];
const LEAD_FILLER: &[&str] = &["please", "plan", "make", "create", "build", "design", "draft", "prepare", "give", "show", "help", "i", "want", "need", "a", "an", "the", "my", "for", "me"];
fn clean_token(token: &str) -> &str { token.trim_matches(|c: char| c.is_whitespace() || EDGE_PUNCT.contains(&c)) }
fn lower_clean(token: &str) -> String { clean_token(token).to_lowercase() }
fn escape_quoted(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    for ch in text.chars() { match ch { '\\' | '"' => { out.push('\\'); out.push(ch); } '\n' | '\r' | '\t' => out.push(' '), _ => out.push(ch) } } out
}
fn capitalize_first(text: &str) -> String {
    let mut chars = text.chars(); match chars.next() { None => String::new(), Some(f) => f.to_uppercase().collect::<String>() + chars.as_str() }
}
fn title_part(part: &str) -> String {
    let acronym = part.chars().count() > 1 && part.chars().any(|c| c.is_alphabetic()) && part.chars().filter(|c| c.is_alphabetic()).all(|c| c.is_uppercase());
    if acronym { return part.to_string(); }
    if part.chars().skip(1).any(|c| c.is_uppercase()) { return capitalize_first(part); }
    capitalize_first(&part.to_lowercase())
}
fn title_word(word: &str) -> String { word.split('-').map(title_part).collect::<Vec<_>>().join("-") }
fn is_rent_buy(joined: &str, tokens: &[String]) -> bool {
    let padded = format!(" {joined} ");
    if HOUSING_PHRASES.iter().any(|p| padded.contains(&format!(" {p} "))) { return true; }
    let has = |words: &[&str]| words.iter().any(|w| tokens.iter().any(|t| t == w));
    if has(&["louer"]) && has(&["acheter"]) { return true; }
    has(&["rent", "renting", "rental", "rentals"]) && has(&["buy", "buying", "buys"])
}
struct Comparison {
    candidates: Vec<String>,
    purpose: String,
    lang: &'static str,
}

fn compare_candidates(prompt: &str) -> Option<Comparison> {
    let reordered = prompt.split_once(',').and_then(|(first, rest)| {
        let lead = first.split_whitespace().next()?.to_lowercase();
        matches!(lead.as_str(), "for" | "pour").then(|| format!("{rest} {first}"))
    });
    let prompt = reordered.as_deref().unwrap_or(prompt);
    let tokens: Vec<_> = prompt.split_whitespace().collect();
    let words: Vec<_> = tokens.iter().map(|t| lower_clean(t)).collect();
    let word = |i: usize| words.get(i).map(String::as_str).unwrap_or_default();
    let prefixes = ["which is better", "who is better", "should i", "can you", "could you", "peux-tu", "pouvez-vous", "please", "qui", "que", "lequel", "laquelle"];
    let prefix = prefixes.iter().find(|p| p.split_whitespace().enumerate().all(|(i, part)| part == word(i)));
    let mut start = prefix.map_or(0, |p| p.split_whitespace().count());
    let explicit = LEAD_VERBS.contains(&word(start)) || prefix.is_some_and(|p| p.ends_with("better"));
    if explicit {
        if LEAD_VERBS.contains(&word(start)) { start += 1; }
        if matches!(word(start), "between" | "entre") {
            start += 1;
        }
    } else {
        start = 0;
    }
    let end = (start + 1..words.len())
        .find(|&i| matches!(word(i), "for" | "pour"))
        .unwrap_or(words.len());
    let vs = (start..end).any(|i| matches!(word(i), "vs" | "versus" | "contre"));
    let bare_choice = !vs && !explicit;
    if bare_choice && (!(start..end).any(|i| matches!(word(i), "or" | "ou")) || LEAD_FILLER.contains(&word(start))) {
        return None;
    }
    let separators: &[&str] = if vs { &["vs", "versus", "contre"] } else if bare_choice { &["or", "ou"] } else { &["and", "or", "et", "ou", "avec", "with", "to", "&"] };
    let mut segments: Vec<Vec<&str>> = vec![vec![]];
    for i in start..end {
        if separators.contains(&word(i)) {
            segments.push(vec![]);
        } else {
            segments.last_mut()?.push(tokens[i]);
        }
    }
    if segments.len() == 1 && !segments[0].iter().any(|t| t.contains(',')) {
        return None;
    }
    let mut candidates = Vec::new();
    let mut seen = Vec::new();
    for segment in segments {
        if segment.is_empty() {
            return None;
        }
        let joined = segment.join(" ");
        for part in joined.split(',').filter(|p| !p.trim().is_empty()) {
            let parts: Vec<_> = part.split_whitespace().map(clean_token).filter(|w| !w.is_empty()).collect();
            let first = parts.first()?;
            let first_char = first.chars().next()?;
            let max_words = if bare_choice { 3 } else { 6 };
            if parts.len() > max_words || first_char.is_ascii_digit() || matches!(first_char, '$' | '€' | '£' | '¥') {
                return None;
            }
            if !vs && LEAD_VERBS.contains(&first.to_lowercase().as_str()) {
                return None;
            }
            let name = if first.chars().any(char::is_uppercase) { parts.join(" ") } else { capitalize_first(&parts.join(" ")) };
            let key = name.to_lowercase();
            if !seen.contains(&key) {
                seen.push(key);
                candidates.push(name);
            }
        }
    }
    if candidates.len() < 2 {
        return None;
    }
    let purpose = clean_token(&tokens.get(end + 1..).unwrap_or_default().join(" ")).to_string();
    let lang = if words.iter().any(|w| FR_MARKERS.contains(&w.as_str())) { "fr" } else { "en" };
    Some(Comparison { candidates, purpose, lang })
}

fn comparison_program(c: &Comparison) -> (String, String, String) {
    let candidates = &c.candidates;
    let joined = candidates.join(" vs ");
    let title = if candidates.len() == 2 || joined.chars().count() <= 64 {
        joined
    } else {
        format!("{} vs {} +{}", candidates[0], candidates[1], candidates.len() - 2)
    };
    let names = candidates.iter().map(|value| format!(r#""{}""#, escape_quoted(value))).collect::<Vec<_>>().join(", ");
    let args = format!(r#"[{names}], "{}", "{}", $evidence"#, escape_quoted(&c.purpose), c.lang);
    let copy = if c.lang == "fr" { "Copier le résumé" } else { "Copy summary" };
    let heading = escape_quoted(&title);
    let lines = [
        "root = Surface([header, board])".to_string(),
        r#"$evidence = """#.to_string(),
        format!(r#"header = SurfaceHeader("{heading}", "", "{copy}", @CopySummary("{heading}", @EvidenceSummary({args})))"#),
        format!("board = EvidenceGrid({args})"),
    ];
    ("universal-compare".to_string(), title, format!("{}\n", lines.join("\n")))
}
struct Horizon { count: usize, weeks: bool, start: usize, end: usize }
fn find_horizon(text: &str) -> Option<Horizon> {
    let chars: Vec<char> = text.chars().collect(); let digit = |i: usize| chars.get(i).map_or(false, |c| c.is_ascii_digit()); let mut i = 0;
    while i < chars.len() {
        if !digit(i) || (i > 0 && digit(i - 1)) { i += 1; continue; }
        let mut j = i; while digit(j) { j += 1; }
        if j - i > 3 { i = j; continue; }
        let mut k = j; while matches!(chars.get(k), Some(' ' | '\t' | '-')) { k += 1; }
        let mut l = k; while chars.get(l).map_or(false, |c| c.is_ascii_alphabetic()) { l += 1; }
        let unit_word: String = chars[k..l].iter().collect::<String>().to_lowercase();
        if !["week", "weeks", "day", "days"].contains(&unit_word.as_str()) { i += 1; continue; }
        let raw: usize = chars[i..j].iter().collect::<String>().parse().ok()?; if raw == 0 { i += 1; continue; }
        let weeks = unit_word.starts_with("week"); return Some(Horizon { count: raw.min(if weeks { 52 } else { 90 }), weeks, start: i, end: l });
    }
    None
}
fn topic_title(prompt: &str, horizon: &Horizon) -> String {
    let chars: Vec<char> = prompt.chars().collect(); let mut rest: Vec<char> = chars[..horizon.start].to_vec(); rest.push(' '); rest.extend_from_slice(&chars[horizon.end..]);
    let rest: String = rest.into_iter().collect(); let mut words: Vec<String> = rest.split_whitespace().map(clean_token).filter(|w| !w.is_empty()).map(str::to_string).collect();
    while words.first().map_or(false, |w| LEAD_FILLER.contains(&w.to_lowercase().as_str())) { words.remove(0); }
    while words.last().map_or(false, |w| w.to_lowercase() == "please") { words.pop(); } let n = words.len();
    if n > 2 && words[n - 2].to_lowercase() == "for" && words[n - 1].to_lowercase() == "me" { words.pop(); words.pop(); }
    if words.len() > 1 && words.last().map_or(false, |w| w.to_lowercase() == "plan") { words.pop(); }
    words.truncate(6); if words.is_empty() { return "Horizon".to_string(); }
    words.iter().map(|w| title_word(w)).collect::<Vec<_>>().join(" ") }
fn plan_milestones(topic: &str) -> [(&'static str, &'static str); 4] {
    let lower = topic.to_lowercase();
    if ["marathon", "run", "race", "train", "fitness", "workout", "cycl", "swim", "triathlon", "strength", "gym"].iter().any(|w| lower.contains(w)) { return [("Easy aerobic base", "Keep most sessions comfortable and conversational"), ("Longer key sessions", "Add one longer session and recover well"), ("Quality sessions", "Add focused intervals or tempo work"), ("Taper and finish strong", "Ease the load and arrive fresh")]; }
    if ["launch", "product", "ship", "release", "rollout", "debut"].iter().any(|w| lower.contains(w)) { return [("Define the launch promise", "Pick one audience and one measurable goal"), ("Build the smallest complete slice", "Ship something real someone can try"), ("Prepare the rollout", "Line up support, docs and announcements"), ("Launch and learn", "Watch the first signals and fix friction fast")]; }
    if ["study", "learn", "exam", "course", "language", "interview", "coding", "piano", "guitar", "math"].iter().any(|w| lower.contains(w)) { return [("Core foundations", "Cover the fundamentals with active recall"), ("Guided practice", "Work through examples and get feedback"), ("Timed mock runs", "Rehearse under realistic conditions"), ("Review and finish", "Close gaps and consolidate")]; }
    if ["write", "writing", "book", "novel", "essay", "blog", "story"].iter().any(|w| lower.contains(w)) { return [("Outline and first draft", "Get the structure down on the page"), ("Draft the core", "Write the main sections without polishing"), ("Revise for clarity", "Cut, tighten and reorder"), ("Final polish", "Proofread and prepare the final version")]; }
    [("Foundation milestone", "Set a clear baseline and outcome"), ("Momentum milestone", "Build steadily and review what works"), ("Peak milestone", "Push the hardest meaningful step"), ("Finish milestone", "Complete, review and lock the result")]
}
fn range_label(weeks: bool, start: usize, end: usize) -> String {
    let singular = if weeks { "Week" } else { "Day" }; if start == end { format!("{singular} {start}") } else { format!("{singular}s {start}-{end}") } }
fn plan_program(prompt: &str, horizon: &Horizon) -> (String, String, String) {
    let topic = topic_title(prompt, horizon); let count = horizon.count; let unit = if horizon.weeks { "week" } else { "day" };
    let unit_word = if count == 1 { unit.to_string() } else { format!("{unit}s") }; let unit_title = if count == 1 { capitalize_first(unit) } else { format!("{}s", capitalize_first(unit)) };
    let badge = format!("{count}-{unit} plan"); let max = if horizon.weeks { 52 } else { 90 }; let topic_escaped = escape_quoted(&topic); let summary = format!("{count} {unit_word}, phased into 4 milestones.");
    let mut lines: Vec<String> = vec![
        "root = Surface([header, metrics, controls, plan])".to_string(), format!("$horizon = {count}"),
        "$phase = \"All\"".to_string(), "$c1 = true".to_string(), "$c2 = false".to_string(), "$c3 = false".to_string(), "$c4 = false".to_string(),
        format!("header = SurfaceHeader(\"{topic_escaped}\", \"{badge}\", \"Copy plan\", @CopySummary(\"{topic_escaped} plan\", \"{summary}\"))"),
        "metrics = MetricStrip([mHorizon, mPhases, mUnit])".to_string(), format!("mHorizon = MetricTile(\"Horizon\", $horizon + \" {unit_word}\", \"Adjust the slider\", \"signal\")"),
        "mPhases = MetricTile(\"Milestones\", \"4 phases\", \"Foundation to finish\", \"neutral\")".to_string(), format!("mUnit = MetricTile(\"Unit\", \"{unit_title}\", \"{badge} horizon\", \"positive\")"),
        "controls = ControlPanel(\"Shape the horizon\", [slHorizon, spark])".to_string(), format!("slHorizon = SliderControl(\"horizon\", \"Horizon ({unit}s)\", $horizon, 1, {max}, 1, null, \" {unit_word}\")"),
        format!("spark = SparkBar(\"Progress vs {count}-{unit} target\", $horizon, {count}, \"{count} {unit_word}\")"), format!("plan = TimelineBoard(\"{count}-{unit} milestones\", $phase, [t1, t2, t3, t4])"),
    ];
    for (index, (item_title, note)) in plan_milestones(&topic).iter().enumerate() {
        let mut start = (index * count) / 4 + 1; let mut end = ((index + 1) * count) / 4;
        if end < start { end = start; } if end > count { end = count; } if start > count { start = count; }
        let label = range_label(horizon.weeks, start, end);
        lines.push(format!("t{} = TimelineItem(\"phase-{}\", \"{}\", \"{}\", \"{}\", $c{}, \"{}\")", index + 1, index + 1, label, escape_quoted(item_title), label, index + 1, escape_quoted(note)));
    }
    ("universal-plan".to_string(), topic, format!("{}\n", lines.join("\n")))
}
/// Resolve a free comparison or horizon plan prompt, or return `None`.
pub fn universal_program(prompt_text: &str) -> Option<(String, String, String)> {
    let prompt = prompt_text.trim(); if prompt.is_empty() { return None; }
    let lowered: Vec<String> = prompt.split_whitespace().map(lower_clean).filter(|t| !t.is_empty()).collect(); let rent_buy = is_rent_buy(&lowered.join(" "), &lowered);
    if !rent_buy { if let Some(c) = compare_candidates(prompt) { return Some(comparison_program(&c)); } }
    let travel = TRAVEL_WORDS.iter().any(|w| lowered.iter().any(|t| t == w)); if !travel && !rent_buy { if let Some(h) = find_horizon(prompt) { return Some(plan_program(prompt, &h)); } }
    None
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compare_lisbon_tokyo_berlin() {
        let (id, title, code) = universal_program("Compare Lisbon vs Tokyo vs Berlin").expect("compare"); assert_eq!((id.as_str(), title.as_str()), ("universal-compare", "Lisbon vs Tokyo vs Berlin"));
        let args = r#"["Lisbon", "Tokyo", "Berlin"], "", "en", $evidence"#;
        assert!(code.contains(&format!("board = EvidenceGrid({args})")));
        assert!(code.contains(&format!("@EvidenceSummary({args})")));
        assert!(!code.contains("leads") && !code.contains("MatrixCandidate"));
    }
    #[test]
    fn compare_without_positional_bias() {
        for (request, names, use_case, lang) in [
            ("Compare Nova vs Atlas for video editing", "Nova vs Atlas", "video editing", "en"),
            ("Compare Atlas vs Nova for video editing", "Atlas vs Nova", "video editing", "en"),
            ("Comparer A et B pour le montage vidéo ?", "A vs B", "le montage vidéo", "fr"),
            ("Pour le montage vidéo, Nova ou Atlas ?", "Nova vs Atlas", "le montage vidéo", "fr"),
            ("Which is better, Nova or Atlas for video editing?", "Nova vs Atlas", "video editing", "en"),
            ("J’hésite entre Pro et Lite pour ma vidéo", "Pro vs Lite", "ma vidéo", "fr"),
            ("Compare A, B and C for home use", "A vs B vs C", "home use", "en"),
            ("Compare iPhone vs iPhone vs Pixel", "iPhone vs Pixel", "", "en"),
        ] {
            let (_, title, code) = universal_program(request).expect("free comparison");
            assert_eq!(title, names);
            assert!(code.contains(&format!(r#"], "{use_case}", "{lang}", $evidence)"#)), "{request}: {code}");
            assert!(!code.contains("leads") && !code.contains("MatrixCandidate"));
        }
    }
    #[test]
    fn plan_marathon_training() {
        let (id, title, code) = universal_program("12-week marathon training").expect("plan"); assert_eq!((id.as_str(), title.as_str()), ("universal-plan", "Marathon Training"));
        assert!(code.contains("$horizon = 12") && code.contains("TimelineBoard(\"12-week milestones\"") && code.contains("Weeks 1-3") && code.contains("Weeks 10-12"));
        assert!(code.contains("SliderControl(\"horizon\"") && code.contains("SparkBar(") && code.contains("MetricStrip("));
    }
    #[test]
    fn flagship_prompts_are_excluded() { assert!(universal_program("Rent $2,400 vs buy $480k").is_none() && universal_program("10-day Japan trip for 2, €4500").is_none()); }
}
