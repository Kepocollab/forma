import { useCallback, useEffect, useMemo, useState, type JSX } from "react";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-monid.css";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { MonidTrendPulse } from "@/openui/components/outils/monid/MonidTrendPulse";
import { MonidReviewGauge } from "@/openui/components/outils/monid/MonidReviewGauge";
import { MonidSignalSheet } from "@/openui/components/outils/monid/MonidSignalSheet";
import { MAX_EXPANDED_OUTILS, setOutilBudgetLimit } from "@/openui/components/outils/cadre/outilBudgetStore";
import { redrawOutil } from "@/openui/components/outils/cadre/traitDrawEngine";
import { discoverMonidEndpoints, fetchMonidStatus, type MonidStatus } from "@/engine/monidClient";
import { OUTIL_SAVE_EVENT } from "@/storage/savedCreations";

const MonidSurface = defineComponent({
  name: "Surface",
  description: "Isolated Monid mockups surface.",
  props: z.object({ children: z.array(z.union([MonidTrendPulse.ref, MonidReviewGauge.ref, MonidSignalSheet.ref])) }),
  component: ({ props, renderNode }) => (
    <div data-testid="qa-monid-grid" className="flex w-full flex-wrap items-start justify-center gap-6">
      {renderNode(props.children)}
    </div>
  ),
});

const monidQaLibrary = createLibrary({
  id: "forma-monid-qa",
  root: "Surface",
  components: [MonidSurface, MonidTrendPulse, MonidReviewGauge, MonidSignalSheet],
});

const SAMPLE = {
  trends: {
    fr: [
      "TikTok|IA & design|2,4 M|+38 %|18,36,29,61,78,112|https://www.tiktok.com/search?q=IA%20design;https://www.tiktok.com/search?q=design%20generatif;https://www.tiktok.com/search?q=prototypage%20IA",
      "TikTok|Design génératif|1,8 M|+64 %|14,26,38,32,56,84|https://www.tiktok.com/search?q=design%20generatif;https://www.tiktok.com/search?q=art%20generatif;https://www.tiktok.com/search?q=IA%20visuel", "TikTok|Prototypage IA|960 k|+29 %|12,20,28,34,46,58|https://www.tiktok.com/search?q=prototypage%20IA;https://www.tiktok.com/search?q=maquette%20IA;https://www.tiktok.com/search?q=design%20no%20code",
      "YouTube|Tests de casques IA|880 k|+19 %|22,30,26,44,51,63|https://www.youtube.com/results?search_query=casque%20IA;https://www.youtube.com/results?search_query=test%20casque%20audio;https://www.youtube.com/results?search_query=reduction%20de%20bruit",
      "YouTube|Ateliers OpenUI|410 k|+52 %|16,24,36,46,52,74|https://www.youtube.com/results?search_query=OpenUI;https://www.youtube.com/results?search_query=interface%20generative;https://www.youtube.com/results?search_query=design%20interface", "YouTube|Coulisses studio|190 k|+14 %|12,16,21,27,33,39|https://www.youtube.com/results?search_query=coulisses%20studio;https://www.youtube.com/results?search_query=workflow%20designer;https://www.youtube.com/results?search_query=process%20creatif",
      "X|Agents locaux|410 k|+42 %|10,22,18,41,58,79|https://x.com/search?q=agents%20locaux~@studio_dev~Les agents locaux remplacent déjà les chats texte.;https://x.com/search?q=IA%20locale~@openui_build~Rendu temps réel en local sous 50 ms.",
      "X|Open source IA|280 k|+27 %|8,16,24,22,38,52|https://x.com/search?q=open%20source%20IA~@ui_craft~OpenUI génère de vrais composants manipulables.;https://x.com/search?q=LLM%20open%20source~@web_lab~Fini les murs de markdown dans le chat.", "X|Sorties d’outils|150 k|+18 %|6,12,18,25,32,40|https://x.com/search?q=sorties%20outils%20IA~@motion_fr~La fluidité 120 Hz change toute la perception.;https://x.com/search?q=outil%20design~@craft_ui~Chaque détail physique compte.",
    ],
    en: [
      "TikTok|Generative AI & design|2.4M|+38%|18,36,29,61,78,112|https://www.tiktok.com/search?q=generative%20AI%20design;https://www.tiktok.com/search?q=generative%20design;https://www.tiktok.com/search?q=AI%20prototyping",
      "TikTok|Generative design|1.8M|+64%|14,26,38,32,56,84|https://www.tiktok.com/search?q=generative%20design;https://www.tiktok.com/search?q=AI%20visuals;https://www.tiktok.com/search?q=generative%20art", "TikTok|AI prototyping|960k|+29%|12,20,28,34,46,58|https://www.tiktok.com/search?q=AI%20prototyping;https://www.tiktok.com/search?q=AI%20mockup;https://www.tiktok.com/search?q=no%20code%20design",
      "YouTube|AI headphone tests|880k|+19%|22,30,26,44,51,63|https://www.youtube.com/results?search_query=AI%20headphones;https://www.youtube.com/results?search_query=headphone%20review;https://www.youtube.com/results?search_query=noise%20cancelling",
      "YouTube|OpenUI workshops|410k|+52%|16,24,36,46,52,74|https://www.youtube.com/results?search_query=OpenUI;https://www.youtube.com/results?search_query=generative%20interface;https://www.youtube.com/results?search_query=interface%20design", "YouTube|Studio diaries|190k|+14%|12,16,21,27,33,39|https://www.youtube.com/results?search_query=studio%20diaries;https://www.youtube.com/results?search_query=designer%20workflow;https://www.youtube.com/results?search_query=creative%20process",
      "X|Local agents|410k|+42%|10,22,18,41,58,79|https://x.com/search?q=local%20agents;https://x.com/search?q=local%20AI;https://x.com/search?q=local%20models",
      "X|Open-source AI|280k|+27%|8,16,24,22,38,52|https://x.com/search?q=open%20source%20AI;https://x.com/search?q=open%20source%20LLM;https://x.com/search?q=open%20AI%20tools", "X|Tool launches|150k|+18%|6,12,18,25,32,40|https://x.com/search?q=AI%20tool%20launches;https://x.com/search?q=design%20tool%20launch;https://x.com/search?q=AI%20news",
    ],
  },
  review: {
    fr: {
      offers: ["Fnac|319 €|https://www.fnac.com/SearchResult/ResultList.aspx?Search=Sony+WH-1000XM5", "Amazon|329 €|https://www.amazon.fr/s?k=Sony+WH-1000XM5", "Boulanger|349 €|https://www.boulanger.com/resultats?tr=Sony+WH-1000XM5"],
      pros: ["Réduction de bruit top|Les Numériques|https://www.lesnumeriques.com/", "Autonomie 30 h réelle|01net|https://www.01net.com/", "Confort léger 250 g|Trusted Reviews|https://www.trustedreviews.com/"],
      cons: ["Prix élevé · 429 €|Frandroid|https://www.frandroid.com/", "Arceau non pliable|Les Numériques|https://www.lesnumeriques.com/", "LDAC absent sur iOS|SoundGuys|https://www.soundguys.com/"],
    },
    en: {
      offers: ["Amazon|$329|https://www.amazon.com/s?k=Sony+WH-1000XM5", "Best Buy|$349|https://www.bestbuy.com/site/searchpage.jsp?st=Sony+WH-1000XM5", "B&H|$359|https://www.bhphotovideo.com/c/search?q=Sony+WH-1000XM5"],
      pros: ["Reference noise cancelling|The Verge|https://www.theverge.com/", "Real 30 h battery|Trusted Reviews|https://www.trustedreviews.com/", "Light 250 g comfort|TechRadar|https://www.techradar.com/"],
      cons: ["Steep €429 price|Engadget|https://www.engadget.com/", "Hinges do not fold flat|The Verge|https://www.theverge.com/", "No LDAC on iOS|SoundGuys|https://www.soundguys.com/"],
    },
  },
  sheet: {
    fr: {
      metrics: ["Signaux|14", "Volume|2,4 M", "Croissance|+38 %"],
      findings: ["Cartes tactiles|Les interfaces dessinées remplacent les murs de texte.|Les Numériques|https://www.lesnumeriques.com/", "Monid s'ouvre aux agents|La découverte d'endpoint devient un réflexe.|TechCrunch|https://techcrunch.com/", "Le local devient la norme|Clés et quotas restent dans un proxy privé.|The Verge|https://www.theverge.com/"],
    },
    en: {
      metrics: ["Signals|14", "Volume|2.4M", "Growth|+38%"],
      findings: ["Tactile cards take over|Drawn interfaces replace walls of text.|The Verge|https://www.theverge.com/", "Monid opens to agents|Endpoint discovery becomes standard groundwork.|TechCrunch|https://techcrunch.com/", "Local becomes default|Keys and quotas stay inside a private proxy.|Ars Technica|https://arstechnica.com/"],
    },
  },
} as const;

const list = (items: readonly string[]): string => `[${items.map((v) => JSON.stringify(v)).join(", ")}]`;

function buildProgram(lang: "fr" | "en"): string {
  const fr = lang === "fr";
  const topic = fr ? "IA & Design" : "AI & Design";
  const subject = "Sony WH-1000XM5";
  const notes = fr ? "Aperçu local" : "Local preview";
  return [
    '$mndTrend = ""', '$mndReview = ""', '$mndSheet = ""',
    "root = Surface([",
      `  MonidTrendPulse(${JSON.stringify(topic)}, "TikTok", ${list(SAMPLE.trends[lang])}, ${JSON.stringify(notes)}, $mndTrend, ${JSON.stringify(lang)}),`,
      `  MonidReviewGauge(${JSON.stringify(subject)}, 84, 142, ${list(SAMPLE.review[lang].pros)}, ${list(SAMPLE.review[lang].cons)}, ${JSON.stringify(notes)}, $mndReview, ${JSON.stringify(lang)}, "/monid-demo-headphones.jpg", ${list(SAMPLE.review[lang].offers)}),`,
      `  MonidSignalSheet(${JSON.stringify(fr ? "Veille marché" : "Market watch")}, "web", ${list(SAMPLE.sheet[lang].metrics)}, ${list(SAMPLE.sheet[lang].findings)}, ${JSON.stringify(notes)}, $mndSheet, ${JSON.stringify(lang)})`,
    "])",
  ].join("\n");
}

function describeDiscover(raw: unknown, fr: boolean): string {
  if (typeof raw !== "object" || raw === null) return fr ? "Monid · réponse reçue" : "Monid · response received";
  const rec = raw as Record<string, unknown>;
  if (rec.ok === false) {
    const err = typeof rec.error === "string" ? rec.error : fr ? "indisponible" : "unavailable";
    return `Monid · ${err}`;
  }
  const items = Array.isArray(rec.endpoints) ? rec.endpoints : rec.results;
  const count = Array.isArray(items) ? items.length : null;
  const cache = rec.cached === true ? (fr ? " · cache" : " · cached") : "";
  return count !== null ? `Monid · ${count} endpoints${cache}` : `Monid · ${fr ? "réponse reçue" : "response received"}${cache}`;
}

export function MonidMockupsStage(): JSX.Element {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const lang: "fr" | "en" = params?.get("lang") === "en" ? "en" : "fr";
  const fr = lang === "fr";
  const [theme, setTheme] = useState<"light" | "dark">(() => (params?.get("theme") === "dark" ? "dark" : "light"));
  const [state, setState] = useState<Record<string, unknown>>({});
  const [status, setStatus] = useState<MonidStatus | "offline" | null>(null);
  const [probe, setProbe] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const code = useMemo(() => buildProgram(lang), [lang]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  useEffect(() => { setOutilBudgetLimit(Number.POSITIVE_INFINITY); return () => setOutilBudgetLimit(MAX_EXPANDED_OUTILS); }, []);
  useEffect(() => {
    let alive = true;
    fetchMonidStatus()
      .then((next) => { if (alive) setStatus(next); })
      .catch(() => { if (alive) setStatus("offline"); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const onSave = (e: Event) => {
      e.preventDefault();
      const title = (e as CustomEvent<{ title?: string }>).detail?.title?.trim() || (fr ? "Création" : "Creation");
      setSaveNote(fr ? `Enregistré dans Créations · ${title}` : `Saved to creations · ${title}`);
    };
    window.addEventListener(OUTIL_SAVE_EVENT, onSave);
    return () => window.removeEventListener(OUTIL_SAVE_EVENT, onSave);
  }, [fr]);

  const ready = status && status !== "offline" && status.configured ? status : null;
  const statusLine = status === null
    ? (fr ? "vérification…" : "checking…")
    : ready
      ? `${fr ? "Prêt" : "Ready"} · ${ready.remaining}/${ready.dailyLimit}`
      : (fr ? "Hors ligne" : "Offline");

  const replay = useCallback(() => { redrawOutil("monid-trend"); redrawOutil("monid-review"); redrawOutil("monid-signal"); }, []);
  const host = useMemo<FormaHost>(() => ({
    workspaceId: "qa-monid", lang, readOnly: false, run: null, progress: null, stop: () => undefined, regenerate: replay,
  }), [lang, replay]);
  const testDiscover = async () => {
    setProbing(true);
    setProbe(fr ? "Monid · requête en cours…" : "Monid · requesting…");
    try {
      const result = await discoverMonidEndpoints("tiktok trends");
      setProbe(describeDiscover(result, fr));
    } catch {
      setProbe(fr ? "Monid · hors ligne" : "Monid · offline");
    } finally {
      setProbing(false);
    }
  };

  const BTN = "inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 py-1 text-[12.5px] font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:shadow-[0_0_0_1.5px_var(--fg)] active:scale-[0.96] disabled:cursor-default disabled:opacity-45";

  return (
    <div data-testid="qa-monid-stage" className="min-h-dvh w-full overflow-x-clip bg-[var(--bg-canvas)] px-3 py-4 text-[var(--fg)] sm:px-6 sm:py-6">
      <div className="mx-auto flex w-full max-w-[1280px] min-w-0 flex-col gap-5">
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)] sm:p-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-[var(--font-editorial)] text-[18px] font-semibold tracking-tight text-[var(--fg)]">Forma · Monid</span>
            <span data-testid="qa-monid-status" role="status" className="truncate text-[12px] text-[var(--fg-muted)]">{statusLine}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="qa-monid-theme" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} className={BTN}>
              {theme === "dark" ? (fr ? "Clair" : "Light") : (fr ? "Sombre" : "Dark")}
            </button>
            <button type="button" data-testid="qa-monid-replay" onClick={replay} className={BTN}>
              {fr ? "Rejouer le tracé" : "Replay stroke"}
            </button>
            <button type="button" data-testid="qa-monid-probe" disabled={probing} onClick={() => void testDiscover()} className={BTN}>
              {fr ? "Tester 1 requête Monid réelle" : "Test 1 real Monid request"}
            </button>
          </div>
        </header>
        {probe ? <p data-testid="qa-monid-probe-result" role="status" className="min-w-0 break-words text-[12.5px] leading-snug text-[var(--fg-muted)]">{probe}</p> : null}
        {saveNote ? <p data-testid="qa-monid-save-note" role="status" className="min-w-0 break-words text-[12.5px] leading-snug text-[var(--fg-muted)]">{saveNote}</p> : null}
        <main className="flex min-h-[240px] min-w-0 flex-col items-center justify-start py-2">
          <FormaHostContext.Provider value={host}>
            <Renderer response={code} library={monidQaLibrary} isStreaming={false} initialState={state}
              publishObservability={false} onAction={() => undefined} onStateUpdate={setState} />
          </FormaHostContext.Provider>
        </main>
      </div>
    </div>
  );
}
