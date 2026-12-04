import { Component } from "react";
import type { ComponentType, ErrorInfo, ReactNode } from "react";

import type { ErrorViewProps } from "@/react/props";

export interface CatchBoundaryProps {
  readonly resetKey: unknown;
  readonly failed: "view" | "layout";
  readonly Fallback?: ComponentType<ErrorViewProps>;
  readonly retry: () => void;
  readonly onCaught: (error: unknown, componentStack: string | null) => void;
  readonly children?: ReactNode;
}

interface CatchState {
  readonly caught: { readonly error: unknown } | null;
  readonly resetKey: unknown;
}

/** Catches what its children throw and shows the fallback; a new `resetKey` clears it. */
export class CatchBoundary extends Component<CatchBoundaryProps, CatchState> {
  constructor(props: CatchBoundaryProps) {
    super(props);
    this.state = { caught: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: unknown): Partial<CatchState> {
    return { caught: { error } };
  }

  static getDerivedStateFromProps(
    props: CatchBoundaryProps,
    state: CatchState
  ): Partial<CatchState> | null {
    return Object.is(props.resetKey, state.resetKey)
      ? null
      : { caught: null, resetKey: props.resetKey };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onCaught(error, info.componentStack ?? null);
  }

  override render(): ReactNode {
    const { caught } = this.state;
    if (caught === null) {
      return this.props.children;
    }
    const { Fallback, failed, retry } = this.props;
    return Fallback === undefined ? null : (
      <Fallback error={caught.error} failed={failed} retry={retry} />
    );
  }
}
