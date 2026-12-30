// Browser history in happy-dom: URLs follow the runtime, the browser's back drives it, links render real hrefs.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { createStore } from "@usespice/core";
import { type } from "arktype";

import { createSpiceApp } from "@/app";
import { connectBrowserHistory } from "@/browser/history";
import { defineEntrypoint } from "@/entrypoints/declaration";
import type { Link as LinkValue } from "@/links/link";
import { useLeaveGuard } from "@/react/hooks";
import { Link } from "@/react/link";
import { Spice } from "@/react/root";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const ignore = (): undefined => undefined;

/** What opening or going back to `/chat/slow` waits for. */
let slow: Promise<undefined> | undefined;
const chat = defineEntrypoint<{ readonly id: string }>({
  loader: (link) => (link.params.id === "slow" ? slow : undefined),
  params: { "~standard": type({ id: "string" })["~standard"] },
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

const appOf = () =>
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
    ],
    {
      navigation: {
        facts: createStore({}, { name: "facts" }),
        onEntrypointError: ignore,
      },
    }
  );

const urls = {
  fromUrl: (url: string): LinkValue | null => {
    const match = /^\/chat\/(?<id>\w+)$/u.exec(url);
    return match?.groups?.id === undefined
      ? null
      : chat.link({ id: match.groups.id });
  },
  toUrl: (link: LinkValue): string | null =>
    chat.is(link) ? `/chat/${link.params.id}` : null,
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
