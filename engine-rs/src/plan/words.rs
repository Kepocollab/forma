//! Keyword lists, identical to the constants in `src/plan/planPrompt.ts`.

pub const STOP: &[&str] = &[
    "a", "au", "aux", "apres", "aussi", "avec", "avant", "ce", "cette", "d", "de", "des", "du", "dans", "en", "enfin",
    "et", "faire", "fais", "il", "j", "je", "l", "la", "le", "les", "leur", "ma", "mais", "me", "mes", "mon", "nous",
    "on", "ou", "par", "parallele", "parallelement", "pendant", "plus", "pour", "prepare", "preparer", "prevois",
    "prevoir", "qu", "que", "qui", "sa", "se", "ses", "son", "sur", "ta", "tes", "ton", "un", "une", "vos", "votre",
    "y", "ajoute", "ajouter", "commence", "commencer", "abord", "seulement", "planifie", "planifier", "organise",
    "organiser", "faut", "environ", "an", "and", "after", "also", "as", "at", "be", "before", "by", "do", "for",
    "from", "in", "into", "is", "it", "my", "of", "on", "once", "only", "or", "our", "over", "plan", "prepare",
    "run", "start", "starting", "the", "to", "with", "add", "first", "finally", "next", "schedule", "parallel",
    "same", "time", "while", "meanwhile", "simultaneously", "simultanement", "about", "around", "est", "sont",
    "is", "are", "lance", "lancer", "launch", "dure", "durera", "takes", "take", "lasting", "long",
];
pub const AFTER_KEYS: &[&str] = &["apres", "after", "once", "following", "suite"];
pub const PARALLEL_KEYS: &[&str] = &["parallele", "parallelement", "parallel", "meanwhile", "simultanement", "simultaneously", "alongside"];
pub const MILESTONE_NOUNS: &[&str] = &["sortie", "livraison", "publication", "release", "launch", "delivery"];
pub const LAUNCH_KEYS: &[&str] = &[
    "delivery", "lance", "lancer", "lancement", "lancons", "lancez", "sortie", "sortir", "release", "launch", "launching",
    "ship", "livraison", "livrer", "publication", "publier",
];
pub const DONE_KEYS: &[&str] = &["termine", "terminee", "termines", "terminees", "fini", "finie", "fait", "faite", "done", "finished", "complete", "completed"];
pub const DOING_KEYS: &[&str] = &["commence", "demarre", "started", "ongoing", "underway"];
pub const FR_MARKERS: &[&str] = &[
    "jours", "jour", "semaine", "semaines", "puis", "apres", "avec", "pour", "les", "des", "une", "mon", "prepare", "planifie",
    "lance", "lancement", "sortie", "seulement", "aussi", "parallele", "ensuite", "et", "le", "la", "du", "de",
];
pub const EN_MARKERS: &[&str] = &[
    "days", "day", "week", "weeks", "then", "after", "with", "for", "the", "my", "prepare", "plan", "launch", "release", "only",
    "also", "parallel", "and", "of", "a",
];
pub const ORDINALS: &[&str] = &["er", "st", "nd", "rd", "th", "eme"];
pub const PLAN_WORDS: &[&str] = &["planifie", "planning", "plan", "roadmap", "retroplanning", "gantt", "kanban", "jalons", "milestones", "etapes", "steps"];
pub const GATE_PLAN_WORDS: &[&str] = &["planifie", "planning", "plan", "roadmap", "retroplanning", "gantt", "kanban", "jalons", "milestones", "projet", "project"];
pub const TRAVEL_KEYS: &[&str] = &[
    "voyage", "vacances", "trip", "travel", "vol", "flight", "hotel", "itinerary", "itineraire", "marathon", "semi", "run", "running", "budget",
];
