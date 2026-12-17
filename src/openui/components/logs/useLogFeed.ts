import { useCallback, useEffect, useMemo, useState } from "react";
import { useLinks } from "@/connectors/demo/links";
import {
  LOG_SOURCE_CONNECTOR, LOG_SOURCE_IDS, readLogLines, subscribeFormaRuns,
  type LogLang, type LogLine, type LogSourceId,
} from "@/logs/logSources";

const MAX_LINES = 160;
const MAX_LIVE = 40;

export interface LogFeed {
  readonly lines: readonly LogLine[];
  /** Asked-for sources that need a connector the person has not linked yet. */
  readonly locked: readonly LogSourceId[];
  readonly sources: readonly LogSourceId[];
}

/** Normalises whatever the program passed into known sources, in a stable order. */
export function cleanSources(raw: readonly string[] | undefined): LogSourceId[] {
  const asked = new Set(raw ?? []);
  const known = LOG_SOURCE_IDS.filter((id) => asked.has(id));
  return known.length ? known : [...LOG_SOURCE_IDS];
}

/** Every readable line of the asked sources, plus live Forma runs as they happen. */
export function useLogFeed(rawSources: readonly string[] | undefined, lang: LogLang): LogFeed {
  const key = cleanSources(rawSources).join(",");
  const sources = useMemo(() => key.split(",") as LogSourceId[], [key]);
  const links = useLinks();
  const readable = useCallback((id: LogSourceId) => {
    const connector = LOG_SOURCE_CONNECTOR[id];
    return connector === null || links.has(connector);
  }, [links]);
  const base = useMemo(() => readLogLines(sources, readable, lang), [sources, readable, lang]);
  const [live, setLive] = useState<readonly LogLine[]>([]);
  const wantsForma = sources.includes("forma");

  useEffect(() => {
    if (!wantsForma) return undefined;
    return subscribeFormaRuns(lang, (line) => {
      setLive((prev) => [...prev.filter((l) => l.id !== line.id), line].slice(-MAX_LIVE));
    });
  }, [wantsForma, lang]);

  const lines = useMemo(() => {
    const merged = [...base, ...live].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    return merged.slice(-MAX_LINES);
  }, [base, live]);
  const locked = useMemo(() => sources.filter((id) => !readable(id)), [sources, readable]);
  return { lines, locked, sources };
}
