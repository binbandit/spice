import { createContext, useContext } from "react";
import type { ComponentType } from "react";

import type { SpiceApp } from "@/app";
import { RootMissingError } from "@/react/root-missing-error";
import type { GuardScope } from "@/runtime/guards";
import type { RuntimeInternals } from "@/runtime/internals";
import type { PresentedState } from "@/state/presented";
import type { CanonicalState } from "@/state/types";

/** One committed navigation state as React shows it: the presented projection and the canonical state behind it. */
export interface Frame {
  readonly presented: PresentedState;
  readonly canonical: CanonicalState;
}

export interface RootValue {
  readonly app: SpiceApp;
  readonly internals: RuntimeInternals;
  readonly home: ComponentType | null;
}

export const RootContext = createContext<RootValue | null>(null);
export const FrameContext = createContext<Frame | null>(null);
/** The view (or tile) the components below belong to: what a leave guard protects. */
export const ScopeContext = createContext<GuardScope | null>(null);
/** The slot the components below render in: tiles keep alive per slot. */
export const SlotContext = createContext<string | null>(null);

export const useRoot = (hook: string): RootValue => {
  const root = useContext(RootContext);
  if (root === null) {
    throw new RootMissingError(hook);
  }
  return root;
};

export const useFrame = (hook: string): Frame => {
  const frame = useContext(FrameContext);
  if (frame === null) {
    throw new RootMissingError(hook);
  }
  return frame;
};
