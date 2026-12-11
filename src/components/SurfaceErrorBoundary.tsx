import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

export interface SurfaceErrorBoundaryProps {
  children: ReactNode;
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
      return (
        <div
          role="alert"
          className="mx-auto w-full max-w-[560px] rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)]"
        >
          <h2 className="text-[15px] font-medium tracking-[-0.015em] text-[var(--fg)]">
            This surface hit a snag
          </h2>
          <p className="mt-1.5 max-w-[52ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
            The last OpenUI statement could not be rendered. Your workspace is
            intact — retry to rebuild this surface from the stream.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="forma-press mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)]"
          >
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
            Retry
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
