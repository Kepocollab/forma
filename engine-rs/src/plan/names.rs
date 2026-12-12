//! Icons, ids and statement names, as in `src/plan/planNames.ts`.

use super::tokens::fold_key;

const ICON_RULES: [(&str, &[&str]); 8] = [
    ("scan", &["cadrage", "cadre", "brief", "scope", "scoping", "recherche", "research", "discovery", "analyse", "analysis", "audit", "kickoff"]),
    ("box", &["prototype", "proto", "maquette", "design", "conception", "build", "mvp", "developpement", "dev", "development", "code"]),
    ("flask-conical", &["test", "tests", "qa", "recette", "validation", "beta", "testing", "review", "revue"]),
    ("clapperboard", &["film", "video", "tournage", "trailer", "teaser", "montage", "storyboard", "clip"]),
    ("flag", &["sortie", "lancement", "launch", "release", "livraison", "delivery", "golive", "jalon", "milestone"]),
    ("megaphone", &["communication", "marketing", "campagne", "campaign", "presse", "press", "annonce"]),
    ("pen-line", &["redaction", "contenu", "content", "copy", "writing", "texte", "doc", "documentation"]),
    ("users", &["formation", "training", "atelier", "workshop", "equipe", "team", "recrutement", "hiring"]),
];

fn ascii_words(text: &str) -> Vec<String> {
    text.split(|ch: char| !(ch.is_ascii_lowercase() || ch.is_ascii_digit()))
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn icon_for_name(name: &str) -> &'static str {
    let words = ascii_words(&fold_key(name));
    for (icon, keys) in ICON_RULES {
        let hit = words.iter().any(|word| keys.contains(&word.as_str()) || keys.contains(&word.strip_suffix('s').unwrap_or(word)));
        if hit {
            return icon;
        }
    }
    "circle-dot"
}

/// Stable ASCII id from a display name; duplicates get -2, -3…
pub fn slug_id(name: &str, taken: &[String]) -> String {
    let mut base = ascii_words(&fold_key(name)).join("-");
    base.truncate(24);
    if base.is_empty() {
        base = "tache".into();
    }
    let mut id = base.clone();
    let mut n = 2;
    while taken.contains(&id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

pub fn pascal(id: &str) -> String {
    id.split('-')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect()
}
