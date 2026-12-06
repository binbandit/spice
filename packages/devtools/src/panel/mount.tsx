// The two ways to show the panel: an overlay inside the app's own page, or a standalone page on a BroadcastChannel.
import { useEffect, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createRoot } from "react-dom/client";

import { channelName, drawerInsetProperty, productName } from "@/brand";
import type { DevtoolsChannel } from "@/channel/channel";
import { memoryChannelPair } from "@/channel/memory";
import { broadcastChannel } from "@/channel/port";
import { startCollector } from "@/collector/collector";
import type { Collector, CollectorOptions } from "@/collector/collector";
import { createPanelClient } from "@/panel/client";
import type { PanelClient } from "@/panel/client";
import { DevtoolsPanel } from "@/panel/panel";
import { panelStyles } from "@/panel/styles";
import type { PanelMessage, ProcessMessage } from "@/protocol";

export interface MountedPanel {
  readonly client: PanelClient;
  readonly unmount: () => void;
}

const styleId = "dd-panel-styles";

/**
 * `document` (the default) follows the app: `<html data-theme="light">` or `"dark"`, and the OS preference while
 * the attribute is absent or holds anything else. `system` follows the OS only; `light` and `dark` force one.
 */
export type PanelTheme = "document" | "system" | "light" | "dark";

type Scheme = "light" | "dark";

const schemeOf = (value: string | undefined): Scheme | null =>
  value === "light" || value === "dark" ? value : null;

const setScheme = (element: HTMLElement, scheme: Scheme | null) => {
  if (scheme === null) {
    delete element.dataset.theme;
  } else {
    element.dataset.theme = scheme;
  }
};

/** Themes the panel root. Following `document` needs an observer: the returned stop disconnects it. */
const applyTheme = (
  element: HTMLElement,
  theme: PanelTheme = "document"
): (() => void) | null => {
  if (theme !== "document") {
    setScheme(element, schemeOf(theme));
    return null;
  }
  const html = document.documentElement;
  const follow = () => setScheme(element, schemeOf(html.dataset.theme));
  follow();
  const observer = new MutationObserver(follow);
  observer.observe(html, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

export interface PanelMountOptions {
  /** Defaults to the `panel` end of the default BroadcastChannel. */
  readonly channel?: DevtoolsChannel<PanelMessage>;
  readonly theme?: PanelTheme;
}

const addStyles = (root: Document | ShadowRoot) => {
  if (root.querySelector(`#${styleId}`) !== null) {
    return;
  }
  const style = document.createElement("style");
  style.id = styleId;
  style.textContent = panelStyles;
  (root instanceof Document ? root.head : root).append(style);
};

/**
 * A standalone panel filling `element`, connected to an app in another same-origin tab (the app runs
 * `startCollector({ channel: broadcastChannel("process") })`).
 */
export const mountDevtoolsPanel = (
  element: HTMLElement,
  options: PanelMountOptions = {}
): MountedPanel => {
  const channel = options.channel ?? broadcastChannel("panel");
  addStyles(document);
  element.classList.add("dd-theme");
  const stopTheme = applyTheme(element, options.theme);
  const client = createPanelClient(channel);
  const root = createRoot(element);
  root.render(<DevtoolsPanel client={client} />);
  return {
    client,
    unmount: () => {
      root.unmount();
      client.close();
      stopTheme?.();
    },
  };
};

const heightKey = `${channelName}:overlay-height`;
const defaultHeight = 360;
const minHeight = 160;

const storedHeight = (): number => {
  try {
    const stored = Number(localStorage.getItem(heightKey));
    return Number.isFinite(stored) && stored >= minHeight
      ? stored
      : defaultHeight;
  } catch {
    return defaultHeight;
  }
};

const storeHeight = (height: number) => {
  try {
    localStorage.setItem(heightKey, String(Math.round(height)));
  } catch {
    // Storage is a convenience; the drawer works without it.
  }
};

const isHotkey = (event: KeyboardEvent) =>
  event.altKey && event.shiftKey && event.code === "KeyD";

const Overlay = ({
  client,
  startOpen,
}: {
  readonly client: PanelClient;
  readonly startOpen: boolean;
}) => {
  const [open, setOpen] = useState(startOpen);
  const [height, setHeight] = useState(storedHeight);
  const [resizing, setResizing] = useState(false);

  // The collector only does work while the drawer is open.
  useEffect(() => {
    client.setWatching(open);
  }, [client, open]);

  // The open drawer publishes its height on <html>, so the app can lay itself out above it instead of under it.
  useEffect(() => {
    if (!open) {
      return;
    }
    const { style } = document.documentElement;
    style.setProperty(drawerInsetProperty, `${height}px`);
    return () => {
      style.removeProperty(drawerInsetProperty);
    };
  }, [open, height]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isHotkey(event)) {
        event.preventDefault();
        setOpen((previous) => !previous);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The handle captures the pointer while dragging, so moves outside it still resize.
  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
  };
  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizing) {
      setHeight(
        Math.min(
          window.innerHeight - 48,
          Math.max(minHeight, window.innerHeight - event.clientY)
        )
      );
    }
  };
  const endResize = () => {
    setResizing(false);
    storeHeight(height);
  };

  if (!open) {
    return (
      <button
        className="dd-launcher"
        onClick={() => setOpen(true)}
        title="Open devtools (Alt+Shift+D)"
        type="button"
      >
        <span className="dd-mark" />
        {productName}
        <kbd>⌥⇧D</kbd>
      </button>
    );
  }
  return (
    <div className="dd-drawer" style={{ height }}>
      {/* A pointer-only affordance: keyboard users keep the stored height. */}
      <div
        className="dd-resize"
        data-active={resizing}
        onPointerCancel={endResize}
        onPointerDown={startResize}
        onPointerMove={resize}
        onPointerUp={endResize}
      />
      <DevtoolsPanel client={client} onClose={() => setOpen(false)} />
    </div>
  );
};

/**
 * A modal `<dialog>` makes everything outside it inert, the top layer included, so no z-index lifts the overlay
 * above one. While a modal is open the overlay's host lives in the topmost one (the last opened), and goes back to
 * `<body>` when it closes or is removed. The returned stop disconnects the observer.
 */
const followModals = (host: HTMLElement): (() => void) => {
  let modals: HTMLDialogElement[] = [];
  const place = () => {
    modals = modals.filter((dialog) => dialog.matches(":modal"));
    for (const dialog of document.querySelectorAll("dialog:modal")) {
      if (dialog instanceof HTMLDialogElement && !modals.includes(dialog)) {
        modals.push(dialog);
      }
    }
    const parent = modals.at(-1) ?? document.body;
    if (host.parentElement !== parent) {
      parent.append(host);
    }
  };
  // `open` flips on showModal and close; child changes only matter while the host may sit in a dialog that goes.
  const observer = new MutationObserver((records) => {
    if (
      modals.length > 0 ||
      !host.isConnected ||
      records.some((record) => record.type === "attributes")
    ) {
      place();
    }
  });
  observer.observe(document.body, {
    attributeFilter: ["open"],
    childList: true,
    subtree: true,
  });
  place();
  return () => observer.disconnect();
};

export interface OverlayOptions extends Omit<CollectorOptions, "channel"> {
  /** Open the drawer immediately instead of showing the launcher. */
  readonly open?: boolean;
  readonly theme?: PanelTheme;
}

export interface MountedOverlay {
  readonly collector: Collector;
  readonly unmount: () => void;
}

/**
 * The in-page overlay: a launcher pill (or Alt+Shift+D) opens a bottom drawer. Its styles live in a shadow root,
 * so they neither leak into nor inherit from the app. Mount it in development builds only.
 */
export const mountDevtoolsOverlay = (
  options: OverlayOptions = {}
): MountedOverlay => {
  const [processEnd, panelEnd] = memoryChannelPair<
    ProcessMessage,
    PanelMessage
  >();
  const collector = startCollector({ ...options, channel: processEnd });
  const client = createPanelClient(panelEnd, { watch: false });
  const host = document.createElement("div");
  host.setAttribute(`data-${channelName}`, "");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  addStyles(shadow);
  const container = document.createElement("div");
  container.className = "dd-theme";
  const stopTheme = applyTheme(container, options.theme);
  shadow.append(container);
  const stopFollowingModals = followModals(host);
  const root = createRoot(container);
  root.render(<Overlay client={client} startOpen={options.open ?? false} />);
  return {
    collector,
    unmount: () => {
      stopFollowingModals();
      root.unmount();
      client.close();
      collector.stop();
      stopTheme?.();
      host.remove();
    },
  };
};
