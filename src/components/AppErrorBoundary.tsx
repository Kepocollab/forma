import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  readonly children: ReactNode;
  readonly lang?: "fr" | "en";
  readonly onReset?: () => void;
}
interface State {
  readonly crashed: boolean;
}

const PRELOAD_RELOAD_KEY = "trait-preload-reload";

/** Auto-recovers once per session when a stale Vite chunk fails after a fresh deploy. */
export function installChunkPreloadRecovery(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (event) => {
    try {
      if (window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) === "1") return;
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, "1");
    } catch { /* private mode */ }
    event.preventDefault();
    window.location.reload();
  });
}

/** Calm Warm Vellum error boundary so a lazy chunk or runtime error never turns TRAIT off permanently. */
export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { crashed: false };

  static getDerivedStateFromError(): State {
    return { crashed: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled visually via recovery surface below.
  }

  private readonly handleRecover = (): void => {
    this.setState({ crashed: false });
    this.props.onReset?.();
  };

  override render(): ReactNode {
    if (!this.state.crashed) return this.props.children;
    const fr = (this.props.lang ?? (typeof document !== "undefined" && document.documentElement.lang === "fr" ? "fr" : "en")) === "fr";
    return (
      <div
        role="alert"
        data-testid="app-error-boundary"
        className="flex min-h-[240px] w-full flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] p-6 text-center text-[var(--fg)]"
      >
        <p className="m-0 max-w-sm text-[14px] font-medium leading-5 text-[var(--fg)]">
          {fr ? "Une erreur passagère est survenue." : "Something interrupted this view."}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={this.handleRecover}
            className="forma-press forma-focus-glow inline-flex min-h-[36px] cursor-pointer items-center rounded-full border border-[color:var(--accent-edge)] bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)]"
          >
            {fr ? "Reprendre" : "Resume"}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="forma-press forma-focus-glow inline-flex min-h-[36px] cursor-pointer items-center rounded-full border border-[color:var(--control-edge)] bg-[var(--surface)] px-4 text-[13px] font-medium text-[var(--fg)]"
          >
            {fr ? "Recharger" : "Reload"}
          </button>
        </div>
      </div>
    );
  }
}
