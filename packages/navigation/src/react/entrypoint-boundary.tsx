import { useCallback, useState } from "react";
import type { ComponentType, ReactNode } from "react";

import { CatchBoundary } from "@/react/catch-boundary";
import type { ErrorViewProps } from "@/react/props";

export interface EntrypointBoundaryProps {
  /** A new key clears a caught error (the slot moved to another link). */
  readonly resetKey: unknown;
  readonly failed?: "view" | "layout";
  readonly Fallback?: ComponentType<ErrorViewProps>;
  /** Runs before a retry renders the children again (to forget failed loads). */
  readonly onRetry?: () => void;
  readonly onCaught: (error: unknown, componentStack: string | null) => void;
  readonly children?: ReactNode;
}

/**
 * The error boundary around an entrypoint's view or layout: reports what it catches and shows the fallback,
 * whose `retry` mounts the children afresh.
 */
export const EntrypointBoundary = ({
  Fallback,
  children,
  failed = "view",
  onCaught,
  onRetry,
  resetKey,
}: EntrypointBoundaryProps) => {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    onRetry?.();
    setAttempt((count) => count + 1);
  }, [onRetry]);
  return (
    <CatchBoundary
      failed={failed}
      key={attempt}
      onCaught={onCaught}
      resetKey={resetKey}
      retry={retry}
      {...(Fallback === undefined ? {} : { Fallback })}
    >
      {children}
    </CatchBoundary>
  );
};
