/* OpenUI log panel: every log Forma can read, in one plain well. */
import type { JSX } from "react";
import { link } from "@/connectors/demo/links";
import { LOG_SOURCE_CONNECTOR, LOG_SOURCE_LABEL, type LogLang } from "@/logs/logSources";
import { LogPanel } from "./LogPanel";
import { LOG_COPY } from "./logStreamCopy";
import { useLogFeed } from "./useLogFeed";

export interface LogStreamProps { title: string; sources?: string[]; level?: "all" | "err"; lang?: LogLang }

export function LogStream({ title, sources, level = "all", lang = "en" }: LogStreamProps): JSX.Element {
  const t = LOG_COPY[lang];
  const feed = useLogFeed(sources, lang);
  const notice = feed.locked.map((id) => {
    const connector = LOG_SOURCE_CONNECTOR[id];
    return (
      <div className="fl-lock" key={id}>
        <span>{t.locked(LOG_SOURCE_LABEL[id])}</span>
        {connector ? <button type="button" className="fl-btn" onClick={() => link(connector)}>{t.link(LOG_SOURCE_LABEL[id])}</button> : null}
      </div>
    );
  });
  const liveLabel = lang === "en"
    ? `live · ${feed.lines.length} ${feed.lines.length === 1 ? "line" : "lines"}`
    : t.live(feed.lines.length);
  return (
    <LogPanel title={title} sub={liveLabel} lines={feed.lines}
      lang={lang} startOnErrors={level === "err"} notice={notice.length ? notice : undefined} />
  );
}
