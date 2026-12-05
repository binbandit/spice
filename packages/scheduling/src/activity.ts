import type { Disposable } from "@/clock";

/** How present the window is: shown and focused, shown but not focused, or hidden. */
export type Activity = "focused" | "unfocused" | "hidden";

export interface ActivitySource {
  readonly read: () => Activity;
  /** Calls `listener` with each new activity. */
  readonly subscribe: (listener: (activity: Activity) => void) => Disposable;
}

const noSubscription: Disposable = Object.freeze({
  dispose: (): undefined => undefined,
});

/** The activity a policy without a source assumes: always focused. */
export const alwaysFocused: ActivitySource = Object.freeze({
  read: (): Activity => "focused",
  subscribe: () => noSubscription,
});

const readDocument = (): Activity => {
  if (document.visibilityState === "hidden") {
    return "hidden";
  }
  return document.hasFocus() ? "focused" : "unfocused";
};

/**
 * The document's activity: hidden while its visibility is hidden, otherwise focused or unfocused with the window's
 * focus. Outside a document it is always focused.
 */
export const createDocumentActivity = (): ActivitySource => {
  if (typeof document === "undefined") {
    return alwaysFocused;
  }
  return {
    read: readDocument,
    subscribe: (listener) => {
      let last = readDocument();
      const changed = () => {
        const next = readDocument();
        if (next !== last) {
          last = next;
          listener(next);
        }
      };
      document.addEventListener("visibilitychange", changed);
      globalThis.addEventListener("focus", changed);
      globalThis.addEventListener("blur", changed);
      return {
        dispose: () => {
          document.removeEventListener("visibilitychange", changed);
          globalThis.removeEventListener("focus", changed);
          globalThis.removeEventListener("blur", changed);
        },
      };
    },
  };
};
