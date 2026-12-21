import { ArrowLeft, Check, ChevronRight } from "lucide-react";
import { useLayoutEffect, type ReactNode } from "react";
import type { TopBarProps } from "../TopBar";
import { ModelBrandIcon } from "./AiBrandIcons";
import { formatModelName, modelFamilyKey } from "./FormaModelPicker";
import { KbdHint } from "./KbdHint";
import { OpenUiMark } from "./OpenUiMark";
import { OpenUiProofPanel } from "./OpenUiProofPanel";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { DEFAULT_GATEWAY_MODELS, MAX_PROVIDER_FLASH_MODELS } from "@/engine/providerCatalog";
import { dispatchOpenUiCode } from "@/openui/openUiProofData";

export type MenuPage = "main" | "models" | "openui";
type Props = {
  header: TopBarProps;
  page: MenuPage;
  go: (next: MenuPage) => void;
  close: () => void;
};

function Item({ children, onClick, arrow, test, label, live, hint, keys }: {
  children: ReactNode;
  onClick: () => void;
  arrow?: boolean;
  test?: string;
  label?: string;
  live?: "live" | "offline";
  hint?: ReactNode;
  keys?: string;
}) {
  return (
    <button
      type="button"
      className="fs-item forma-press text-[14px]"
      onClick={onClick}
      data-testid={test}
      role="menuitem"
      aria-label={label}
      aria-keyshortcuts={keys}
      data-live-status={live}
    >
      <span>{children}</span>
      {hint ? <span className="ms-auto inline-flex">{hint}</span> : null}
      {arrow && <ChevronRight className="fs-next" size={14} aria-hidden="true" />}
    </button>
  );
}

export function WorkspaceMenu({ header: h, page, go, close }: Props) {
  const { lang = "en", liveStatus, onSelectModel } = h;
  const fr = lang === "fr";
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;
  // A page swap replaces every option: drop the stale pill before Popup refocuses.
  useLayoutEffect(() => { clearRoving(); }, [page, clearRoving]);
  const act = (fn?: () => void) => () => { close(); fn?.(); };
  const names: Record<MenuPage, string> = {
    main: fr ? "Réglages" : "Settings",
    models: fr ? "Modèle" : "Model",
    openui: fr ? "Preuve OpenUI" : "OpenUI code",
  };
  const connectionLabel = fr ? "Réglages de connexion IA" : "AI connection settings";
  const rawModels = liveStatus?.models.length ? liveStatus.models : DEFAULT_GATEWAY_MODELS;
  const isGateway = !liveStatus?.provider || liveStatus.provider === "openui-gateway" || liveStatus.provider === "none";
  const gatewayFree = isGateway ? rawModels.filter((id) => /(?:-free|:free)$/i.test(id)) : rawModels;
  const baseModels = (gatewayFree.length > 0 ? gatewayFree : DEFAULT_GATEWAY_MODELS).slice(0, MAX_PROVIDER_FLASH_MODELS);
  const rawCurrent = liveStatus?.model || "";
  const currentModel = (isGateway && !/(?:-free|:free)$/i.test(rawCurrent)) ? (baseModels[0] ?? "") : (rawCurrent || baseModels[0] || "");
  const modelOptions = (currentModel && !baseModels.includes(currentModel) ? [currentModel, ...baseModels] : baseModels).slice(0, MAX_PROVIDER_FLASH_MODELS);
  const groupedModels = (() => {
    const map = new Map<string, string[]>();
    const seenIds = new Set<string>();
    const seenLabels = new Set<string>();
    for (const id of modelOptions) {
      if (seenIds.has(id)) continue;
      const label = formatModelName(id).toLowerCase();
      if (seenLabels.has(label)) continue;
      seenIds.add(id);
      seenLabels.add(label);
      const fam = modelFamilyKey(id);
      const list = map.get(fam) ?? [];
      list.push(id);
      map.set(fam, list);
    }
    return [...map.values()];
  })();

  return (
    <div
      data-testid="space-menu"
      className="fs-menu forma-roving-host"
      role={page === "openui" ? "region" : "menu"}
      aria-label={names[page]}
      data-page={page}
      ref={roving.containerRef}
      onPointerMove={roving.onPointerMove}
      onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture}
      onBlurCapture={roving.onBlurCapture}
    >
      <RovingPill style={roving.pillStyle} />
      <div key={page} className="fs-menu-page">
        {(page === "models" || page === "openui") && (
          <button
            type="button"
            className="fs-item fs-back forma-press text-[14px]"
            role={page === "openui" ? undefined : "menuitem"}
            aria-label={(fr ? "Retour : " : "Back to ") + names.main}
            onClick={() => go("main")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{names[page]}</span>
          </button>
        )}
        {page === "main" && (
          <>
            {onSelectModel && (
              <Item test="space-model-select" label={names.models} arrow onClick={() => go("models")}>
                <span className="inline-flex min-w-0 items-center gap-2">
                  <ModelBrandIcon modelId={currentModel} size={15} />
                  <span className="truncate">{formatModelName(currentModel)}</span>
                </span>
              </Item>
            )}
            <Item test="toggle-theme" keys="Alt+T" hint={<KbdHint shortcut={{ alt: true, key: "T" }} />} onClick={act(h.onToggleTheme)}>
              {h.theme === "dark" ? (fr ? "Passer en mode clair" : "Switch to light theme") : (fr ? "Passer en mode sombre" : "Switch to dark theme")}
            </Item>
            {h.onLanguage && (
              <Item onClick={act(h.onLanguage)} test="toggle-language">{fr ? "English" : "Français"}</Item>
            )}
            <Item
              test="forma-connection-settings"
              label={connectionLabel}
              live={h.mode === "live" && h.liveAvailable ? "live" : "offline"}
              onClick={act(h.onOpenConnectLive)}
            >
              {fr ? "Fournisseur IA" : "AI provider"}
            </Item>
            <Item
              test="forma-openui-proof"
              label={names.openui}
              arrow
              onClick={() => go("openui")}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <OpenUiMark size={15} />
                <span className="truncate">{names.openui}</span>
              </span>
            </Item>
          </>
        )}
        {page === "openui" && (
          <OpenUiProofPanel
            lang={lang}
            compact
            onInspect={() => { close(); dispatchOpenUiCode(true); }}
          />
        )}
        {page === "models" && onSelectModel && (
          <>
            {groupedModels.map((group, gi) => (
              <div key={group[0] ?? gi}>
                {gi > 0 ? <hr /> : null}
                {group.map((id) => (
                  <Item
                    key={id}
                    test={`model-opt-${id}`}
                    onClick={() => { onSelectModel(id); go("main"); }}
                    hint={<Check size={14} strokeWidth={2.2} data-selected={id === currentModel ? "true" : "false"} className="forma-opt-check text-[var(--fg)]" aria-hidden="true" />}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2.5">
                      <ModelBrandIcon modelId={id} size={15} />
                      <span className="truncate">{formatModelName(id)}</span>
                    </span>
                  </Item>
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
