/* G09 · GitHubCiBench — Banc d'essai CI réel (GitHub Actions lecture seule + liens Logs ↗). */
import { useCallback, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import "@/styles/outils-github.css";
import { OutilFrame, SmoothHeight, anim, clamp, EASE } from "../cadre";
import { LiquidTime } from "../temps/LiquidTime";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "../git/gitMotionParts";
import { useGitToolState } from "../git/gitShared";
import {
  extractOwnerRepoHint,
  fmtGhDate,
  safeGhUrl,
  useLiveGitHubOverview,
} from "./githubShared";

const schema = z.object({
  repo: z.string().default("budget-cli"),
  failingStep: z.string().default("csv::parses_french_amounts"),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

type StationStatus = "ok" | "err" | "run" | "wait";
interface CiState { readonly selectedIdx: number; }
interface CheckItem {
  readonly name: string;
  readonly short: string;
  readonly st: StationStatus;
  readonly statusLabel: string;
  readonly detail: string;
  readonly url: string | null;
}

const isCiState = (v: unknown): v is CiState =>
  Boolean(v && typeof v === "object" && typeof (v as CiState).selectedIdx === "number");

const icoFor = (s: StationStatus) => (s === "ok" ? "✓" : s === "err" ? "×" : s === "run" ? "…" : "○");
const colFor = (s: StationStatus) => (s === "ok" ? "var(--forest)" : s === "err" ? "var(--verm)" : s === "run" ? "var(--amber)" : "var(--fg-muted)");
const X_POS = [48, 158, 268, 378] as const;

function mapCheckStatus(status: string, conclusion: string | null): StationStatus {
  if (status === "in_progress" || status === "queued" || status === "pending") return "run";
  if (conclusion === "success" || conclusion === "neutral" || conclusion === "skipped") return "ok";
  if (conclusion === "failure" || conclusion === "timed_out" || conclusion === "cancelled" || conclusion === "action_required") return "err";
  return status === "completed" ? "ok" : "wait";
}

export const GitHubCiBench = defineComponent({
  name: "GitHubCiBench",
  description:
    'Read-only GitHub Actions CI checks bench (live check runs, status/conclusion, timestamps, direct Logs link, and Refresh). Pass repo, failingStep, reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const repoProp = props.repo.trim() || "budget-cli";
    const failingStep = props.failingStep.trim() || "csv::parses_french_amounts";
    const seedKey = `${repoProp}|${failingStep}|${lang}`;

    const repoHint = extractOwnerRepoHint(props.repo) ?? props.repo.trim();
    const { data, repo, loading, error, refresh } = useLiveGitHubOverview(repoHint);

    const fallback = useCallback((): CiState => ({ selectedIdx: 2 }), []);
    const [model, commit] = useGitToolState("gh-ci", seedKey, field, readOnly, isCiState, fallback, true);
    const lastDemoRef = useRef("");
    const lastSelUrlRef = useRef<string | null>(null);
    const lastActionsUrlRef = useRef<string | null>(null);
    const lastSelectedRef = useRef<CheckItem | null>(null);
    const diagRef = useRef<HTMLDivElement | null>(null);
    const rowsRoving = useRovingHighlight(".gis-row");

    const isLive = Boolean(data);
    const displayRepo = isLive ? (repo || repoProp) : repoProp;

    const demoChecks: readonly CheckItem[] = [
      { name: "Code", short: "Code", st: "ok", statusLabel: "success", detail: fr ? `Dépôt ${repoProp} vérifié.` : `Repo ${repoProp} checked out.`, url: null },
      { name: "Build", short: "Build", st: "ok", statusLabel: "success", detail: fr ? "Compilation terminée sans avertissement." : "Compiled cleanly with zero warnings.", url: null },
      { name: failingStep, short: "Tests", st: "err", statusLabel: "failure", detail: fr ? "Assertion en échec lors de l’exécution." : "Assertion failed during test run.", url: null },
      { name: fr ? "Prêt" : "Ready", short: fr ? "Prêt" : "Ready", st: "wait", statusLabel: "waiting", detail: fr ? "En attente de la validation des tests." : "Waiting for test checks.", url: null },
    ];

    const liveChecks: readonly CheckItem[] = (data?.checks ?? []).map((c) => {
      const st = mapCheckStatus(c.status, c.conclusion);
      const statusLabel = c.conclusion || c.status || "unknown";
      const when = fmtGhDate(c.updatedAt, lang);
      return {
        name: c.name,
        short: c.name.length > 9 ? `${c.name.slice(0, 8)}…` : c.name,
        st,
        statusLabel,
        detail: `${statusLabel}${when ? ` · ${when}` : ""}`,
        url: safeGhUrl(c.url),
      };
    });

    const items = isLive ? liveChecks : demoChecks;
    const svgItems = items.slice(0, 4);
    const selIdx = items.length > 0 ? clamp(model.selectedIdx, 0, items.length - 1) : 0;
    const selected = items[selIdx] ?? null;

    const failN = items.filter((i) => i.st === "err").length;
    const runN = items.filter((i) => i.st === "run").length;
    const okN = items.filter((i) => i.st === "ok").length;
    const allOk = items.length > 0 && failN === 0 && runN === 0 && okN === items.length;

    const badgeTxt = isLive && items.length === 0
      ? (fr ? "Aucun run" : "No runs")
      : runN > 0
        ? (fr ? `${runN} en cours` : `${runN} running`)
        : failN > 0
          ? (fr ? `${failN} échec${failN > 1 ? "s" : ""}` : `${failN} failing`)
          : `${okN}/${items.length} OK`;

    const onSignature = useCallback(() => {
      anim(diagRef.current, [{ transform: "translateY(4px)", opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 260, easing: EASE.settle });
    }, []);

    const actionsUrl = safeGhUrl(data?.htmlUrl ? `${data.htmlUrl}/actions` : undefined);
    const demoLabel = loading ? (fr ? "Chargement GitHub…" : "Loading GitHub…") : (fr ? "Démo" : "Demo");
    if (!isLive) lastDemoRef.current = demoLabel;
    if (selected) lastSelectedRef.current = selected;
    if (selected?.url) lastSelUrlRef.current = selected.url;
    if (actionsUrl) lastActionsUrlRef.current = actionsUrl;
    const shownSel = selected ?? lastSelectedRef.current;
    const isEmptyLive = isLive && items.length === 0;

    return (
      <OutilFrame
        toolId="gh-ci"
        title={fr ? "Banc d’Essai CI" : "CI Check Bench"}
        ink={allOk ? "forest" : failN > 0 ? "verm" : "amber"}
        collapsedLabel={`${displayRepo} · ${badgeTxt}`}
        selectedText={`CI ${displayRepo} : ${badgeTxt}`}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-gh-ci">
          <div className="gt-top">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <h3 className="ttl truncate" data-ink="">{fr ? "Checks CI" : "CI Checks"} · {displayRepo}</h3>
              <PresenceBlock open={!isLive} innerClassName="pt-0.5">
                <span className="gtm-sub">{!isLive ? demoLabel : lastDemoRef.current}</span>
              </PresenceBlock>
            </div>
            <span className={`gt-badge num ${runN > 0 ? "is-warn" : allOk ? "is-ok" : failN > 0 ? "is-err" : ""}`} data-role="ciBadge">
              <LiquidTime text={badgeTxt} running={runN > 0} done={false} />
            </span>
          </div>

          <div className="flex flex-col">
            <PresenceBlock open={isEmptyLive}>
              <div className="gcm-empty" data-sk="struct">
                {fr ? "Aucun run GitHub Actions récent" : "No recent GitHub Actions runs"}
              </div>
            </PresenceBlock>
            <PresenceBlock open={!isEmptyLive}>
              <div className="flex flex-col">
                <div className="gci-box">
                  <svg className="gci-svg" viewBox="0 0 426 82" aria-label={fr ? "Étapes CI GitHub Actions" : "GitHub Actions CI stages"}>
                    {svgItems.slice(0, -1).map((_, i) => {
                      const x1 = (X_POS[i] ?? 48) + 20;
                      const x2 = (X_POS[i + 1] ?? 158) - 20;
                      const cur = svgItems[i]?.st ?? "wait";
                      const nxt = svgItems[i + 1]?.st ?? "wait";
                      const wireCls = nxt === "err" ? " is-err" : cur === "run" || nxt === "run" ? " is-run" : cur === "ok" && nxt !== "wait" ? " is-ok" : "";
                      return <line key={i} className={`gci-wire${wireCls}`} x1={x1} y1="34" x2={x2} y2="34" data-sk="struct" />;
                    })}
                    {svgItems.map((s, i) => {
                      const cx = X_POS[i] ?? 48;
                      return (
                        <g key={`${s.name}-${i}`} className="gci-st" data-no-drag="" tabIndex={0} role="button" aria-label={s.name} aria-pressed={selIdx === i}
                          onClick={() => commit({ selectedIdx: i })}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); commit({ selectedIdx: i }); } }}>
                          <circle cx={cx} cy="34" r="24" fill="transparent" />
                          <circle className={`gci-halo is-${s.st}${selIdx === i ? " is-sel" : ""}`} cx={cx} cy="34" r="18" aria-hidden="true" />
                          <circle className={`gci-ring is-${s.st}${selIdx === i ? " is-sel" : ""}`} cx={cx} cy="34" r="18" data-sk="struct" />
                          {s.st === "wait"
                            ? <circle cx={cx} cy="34" r="5" fill="none" stroke={colFor(s.st)} strokeWidth="2" pointerEvents="none" />
                            : <text className="gci-ico" x={cx} y="34" fill={colFor(s.st)}>{icoFor(s.st)}</text>}
                          <text className="gci-lbl" x={cx} y="69">{s.short}</text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <PresenceBlock open={Boolean(selected)} innerClassName="pt-3">
                  {shownSel ? (
                    <SmoothHeight swapKey={`${selIdx}-${shownSel.st}`}>
                      <div ref={diagRef} className={`gci-diag${shownSel.st === "ok" ? " is-ok" : shownSel.st === "err" ? "" : " is-wait"}`} data-ink="">
                        <div className="flex items-center justify-between gap-2">
                          <span className="gci-dhead truncate">{shownSel.name}</span>
                          <PresenceSlotX open={Boolean(shownSel.url)}>
                            <a href={shownSel.url ?? lastSelUrlRef.current ?? "#"} target="_blank" rel="noopener noreferrer" className="chip no-underline">Logs ↗</a>
                          </PresenceSlotX>
                        </div>
                        <span className="gci-dbody">{shownSel.detail}</span>
                      </div>
                    </SmoothHeight>
                  ) : null}
                </PresenceBlock>

                <PresenceBlock open={isLive && items.length > 0} innerClassName="pt-3">
                  <div className="gis-list forma-roving-host max-h-[140px] overflow-y-auto" data-ink="" {...rovingHostProps(rowsRoving)}>
                    <RovingPill style={rowsRoving.pillStyle} />
                    {items.slice(0, 8).map((c, i) => (
                      <div key={`${c.name}-${i}`} className="gis-row" data-active={selIdx === i ? "true" : undefined}>
                        <div className="gis-main">
                          <button type="button" className="gis-btn truncate" aria-pressed={selIdx === i} onClick={() => commit({ selectedIdx: i })}>
                            <span className="mr-1.5 font-bold" style={{ color: colFor(c.st) }}>{icoFor(c.st)}</span>
                            <span className="truncate">{c.name}</span>
                          </button>
                          <div className="flex items-center gap-1.5">
                            <span className={`gt-badge${c.st === "ok" ? " is-ok" : c.st === "err" ? " is-err" : c.st === "run" ? " is-warn" : ""}`}>{c.statusLabel}</span>
                            {c.url ? (
                              <a href={c.url} target="_blank" rel="noopener noreferrer" className="chip no-underline" aria-label={`Logs ${c.name}`}>Logs ↗</a>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </PresenceBlock>
              </div>
            </PresenceBlock>
            <GitErrorNotice error={error} />
          </div>

          <div className="gci-foot">
            <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
              {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
            </button>
            <PresenceSlotX open={Boolean(actionsUrl)}>
              <a href={actionsUrl ?? lastActionsUrlRef.current ?? "#"} target="_blank" rel="noopener noreferrer" className="btn-primary no-underline">
                {fr ? "Voir sur GitHub ↗" : "View on GitHub ↗"}
              </a>
            </PresenceSlotX>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
