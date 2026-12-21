/**
 * Fictional read-only Monid demo surfaces shown when `/api/monid/status` reports `configured: false`.
 * Everything here is invented editorial data using reserved `example.com` and safe public search URLs.
 */
import { resolveMonidSubject } from "@/engine/monidContext";
import {
  buildMonidReviewProgram, buildMonidSignalProgram, buildMonidTrendProgram,
  extractMonidPlatform, type MonidToolId,
} from "@/engine/monidIntent";
import type { MonidLang } from "@/openui/components/outils/monid/monidShared";

const safeCell = (raw: string): string => raw.replace(/[|;~]+/g, " ").replace(/\s+/g, " ").trim();
const enc = (raw: string): string => encodeURIComponent(raw);

function demoSourceNote(lang: MonidLang): string {
  return lang === "fr"
    ? "Démo Monid (lecture seule · sans clé API)"
    : "Monid demo (read-only · no API key)";
}

function demoTrendTopics(topic: string, lang: MonidLang): readonly string[] {
  const q = enc(topic);
  if (lang === "fr") {
    return [
      `TikTok|${topic} : cas pratiques|2,4 M vues|+128 %|18,26,40,52,68,88|https://www.tiktok.com/search?q=${q}~@atelier_demo~Démonstration rapide autour de ${topic};https://www.tiktok.com/search?q=${enc(`${topic} tuto`)}~@studio_lab~Guide pas à pas en 45 s`,
      `TikTok|Prototypage direct|1,3 M vues|+74 %|14,24,33,44,58,71|https://www.tiktok.com/search?q=${enc("prototypage direct")}~@interface_note~Flux sans coupure`,
      `TikTok|Micro-outils locaux|860 k vues|+49 %|12,19,28,36,49,60|https://www.tiktok.com/search?q=${enc("micro outils locaux")}~@craft_ui~Exécution sur poste`,
      `TikTok|Animations 120 Hz|520 k vues|+31 %|10,16,22,30,41,51|https://www.tiktok.com/search?q=${enc("animations 120hz")}~@motion_fr~Courbes fluides`,
      `YouTube|Ateliers ${topic}|440 k vues|+58 %|20,25,36,48,54,74|https://www.youtube.com/results?search_query=${q}~@AtelierOpenUI~Comparatif complet en studio;https://www.youtube.com/results?search_query=${enc(`${topic} workflow`)}~@DesignCraft~Architecture pas à pas`,
      `YouTube|Tests de latence locale|280 k vues|+39 %|14,20,27,34,44,53|https://www.youtube.com/results?search_query=${enc("tests latence locale")}~@BenchStudio~Mesures 60/120 Hz`,
      `YouTube|Design system éditorial|210 k vues|+26 %|12,17,23,29,37,45|https://www.youtube.com/results?search_query=${enc("design system editorial")}~@TypoLab~Contrastes et grilles`,
      `YouTube|Coulisses fabrication|155 k vues|+21 %|10,15,21,26,33,41|https://www.youtube.com/results?search_query=${enc("coulisses studio ui")}~@NotesAtelier~Journal de conception`,
      `X|Fil ${topic}|112 k vues|+89 %|12,20,38,34,56,80|https://x.com/search?q=${q}~@atelier_ui~Fil de notes sur ${topic} : retours terrain.;https://x.com/search?q=${enc(`${topic} design`)}~@studio_notes~Démo courte sur la lisibilité.`,
      `X|Débats sobriété logicielle|68 k vues|+42 %|9,15,23,25,36,49|https://x.com/search?q=${enc("sobriete logicielle")}~@craft_notes~Moins de chrome, plus de signal.;https://x.com/search?q=${enc("interface calme")}~@claire_ux~Exemples vérifiés en atelier.`,
      `X|Standards clavier & AA|41 k vues|+27 %|8,12,19,24,31,39|https://x.com/search?q=${enc("accessibilite clavier")}~@a11y_lab~Navigation complète au clavier.;https://x.com/search?q=${enc("contraste wcag")}~@grille_dev~Repères visuels nets.`,
      `X|Benchmarks offline-first|33 k vues|+19 %|6,11,16,21,27,34|https://x.com/search?q=${enc("offline first")}~@local_dev~Données persistantes sans latence.;https://x.com/search?q=${enc("local first")}~@rust_ui~Démarrage instantané.`,
    ];
  }
  return [
    `TikTok|${topic}: studio workflows|2.4M views|+128%|18,26,40,52,68,88|https://www.tiktok.com/search?q=${q}~@studio_demo~Quick walkthrough on ${topic};https://www.tiktok.com/search?q=${enc(`${topic} tips`)}~@craft_lab~45-second setup guide`,
    `TikTok|Direct manipulation UI|1.3M views|+74%|14,24,33,44,58,71|https://www.tiktok.com/search?q=${enc("direct manipulation ui")}~@interface_note~Zero-cut flow`,
    `TikTok|Local micro-apps|860k views|+49%|12,19,28,36,49,60|https://www.tiktok.com/search?q=${enc("local micro apps")}~@craft_ui~On-device speed`,
    `TikTok|120Hz motion craft|520k views|+31%|10,16,22,30,41,51|https://www.tiktok.com/search?q=${enc("120hz motion craft")}~@motion_lab~Fluid curves`,
    `YouTube|${topic} deep dive|440k views|+58%|20,25,36,48,54,74|https://www.youtube.com/results?search_query=${q}~@AtelierOpenUI~Full studio breakdown;https://www.youtube.com/results?search_query=${enc(`${topic} workflow`)}~@DesignCraft~Step-by-step build`,
    `YouTube|Local latency tests|280k views|+39%|14,20,27,34,44,53|https://www.youtube.com/results?search_query=${enc("local latency tests")}~@BenchStudio~60/120Hz telemetry`,
    `YouTube|Editorial design systems|210k views|+26%|12,17,23,29,37,45|https://www.youtube.com/results?search_query=${enc("editorial design systems")}~@TypoLab~Grid and contrast`,
    `YouTube|Studio build diaries|155k views|+21%|10,15,21,26,33,41|https://www.youtube.com/results?search_query=${enc("studio build diaries")}~@NotesAtelier~Behind the scenes`,
    `X|${topic} thread|112k views|+89%|12,20,38,34,56,80|https://x.com/search?q=${q}~@atelier_ui~Live notes on ${topic} — practical takeaways.;https://x.com/search?q=${enc(`${topic} design`)}~@studio_notes~Short clip on calm layout.`,
    `X|Calm software debate|68k views|+42%|9,15,23,25,36,49|https://x.com/search?q=${enc("calm software")}~@craft_notes~Less chrome, clearer signal.;https://x.com/search?q=${enc("calm interface")}~@claire_ux~Tested patterns from the studio.`,
    `X|Keyboard & WCAG AA|41k views|+27%|8,12,19,24,31,39|https://x.com/search?q=${enc("keyboard accessibility")}~@a11y_lab~Full keyboard navigation.;https://x.com/search?q=${enc("wcag contrast")}~@grille_dev~Crisp visual hierarchy.`,
    `X|Offline-first benchmarks|33k views|+19%|6,11,16,21,27,34|https://x.com/search?q=${enc("offline first")}~@local_dev~Persistent local state.;https://x.com/search?q=${enc("local first")}~@rust_ui~Instant startup.`,
  ];
}

function buildReviewDemo(prompt: string, lang: MonidLang, extraContext?: string): string {
  const fr = lang === "fr";
  const resolved = safeCell(resolveMonidSubject(prompt, "monid-review", extraContext));
  const product = resolved.length >= 2 ? resolved : (fr ? "Casque Studio ANC (Démo)" : "Studio ANC Headphones (Demo)");
  const q = enc(product);
  const pros = fr
    ? [
        "Rendu sonore précis et équilibré|Revue Audio Démo|https://example.com/review-pro-1",
        "Autonomie mesurée à 32 h en continu|Banc d’essai Démo|https://example.com/review-pro-2",
        "Arceau confortable sur longues sessions|Cahier Tech Démo|https://example.com/review-pro-3",
      ]
    : [
        "Balanced, crisp studio sound profile|Audio Review Demo|https://example.com/review-pro-1",
        "Measured 32-hour continuous battery life|Lab Bench Demo|https://example.com/review-pro-2",
        "Comfortable clamp across long work sessions|Tech Notebook Demo|https://example.com/review-pro-3",
      ];
  const cons = fr
    ? [
        "Tarif élevé hors période promotionnelle|Indice Prix Démo|https://example.com/review-con-1",
        "Étui rigide un peu encombrant en sac|Test Nomad Démo|https://example.com/review-con-2",
      ]
    : [
        "Premium retail price outside seasonal deals|Price Index Demo|https://example.com/review-con-1",
        "Hard travel case takes extra bag space|Travel Test Demo|https://example.com/review-con-2",
      ];
  const offers = fr
    ? [
        `Atelier Audio|279 €|https://example.com/offer-1?q=${q}|4.8`,
        `Maison Son|289 €|https://example.com/offer-2?q=${q}|4.7`,
        `Comptoir Hi-Fi|295 €|https://example.com/offer-3?q=${q}|4.6`,
        `Galerie Studio|309 €|https://example.com/offer-4?q=${q}|4.7`,
        `Boutique Nord|319 €|https://example.com/offer-5?q=${q}|4.5`,
      ]
    : [
        `Studio Audio|$279|https://example.com/offer-1?q=${q}|4.8`,
        `Sound House|$289|https://example.com/offer-2?q=${q}|4.7`,
        `Hi-Fi Counter|$295|https://example.com/offer-3?q=${q}|4.6`,
        `Gear Gallery|$309|https://example.com/offer-4?q=${q}|4.7`,
        `North Shop|$319|https://example.com/offer-5?q=${q}|4.5`,
      ];
  return buildMonidReviewProgram(
    { product, score: 88, reviews: 1420, pros, cons, offers, sourceNote: demoSourceNote(lang) },
    lang,
  );
}

function buildSignalDemo(prompt: string, lang: MonidLang, extraContext?: string): string {
  const fr = lang === "fr";
  const resolved = safeCell(resolveMonidSubject(prompt, "monid-signal", extraContext));
  const title = resolved.length >= 2 ? resolved : (fr ? "Interfaces IA" : "AI Interfaces");
  const metrics = fr
    ? ["Signaux analysés|48,2 k", "Tendance 30 j|+26 %", "Sources suivies|14"]
    : ["Tracked signals|48.2k", "30-day trend|+26%", "Tracked sources|14"];
  const findings = fr
    ? [
        `Composants directs en atelier|Les équipes privilégient des contrôles manipulables et des flux locaux sans latence.|Atelier Lab|https://example.com/signal-1`,
        `Guidage clavier et contrastes nets|Les nouveaux gabarits unifient raccourcis, typographie tabulaire et transitions fluides.|Cahier UI|https://example.com/signal-2`,
        `Forte croissance sur le marché pro|Les budgets d’outillage progressent de 28 % avec une adoption rapide en studio.|Écho Marché|https://example.com/signal-3`,
        `Nouvelle vague d’investissement au T4|Plusieurs éditeurs européens bouclent une levée dédiée aux postes locaux.|Revue Capital|https://example.com/signal-4`,
        `Retour terrain des équipes produit|Les utilisateurs saluent la lisibilité immédiate et la prise en main directe.|Forum Produit|https://example.com/signal-5`,
        `Débat ouvert sur la sobriété des écrans|Les praticiens demandent moins de chrome décoratif et des avis sourcés.|Note Communauté|https://example.com/signal-6`,
      ]
    : [
        `Direct-manipulation building blocks|Teams prioritize tactile controls and zero-latency local state over static text walls.|Studio Lab|https://example.com/signal-1`,
        `Keyboard flow and crisp contrast|Updated templates unify shortcuts, tabular numerals, and smooth GPU motion.|UI Notebook|https://example.com/signal-2`,
        `Steady market growth across studios|Tooling budgets rose 28% with wider adoption in small product teams.|Market Dispatch|https://example.com/signal-3`,
        `Q4 funding wave for local tools|European and US seed rounds continue backing privacy-first desktop workspaces.|Capital Brief|https://example.com/signal-4`,
        `Builder feedback on progressive UI|Practitioners highlight clearer hierarchy and faster first-paint comprehension.|Product Forum|https://example.com/signal-5`,
        `Community call for calmer chrome|Designers favor concise surfaces with verifiable sources and fewer decorative badges.|Community Note|https://example.com/signal-6`,
      ];
  return buildMonidSignalProgram(
    { title, domain: "web", metrics, findings, sourceNote: demoSourceNote(lang) },
    lang,
  );
}

/** Builds a read-only fictional Monid OpenUI program when no Monid API key is active. */
export function buildMonidDemoProgram(
  toolId: MonidToolId,
  prompt: string,
  lang: MonidLang,
  extraContext?: string,
): string {
  if (toolId === "monid-trend") {
    const fr = lang === "fr";
    const resolved = safeCell(resolveMonidSubject(prompt, "monid-trend", extraContext));
    const topic = resolved.length >= 2 ? resolved : (fr ? "IA & Design" : "AI & Design");
    return buildMonidTrendProgram(
      { topic, platform: extractMonidPlatform(prompt), series: [], topics: demoTrendTopics(topic, lang), sourceNote: demoSourceNote(lang) },
      lang,
    );
  }
  if (toolId === "monid-review") return buildReviewDemo(prompt, lang, extraContext);
  return buildSignalDemo(prompt, lang, extraContext);
}
