import { useId, useLayoutEffect, useRef, useState } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import "@/styles/gitMenu.css";
import { GitIcon, GitHubIcon } from "./GitBrandIcons";
import { Popup } from "./Popup";

export interface GitToolsMenuProps {
  onBeforeOpen?: () => void;
}

const GIT_TOOLS = [
  { id: "github", label: "GitHub", Icon: GitHubIcon, ink: true },
  { id: "git", label: "Git", Icon: GitIcon, ink: false },
] as const;

export function GitToolsMenu({ onBeforeOpen }: GitToolsMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;

  useLayoutEffect(() => {
    if (!open) clearRoving();
  }, [open, clearRoving]);

  const toggle = () => {
    if (!open) onBeforeOpen?.();
    setOpen((prev) => !prev);
  };

  return (
    <div className="gt-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="gt-trigger forma-press forma-focus-glow"
        data-testid="git-tools-trigger"
        aria-label="Git & GitHub"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            onBeforeOpen?.();
            setOpen(true);
          }
        }}
      >
        <span className="gt-cluster" aria-hidden="true">
          <GitIcon size={19} className="gt-icon-git" />
          <GitHubIcon size={19} className="gt-icon-github" />
        </span>
      </button>

      <Popup
        open={open}
        anchor={triggerRef}
        close={() => setOpen(false)}
        align="end"
        kind="menu"
        label="Git & GitHub"
        id={menuId}
        testId="git-tools-popover"
      >
        <div
          className="fs-menu forma-roving-host gt-menu-list"
          role="menu"
          aria-label="Git & GitHub"
          ref={roving.containerRef}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} />
          <div className="fs-menu-page">
            {GIT_TOOLS.map(({ id, label, Icon, ink }) => (
              <button
                key={id}
                type="button"
                role="menuitem"
                className="fs-item gt-item forma-press text-[14px]"
                data-testid={`git-tools-${id}`}
                onClick={() => setOpen(false)}
              >
                <span className="gt-item-icon">
                  <Icon size={20} className={ink ? "gt-icon-github" : undefined} />
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </Popup>
    </div>
  );
}
