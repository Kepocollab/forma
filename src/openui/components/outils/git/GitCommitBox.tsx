/* G01 · GitCommitBox — Établi lecture seule : état réel du dépôt & commande git add/commit copiable. */
import { useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { fetchGitStatus } from "@/engine/gitBridgeClient";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/outils-git.css";
import { OutilFrame, anim, EASE, flip } from "../cadre";
import { CopyMorphIcon, useCopyFeedback } from "../maison/maisonCopyMorph";
import { GitErrorNotice, PresenceBlock, PresenceSlotX, rovingHostProps } from "./gitMotionParts";
import {
  buildDefaultCommitFiles, copyGitCommand, quoteGitMsg, quoteGitPath, useGitToolState, useLiveGit,
  type CommitBoxState, type CommitFileItem,
} from "./gitShared";

const MAX_ROWS = 24; /* Fenêtre compacte constante : au-delà, la liste défile (zéro variation de hauteur). */

const schema = z.object({
  repo: z.string().default("portfolio-site"),
  branch: z.string().default("etude-lumen"),
  files: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const isCommitState = (v: unknown): v is CommitBoxState =>
  Boolean(v && typeof v === "object" && typeof (v as CommitBoxState).commits === "number" && Array.isArray((v as CommitBoxState).files));

const stripGitStatusPrefix = (raw: string): string =>
  raw.trim().replace(/^(?:\?\?|[MADRCU?!]{1,2})\s+/, "");

export const GitCommitBox = defineComponent({
  name: "GitCommitBox",
  description:
    'Interactive read-only Git status bench with copyable git add/commit command preview. Pass repo, branch, optional files[], reactive $state, lang.',
  props: schema,
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawFiles = Array.isArray(props.files) ? props.files : [];
    const repo = props.repo.trim() || "portfolio-site";
    const branch = props.branch.trim() || "etude-lumen";
    const seedKey = `${repo}|${branch}|${rawFiles.join("|")}|${lang}`;

    const { live, loading, error, refresh } = useLiveGit(fetchGitStatus);
    const fallback = useCallback((): CommitBoxState => ({
      commits: 0,
      files: buildDefaultCommitFiles(rawFiles, lang),
      lastSealed: null,
    }), [seedKey, lang]);

    const [demoModel, commitDemo] = useGitToolState("git-commit", seedKey, field, readOnly, isCommitState, fallback, rawFiles.length === 0);
    const [livePick, setLivePick] = useState<Record<string, boolean>>({});
    const [openId, setOpenId] = useState<string | null>(null);
    const [msg, setMsg] = useState(fr ? "Mise à jour" : "Update");
    const rootRef = useRef<HTMLDivElement | null>(null);
    const copyFb = useCopyFeedback(1200);
    const workRoving = useRovingHighlight(".gcm-file");
    const stagedRoving = useRovingHighlight(".gcm-file");

    const activeRepo = live?.repoName || repo;
    const activeBranch = live?.branch || branch;
    const isLive = live !== null;
    const isLiveClean = Boolean(live && (live.isClean || live.files.length === 0));

    const items: readonly CommitFileItem[] = useMemo(() => {
      if (!live) {
        return demoModel.files.map((f) => {
          const clean = stripGitStatusPrefix(f.name);
          return clean === f.name ? f : { ...f, name: clean, note: f.note.replace(f.name, clean) };
        });
      }
      return live.files.slice(0, MAX_ROWS).map((f) => {
        const cleanPath = stripGitStatusPrefix(f.path);
        const zoneLabel = f.staged ? (fr ? "index (staged)" : "staged") : (fr ? "copie de travail" : "working tree");
        return {
          id: f.path, name: cleanPath, plus: f.plus, minus: f.minus,
          staged: livePick[f.path] ?? f.staged,
          note: `${f.code || "M"} · ${zoneLabel}`,
        };
      });
    }, [live, demoModel.files, livePick, fr]);

    const displayNames = useMemo(() => {
      const names = items.map((f) => f.name);
      const counts = new Map<string, number>();
      names.forEach((n) => { const b = n.split("/").pop() ?? n; counts.set(b, (counts.get(b) ?? 0) + 1); });
      return new Map(names.map((n) => {
        const parts = n.split("/"); const base = parts.pop() ?? n;
        return [n, (counts.get(base) ?? 0) > 1 && parts.length > 0 ? `${parts[parts.length - 1]}/${base}` : base] as const;
      }));
    }, [items]);

    const totalFiles = live ? live.files.length : items.length;
    const hiddenCount = Math.max(0, totalFiles - items.length);

    const getCards = useCallback(
      () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>(".gcm-file[data-flip-id]") ?? []),
      [],
    );

    const toggleSelect = (id: string, currentlySelected: boolean) => {
      if (readOnly) return;
      if (live) {
        flip(getCards, () => flushSync(() => setLivePick((prev) => ({ ...prev, [id]: !currentlySelected }))));
        return;
      }
      const next: CommitBoxState = {
        ...demoModel,
        files: demoModel.files.map((f) => (f.id === id ? { ...f, staged: !f.staged } : f)),
      };
      flip(getCards, () => flushSync(() => commitDemo(next)));
    };

    const onSignature = useCallback(() => {
      const first = rootRef.current?.querySelector<HTMLElement>(".gcm-file") ?? null;
      anim(first, [{ transform: "translateX(-8px)", opacity: 0.65 }, { transform: "none", opacity: 1 }], { duration: 280, easing: EASE.settle });
    }, []);

    const work = items.filter((f) => !f.staged);
    const staged = items.filter((f) => f.staged);
    const cleanMsg = msg.trim() || (fr ? "Mise à jour" : "Update");
    const command = staged.length > 0
      ? `git add ${staged.map((f) => quoteGitPath(stripGitStatusPrefix(f.name))).join(" ")} && git commit -m ${quoteGitMsg(cleanMsg)}`
      : "git status";

    const renderFile = (f: CommitFileItem) => {
      const isOpen = openId === f.id;
      return (
        <div key={f.id} className="gcm-file" data-flip-id={f.id} data-open={isOpen ? "true" : undefined}>
          <div className="gcm-row">
            <button type="button" className="gcm-name" title={f.name} aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : f.id)}>
              {displayNames.get(f.name) ?? f.name}
            </button>
            <span className="num text-[12px] whitespace-nowrap">
              <span className="gt-plus">+{f.plus}</span>
              {f.minus > 0 ? <> <span className="gt-minus">−{f.minus}</span></> : null}
            </span>
            <button
              type="button"
              className="gcm-move"
              aria-label={f.staged ? (fr ? "Retirer de la commande" : "Remove from command") : (fr ? "Inclure dans la commande" : "Include in command")}
              onClick={() => toggleSelect(f.id, f.staged)}
            >
              {f.staged ? "←" : "→"}
            </button>
          </div>
          <div className="gcm-drawer">
            <div>
              <p className="gcm-path">{f.name}</p>
              <p className="gcm-note">{f.note}</p>
            </div>
          </div>
        </div>
      );
    };

    return (
      <OutilFrame
        toolId="git-commit"
        title={fr ? "Boîte à Commit" : "Commit Box"}
        ink="terra"
        collapsedLabel={isLiveClean ? `${activeRepo} · ${fr ? "propre" : "clean"}` : `${activeRepo} · ${staged.length} ${fr ? "prêts" : "selected"}`}
        selectedText={command}
        onSignature={onSignature}
      >
        <div ref={rootRef} {...(bindSource ? bindSource() : {})} className="obj paper gt-card" data-testid="outil-git-commit">
          <div className="gt-top">
            <h3 className="ttl" data-ink="">{activeRepo} · {activeBranch}</h3>
            <PresenceSlotX open={!isLive}>
              <span className="gt-badge" data-role="savedCount">{fr ? "Démo" : "Demo"}</span>
            </PresenceSlotX>
          </div>

          <div>
            <PresenceBlock open={isLiveClean}>
              <div className="gcm-tray" data-sk="struct">
                <div className="gcm-empty">
                  {fr ? "Arbre propre · aucune modification" : "Clean working tree · no changes"}
                </div>
              </div>
            </PresenceBlock>
            <PresenceBlock open={!isLiveClean}>
              <div className="gcm-trays">
                <div className="gcm-tray" data-sk="struct">
                  <div className="gcm-head">
                    <span className="sec">{fr ? "Modifiés" : "Modified"}</span>
                    <span className="gt-badge num"><LiquidValue text={String(work.length + hiddenCount)} /></span>
                  </div>
                  <div className="gcm-list forma-roving-host" {...rovingHostProps(workRoving)}>
                    <RovingPill style={workRoving.pillStyle} />
                    {work.map(renderFile)}
                    <PresenceBlock open={work.length === 0} className="gcm-empty-wrap">
                      <div className="gcm-empty">{fr ? "Tout est sélectionné" : "All selected"}</div>
                    </PresenceBlock>
                    <PresenceBlock open={hiddenCount > 0}>
                      <div className="gcm-more">{fr ? `+${hiddenCount} autres…` : `+${hiddenCount} more…`}</div>
                    </PresenceBlock>
                  </div>
                </div>
                <div className="gcm-tray is-staged" data-sk="struct">
                  <div className="gcm-head">
                    <span className="sec">{fr ? "Sélection" : "Staged"}</span>
                    <span className="gt-badge is-ink num"><LiquidValue text={String(staged.length)} /></span>
                  </div>
                  <div className="gcm-list forma-roving-host" {...rovingHostProps(stagedRoving)}>
                    <RovingPill style={stagedRoving.pillStyle} />
                    {staged.map(renderFile)}
                    <PresenceBlock open={staged.length === 0} className="gcm-empty-wrap">
                      <div className="gcm-empty">{fr ? "Clique → pour inclure" : "Click → to include"}</div>
                    </PresenceBlock>
                  </div>
                </div>
              </div>
            </PresenceBlock>
          </div>

          <div>
            <div className="gcm-cmd gt-mono" title={command}>{command}</div>
            <GitErrorNotice error={error} />
          </div>

          <div className="gcm-foot" data-ink="">
            <div className="gt-line-wrap">
              <input
                type="text"
                className="gt-line-in"
                value={msg}
                disabled={isLiveClean}
                onChange={(e) => setMsg(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                placeholder={fr ? "Message du commit…" : "Commit message…"}
                aria-label={fr ? "Message du commit" : "Commit message"}
              />
            </div>
            <div className="gt-actions">
              <button type="button" className="chip" disabled={loading} aria-busy={loading} onClick={refresh}>
                {loading ? (fr ? "Actualisation…" : "Refreshing…") : (fr ? "Actualiser" : "Refresh")}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!isLiveClean && staged.length === 0}
                data-copied={copyFb.copied ? "true" : undefined}
                onClick={() => { copyGitCommand(command, fr); copyFb.triggerCopy(); }}
              >
                {isLiveClean || staged.length > 0 ? <CopyMorphIcon /> : null}
                <span>
                  {isLiveClean
                    ? (fr ? "Copier git status" : "Copy git status")
                    : staged.length > 0
                      ? <>{fr ? "Copier (" : "Copy ("}<LiquidValue text={String(staged.length)} />{")"}</>
                      : (fr ? "Choisir 1 fichier" : "Pick 1 file")}
                </span>
              </button>
            </div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
