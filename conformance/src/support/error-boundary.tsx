import { spyOn } from "bun:test";

import { Component } from "react";
import type { ReactNode } from "react";

interface BoundaryProps {
  readonly children: ReactNode;
}
interface BoundaryState {
  readonly error: Error | null;
}

/** Shows `caught: <message>` for the first error thrown below it and keeps the error for assertions. */
// oxlint-disable-next-line react/prefer-function-component -- error boundaries can only be classes
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  override render() {
    return this.state.error === null ? (
      this.props.children
    ) : (
      <p>caught: {this.state.error.message}</p>
    );
  }
}

/** Silences React's error logging for a test that throws on purpose; returns the restore function. */
export const muteConsoleError = (): (() => void) => {
  const spy = spyOn(console, "error").mockImplementation(() => {
    // expected React error report
  });
  return () => spy.mockRestore();
};
