import type { LogLang } from "@/logs/logSources";

export const LOG_COPY: Record<LogLang, {
  all: string; errors: string; live: (n: number) => string; read: (t: string) => string;
  err: (n: number) => string; warn: (n: number) => string; empty: string; emptyErr: string;
  locked: (s: string) => string; link: (s: string) => string; jump: (n: number) => string;
  filters: string; open: string;
}> = {
  fr: {
    all: "Tout", errors: "Erreurs",
    live: (n) => `en direct · ${n} ligne${n > 1 ? "s" : ""}`,
    read: (t) => `lu à ${t}`,
    err: (n) => `${n} erreur${n > 1 ? "s" : ""}`,
    warn: (n) => `${n} avertissement${n > 1 ? "s" : ""}`,
    empty: "Aucune ligne pour l’instant. Elles apparaîtront ici dès qu’il se passe quelque chose.",
    emptyErr: "Aucune erreur. Tout est propre.",
    locked: (s) => `${s} n’est pas relié à Forma, je ne peux pas lire ses logs.`,
    link: (s) => `Relier ${s}`,
    jump: (n) => `${n} nouvelle${n > 1 ? "s" : ""} ligne${n > 1 ? "s" : ""}`,
    filters: "Filtrer les logs",
    open: "Voir le détail",
  },
  en: {
    all: "All", errors: "Errors",
    live: (n) => `live · ${n} line${n > 1 ? "s" : ""}`,
    read: (t) => `read at ${t}`,
    err: (n) => `${n} error${n > 1 ? "s" : ""}`,
    warn: (n) => `${n} warning${n > 1 ? "s" : ""}`,
    empty: "No lines yet. They will show up here as soon as something happens.",
    emptyErr: "No errors. All clean.",
    locked: (s) => `${s} is not linked to Forma, so its logs can’t be read.`,
    link: (s) => `Link ${s}`,
    jump: (n) => `${n} new line${n > 1 ? "s" : ""}`,
    filters: "Filter logs",
    open: "Show details",
  },
};
