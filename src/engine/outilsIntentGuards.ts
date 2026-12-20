/* Pure semantic disambiguation guards for offline Outil intent routing. */
import type { OutilId } from "./outilsCatalog";

const TECH_CRASH_RE =
  /\b(?:script|python|javascript|typescript|js|ts|node|react|vite|webpack|build|compil\w*|app|appli|application|serveur|server|backend|frontend|api|code|bug|crash\w*|erreur|error|exception|stack|site|page|navigateur|browser|chrome|safari|pc|mac|macbook|ordi|ordinateur|laptop|windows|linux|ios|android|tel|telephone|jeu|jeux|game|logiciel|software|programme|docker|git|ci|test|tests|bdd|database|sql|ecran|systeme|machine|tout|ca)\b/;

const EXPLICIT_BOTANICAL_RE =
  /\b(?:arros(?:age|aj|er)|plant\s+watering|water(?:ing)?\s+(?:my\s+|the\s+)?plants?|houseplants?|potted\s+plants?|indoor\s+plants?|monstera|basilic|cactus|pothos|ficus|orchidee|aloe|fougere|calathea|feuilles?\s+qui\s+tombent|terre\s+seche|plantes?\s+(?:d'interieur|vertes?|en\s+pot|du\s+salon|du\s+balcon))\b/;

const UI_MENU_RE =
  /\b(?:navigation|nav|navbar|contextuel\w*|context|dropdown|drop[- ]?down|deroulant\w*|burger|hamburger|sidebar|side[- ]?bar|lateral\w*|css|html|ui|ux|site|website|web|app|appli|header|footer|en[- ]?tete|pied\s+de\s+page|toolbar|barre\s+(?:d'outils|de\s+menu)|menu\s+bar|start\s+menu|main\s+menu|settings?\s+menu|file\s+menu|clic\s+droit|right[- ]?click|popover|popup|pop[- ]?up|modal|drawer|composant|component|react|tailwind|svelte|angular|figma|wireframe|maquette|interface|menu\s+(?:d'|des?\s+)?(?:options?|parametres?|reglages?|principal|demarrer|fichier|edition|actions?|commandes?|outils?|liens?))\b/;

const EXPLICIT_MEAL_MENU_RE =
  /\b(?:menu\s+(?:de\s+la\s+semaine|semaine|des?\s+repas|du\s+soir|du\s+midi|cuisine)|weekly\s+menu|meal\s+plan|repas|mange|diners?|dejeuners?|cuisine)\b/;

const FINANCIAL_LOAN_RE =
  /\b(?:immobiliers?|bancaires?|banques?|auto|voiture|etudiants?|students?|mortgages?|hypotheques?|prets?\s+(?:conso(?:mmation)?|personnels?|travaux|professionnels?)|ptz|simul(?:e|er|ation)|taux|taeg|interets?|mensualites?|amortissement|apport|notaire|credit|bank\s+loan|home\s+loan|car\s+loan|personal\s+loan|business\s+loan|loan\s+calculator|remboursement\s+sur\s+\d+\s+ans|sur\s+\d+\s+ans|\d+\s*k)\b/;

const NON_MORNING_ROUTINE_RE =
  /\b(?:skincare|skin\s+care|beaute|beauty|visage|maquillage|makeup|cheveux|haircare|sport|sportive|workout|fitness|muscu\w*|gym|cardio|abdos|running|ci|cd|ci\/cd|github\s+actions|pipeline|devops|script|code|cron|du\s+soir|soir|soiree|evening|night|nighttime|bedtime|coucher)\b/;

/** Rejects domain false positives (tech crashes, UI menus, bank loans, non-morning routines). */
export function isOutilMatchAllowed(id: OutilId, clean: string): boolean {
  if (id === "arrosage") {
    if (EXPLICIT_BOTANICAL_RE.test(clean)) return true;
    return !TECH_CRASH_RE.test(clean);
  }
  if (id === "menu") {
    return !(UI_MENU_RE.test(clean) && !EXPLICIT_MEAL_MENU_RE.test(clean));
  }
  if (id === "prets") return !FINANCIAL_LOAN_RE.test(clean);
  if (id === "routine") return !NON_MORNING_ROUTINE_RE.test(clean);
  return true;
}
