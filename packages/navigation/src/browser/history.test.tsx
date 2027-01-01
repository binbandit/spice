// Browser history in happy-dom: URLs follow the runtime, the browser's back drives it, links render real hrefs.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { createStore } from "@usespice/core";
import { type } from "arktype";

import { createSpiceApp } from "@/app";
import { available, unavailable } from "@/availability";
import { connectBrowserHistory } from "@/browser/history";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { locationText } from "@/links/link";
import type { Link as LinkValue } from "@/links/link";
import { useLeaveGuard } from "@/react/hooks";
import { Link } from "@/react/link";
import { Spice } from "@/react/root";
import type { TileLayout } from "@/tiles/types";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const ignore = (): undefined => undefined;

/** What opening or going back to `/chat/slow` waits for. */
let slow: Promise<undefined> | undefined;
interface Facts {
  /** The location text of a screen that is unavailable. */
  readonly blocked?: string | null;
}
const chat = defineEntrypoint<
  { readonly id: string },
  undefined,
  unknown,
  Facts
>({
  availability: ({ blocked }, link) =>
    locationText(link) === blocked ? unavailable("off") : available(),
  loader: (link) => (link.params.id === "slow" ? slow : undefined),
  params: { "~standard": type({ id: "string" })["~standard"] },
});
const note = defineEntrypoint<
  { readonly id: string },
  undefined,
  unknown,
  Facts
>({
  availability: ({ blocked }, link) =>
    locationText(link) === blocked ? unavailable("off") : available(),
  params: { "~standard": type({ id: "string" })["~standard"] },
  tileset: true,
});
const grid = defineEntrypoint<{ readonly tilesetId: string }>({
  params: { "~standard": type({ tilesetId: "string" })["~standard"] },
  tileset: "route",
});
const Guard = () => {
  useLeaveGuard({ active: true, confirm: () => false });
  return null;
};
const ChatView = ({ params }: { readonly params: { readonly id: string } }) => (
  <p>
    chat {params.id}
    {params.id === "guarded" ? <Guard /> : null}
  </p>
);

const appOf = (
  facts = createStore<Facts>({}, { name: "facts" }),
  {
    saved,
    openInHost,
  }: {
    readonly saved?: Promise<readonly TileLayout[]>;
    readonly openInHost?: (link: LinkValue) => boolean;
  } = {}
) =>
  createSpiceApp(
    [
      {
        module: { default: chat },
        path: "/features/chat/workspace/entrypoint.ts",
      },
      {
        module: () => Promise.resolve({ default: ChatView }),
        path: "/features/chat/workspace/view.tsx",
      },
      {
        module: { default: note },
        path: "/features/note/workspace/entrypoint.ts",
      },
      {
        module: () => Promise.resolve({ default: () => null }),
        path: "/features/note/workspace/view.tsx",
      },
      {
        module: { default: grid },
        path: "/features/grid/workspace/entrypoint.ts",
      },
      {
        module: () => Promise.resolve({ default: () => null }),
        path: "/features/grid/workspace/view.tsx",
      },
    ],
    {
      navigation: {
        facts,
        onEntrypointError: ignore,
        ...(openInHost && { openInHost }),
        ...(saved === undefined
          ? {}
          : { tilesets: { load: () => saved, save: ignore } }),
      },
    }
  );

const urls = {
  fromUrl: (url: string): LinkValue | null => {
    const match = /^\/(?<screen>chat|grid)\/(?<id>[\w-]+)$/u.exec(url);
    if (match?.groups?.id === undefined) {
      return null;
    }
    return match.groups.screen === "grid"
      ? grid.link({ tilesetId: match.groups.id })
      : chat.link({ id: match.groups.id });
  },
  toUrl: (link: LinkValue): string | null => {
    if (grid.is(link)) {
      return `/grid/${link.params.tilesetId}`;
    }
    return chat.is(link) ? `/chat/${link.params.id}` : null;
  },
};

// happy-dom starts at about:blank, where pushState has no origin to put a path on.
const startAt = (url: string) => {
  const happyDom: unknown = Reflect.get(window, "happyDOM");
  if (
    typeof happyDom === "object" &&
    happyDom !== null &&
    "setURL" in happyDom &&
    typeof happyDom.setURL === "function"
  ) {
    happyDom.setURL(new URL(url, "http://localhost").href);
  }
};

beforeEach(() => startAt("/"));

const disconnects: (() => void)[] = [];
const connect = (app: ReturnType<typeof appOf>) => {
  disconnects.push(connectBrowserHistory(app.runtime, urls));
};

afterEach(() => {
  for (const disconnect of disconnects.splice(0)) {
    disconnect();
  }
  slow = undefined;
});

const workspaceId = (app: ReturnType<typeof appOf>) => {
  const shown = app.runtime.store.getState().workspace;
  return chat.is(shown) ? shown.params.id : null;
};

test("connecting opens the current URL in place", async () => {
  startAt("/chat/a");
  const app = appOf();
  const before = window.history.length;
  connect(app);
  await settle();
  expect(workspaceId(app)).toBe("a");
  expect(window.location.pathname).toBe("/chat/a");
  expect(window.history.length).toBe(before);
});

test("the initial URL and Back to a pre-existing entry stay local in an embedded app", async () => {
  window.history.pushState(null, "", "/chat/previous");
  window.history.pushState(null, "", "/chat/current");
  const seen: LinkValue[] = [];
  const app = appOf(undefined, {
    openInHost: (link) => {
      seen.push(link);
      return true;
    },
  });
  connect(app);
  await settle();
  expect(workspaceId(app)).toBe("current");
  expect(window.location.pathname).toBe("/chat/current");
  window.history.back();
  await settle();
  await settle();
  expect(workspaceId(app)).toBe("previous");
  expect(window.location.pathname).toBe("/chat/previous");
  expect(seen).toEqual([]);

  const link = chat.link({ id: "current" });
  await app.runtime.actions.replace(link);
  expect(seen).toEqual([link]);
  expect(workspaceId(app)).toBe("previous");
  expect(window.location.pathname).toBe("/chat/previous");
});

test("opens push URLs, replaces rewrite the current one, and the browser's back drives the runtime", async () => {
  const app = appOf();
  connect(app);
  const start = window.history.length;
  await app.runtime.actions.open(chat.link({ id: "a" }));
  await app.runtime.actions.open(chat.link({ id: "b" }));
  expect(window.location.pathname).toBe("/chat/b");
  expect(window.history.length).toBe(start + 2);
  await app.runtime.actions.replace(chat.link({ id: "c" }));
  expect(window.location.pathname).toBe("/chat/c");
  expect(window.history.length).toBe(start + 2);
  window.history.back();
  await settle();
  await settle();
  expect(window.location.pathname).toBe("/chat/a");
  expect(workspaceId(app)).toBe("a");
});

test("Back during a pending open preserves both browser entries", async () => {
  const app = appOf();
  connect(app);
  await app.runtime.actions.open(chat.link({ id: "first" }));
  const loading = Promise.withResolvers<undefined>();
  slow = loading.promise;
  const opening = app.runtime.actions.open(chat.link({ id: "slow" }));
  window.history.back();
  await settle();
  await settle();
  loading.resolve(undefined);
  expect(await opening).toBe("dropped");
  expect(workspaceId(app)).toBeNull();
  expect(window.location.pathname).toBe("/");
  window.history.forward();
  await settle();
  await settle();
  expect(workspaceId(app)).toBe("first");
  expect(window.location.pathname).toBe("/chat/first");
});

test("a browser back to a screen that is unavailable now keeps the shown screen and its URL", async () => {
  const facts = createStore<Facts>({}, { name: "facts" });
  const app = appOf(facts);
  connect(app);
  await app.runtime.actions.open(chat.link({ id: "a" }));
  await app.runtime.actions.open(chat.link({ id: "b" }));
  facts.set({ blocked: locationText(chat.link({ id: "a" })) });
  window.history.back();
  await settle();
  await settle();
  expect(workspaceId(app)).toBe("b");
  expect(window.location.pathname).toBe("/chat/b");
});

test("a browser back to a tileset that closed keeps the shown screen and its URL", async () => {
  const facts = createStore<Facts>({}, { name: "facts" });
  const app = appOf(facts);
  connect(app);
  const { actions, store } = app.runtime;
  const tab = note.link({ id: "n" });
  await actions.open(chat.link({ id: "a" }));
  const at = grid.link({ tilesetId: "t-1" });
  actions.createTilesetAt(at, tab, { open: false });
  await actions.open(at);
  await actions.open(chat.link({ id: "b" }));
  facts.set({ blocked: locationText(tab) });
  window.history.back();
  await settle();
  await settle();
  expect(store.getState().workspace).toEqual(chat.link({ id: "b" }));
  expect(window.location.pathname).toBe("/chat/b");
});

test("the runtime's own back moves the browser with it", async () => {
  const app = appOf();
  connect(app);
  await app.runtime.actions.open(chat.link({ id: "a" }));
  await app.runtime.actions.open(chat.link({ id: "b" }));
  await app.runtime.actions.back();
  await settle();
  await settle();
  expect(workspaceId(app)).toBe("a");
  expect(window.location.pathname).toBe("/chat/a");
});

test("two quick backs of the runtime move the browser two entries", async () => {
  const app = appOf();
  connect(app);
  await app.runtime.actions.open(chat.link({ id: "a" }));
  await app.runtime.actions.open(chat.link({ id: "b" }));
  await app.runtime.actions.open(chat.link({ id: "c" }));
  await Promise.all([app.runtime.actions.back(), app.runtime.actions.back()]);
  await settle();
  await settle();
  expect(workspaceId(app)).toBe("a");
  expect(window.location.pathname).toBe("/chat/a");
});

test("a back of the runtime while the browser's back still loads moves the browser one more entry", async () => {
  const app = appOf();
  connect(app);
  await app.runtime.actions.open(chat.link({ id: "a" }));
  await app.runtime.actions.open(chat.link({ id: "slow" }));
  await app.runtime.actions.open(chat.link({ id: "c" }));
  const loading = Promise.withResolvers<undefined>();
  slow = loading.promise;
  window.history.back();
  await settle();
  // The browser is at `slow` already, so only one more entry is left to go.
  const go = spyOn(window.history, "go");
  await app.runtime.actions.back();
  await settle();
  loading.resolve(undefined);
  await settle();
  await settle();
  const moves = go.mock.calls.flat();
  go.mockRestore();
  expect(moves).toEqual([-1]);
  expect(workspaceId(app)).toBe("a");
  expect(window.location.pathname).toBe("/chat/a");
});

test("links render the URL and open through the app", async () => {
  const app = appOf();
  connect(app);
  await act(async () => {
    render(
      <Spice.Root app={app}>
        <Link to={chat.link({ id: "z" })}>go</Link>
        <Spice.Workspace />
      </Spice.Root>
    );
    await settle();
  });
  const anchor = screen.getByText("go");
  expect(anchor.getAttribute("href")).toBe("/chat/z");
  await act(async () => {
    fireEvent.click(anchor);
    await settle();
  });
  expect(window.location.pathname).toBe("/chat/z");
  expect(screen.getByText("chat z")).toBeTruthy();
});

test("a browser back that a leave guard vetoes puts the browser back where it was", async () => {
  const app = appOf();
  connect(app);
  await act(async () => {
    render(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await settle();
  });
  await act(async () => {
    await app.runtime.actions.open(chat.link({ id: "a" }));
    await app.runtime.actions.open(chat.link({ id: "guarded" }));
    await settle();
  });
  await act(async () => {
    window.history.back();
    await settle();
    await settle();
    await settle();
  });
  expect(workspaceId(app)).toBe("guarded");
  expect(window.location.pathname).toBe("/chat/guarded");
});

test("a grid URL at startup waits for a visible saved row", async () => {
  startAt("/grid/t-1");
  const facts = createStore<Facts>({}, { name: "facts" });
  const saved = Promise.withResolvers<readonly TileLayout[]>();
  const app = appOf(facts, { saved: saved.promise });
  const tab = note.link({ id: "n" });
  facts.set({ blocked: locationText(tab) });
  connect(app);
  saved.resolve([
    {
      id: "t-1",
      name: "saved",
      route: grid.link({ tilesetId: "t-1" }),
      panes: { kind: "pane", id: "p1", active: 0, tabs: [tab], window: "main" },
    },
  ]);
  await settle();
  expect(app.runtime.store.getState().workspace).toBeNull();
  expect(window.location.pathname).toBe("/");
});

test("Back visits the intermediate entry when a listener closes and opens a workspace", async () => {
  const app = appOf();
  connect(app);
  const { store, actions } = app.runtime;
  const stop = store.subscribe((event) => {
    if (event.kind === "transition") {
      stop();
      store.dispatch({ history: "push", kind: "close", surface: "workspace" });
      store.dispatch({
        history: "push",
        kind: "open",
        link: chat.link({ id: "b" }),
      });
    }
  });
  await actions.open(chat.link({ id: "a" }));
  expect(window.location.pathname).toBe("/chat/b");
  window.history.back();
  await settle();
  await settle();
  expect(window.location.pathname).toBe("/");
  expect(workspaceId(app)).toBeNull();
});
