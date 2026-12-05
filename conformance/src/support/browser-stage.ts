// A deterministic browser stage for policies that read animation frames and the document's visibility and focus.
// It swaps the globals in place (the happy-dom document stays) and `restore` puts them back.

type FrameCallback = (timestampMs: number) => void;

export const browserStage = () => {
  const saved = {
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  const requested = new Map<number, FrameCallback>();
  let lastHandle = 0;
  let visibility: DocumentVisibilityState = "visible";
  let focused = true;

  globalThis.requestAnimationFrame = (onFrame: FrameCallback) => {
    lastHandle += 1;
    requested.set(lastHandle, onFrame);
    return lastHandle;
  };
  globalThis.cancelAnimationFrame = (handle: number) => {
    requested.delete(handle);
  };
  // Own properties shadow happy-dom's prototype getters until `restore` deletes them.
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  Object.defineProperty(document, "hasFocus", {
    configurable: true,
    value: () => focused,
  });

  const setVisibility = (next: DocumentVisibilityState) => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const setFocus = (next: boolean) => {
    focused = next;
    self.dispatchEvent(new Event(next ? "focus" : "blur"));
  };

  return {
    /** Runs every frame callback requested so far with `timestampMs`; callbacks they request wait for the next. */
    frame: (timestampMs: number) => {
      const due = [...requested.values()];
      requested.clear();
      for (const onFrame of due) {
        onFrame(timestampMs);
      }
    },
    /** How many frame callbacks are requested and not cancelled. */
    pendingFrames: () => requested.size,
    hide: () => setVisibility("hidden"),
    show: () => setVisibility("visible"),
    blur: () => setFocus(false),
    focus: () => setFocus(true),
    /** Leaves the stage without `requestAnimationFrame`, as outside a browser. */
    removeFrames: () => {
      Reflect.set(globalThis, "requestAnimationFrame", undefined);
    },
    restore: () => {
      globalThis.requestAnimationFrame = saved.requestAnimationFrame;
      globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
      Reflect.deleteProperty(document, "visibilityState");
      Reflect.deleteProperty(document, "hasFocus");
    },
  };
};

export type BrowserStage = ReturnType<typeof browserStage>;
