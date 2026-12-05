import { act, render } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";

import { flushMicrotasks } from "@/support/async";

/**
 * Renders inside an awaited `act`, then lets queued microtasks (transition publishes) run before React flushes.
 * React 19 only retries a Suspense boundary that suspended inside `act` when that `act` was awaited, so every
 * initial render goes through here.
 */
export const renderInAct = (ui: ReactNode): Promise<RenderResult> =>
  act(async () => {
    const view = render(ui);
    await flushMicrotasks();
    return view;
  });

/** Runs a change inside an awaited `act` and lets microtask publishes land before React flushes. */
export const actOn = (change: () => void): Promise<void> =>
  act(async () => {
    change();
    await flushMicrotasks();
  });
