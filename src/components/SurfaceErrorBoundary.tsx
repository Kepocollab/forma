import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

export interface SurfaceErrorBoundaryProps {
  children: ReactNode;
  lang?: "en" | "fr";
  onRetry?: () => void;
  resetKey?: string | number;
}

interface SurfaceErrorBoundaryState {
  hasError: boolean;
}

export class SurfaceErrorBoundary extends Component<
  SurfaceErrorBoundaryProps,
  SurfaceErrorBoundaryState
> {
  state: SurfaceErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SurfaceErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: SurfaceErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      const fr = this.props.lang === "fr";
      return (
        <div
          role="alert"
          className="fs-recovery fs-render-error"
        >
          <h2 className="text-[15px] font-medium tracking-[-0.015em] text-[var(--fg)]">
            {fr ? "Cet outil ne peut pas s’afficher." : "This tool could not be displayed."}
          </h2>
          <p className="mt-1.5 max-w-[52ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
            {fr ? "Réessaie l’affichage ou reviens à tes espaces depuis le logo Forma."
              : "Retry the display or select the Forma logo to return to your spaces."}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="forma-press fs-inline-retry fs-accent-action"
          >
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
            {fr ? "Réessayer" : "Retry"}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
