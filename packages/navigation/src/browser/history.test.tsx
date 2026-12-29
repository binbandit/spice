// Browser history in happy-dom: URLs follow the runtime, the browser's back drives it, links render real hrefs.
import { afterEach, beforeEach, expect, test } from "bun:test";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { createStore } from "@usespice/core";
import type { Store } from "@usespice/core";
import { type } from "arktype";

import { createSpiceApp } from "@/app";
import { available, unavailable } from "@/availability";
import { connectBrowserHistory } from "@/browser/history";
import type { BrowserWindow } from "@/browser/history";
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

/** Chats whose next load waits; each settles its own gate (or its signal does). */
const slow = new Map<
  string,
  ReturnType<typeof Promise.withResolvers<undefined>>
>();

/** The chats that cannot open now; `sheet` stands for the overlay. */
interface Facts {
  readonly blocked: readonly string[];
}
const openUnlessBlocked = (facts: Facts, id: string) =>
  facts.blocked.includes(id) ? unavailable("blocked") : available();

const chat = defineEntrypoint<
  { readonly id: string },
  undefined,
  unknown,
  Facts
>({
  availability: (facts, link) =>
    openUnlessBlocked(facts, (link.params as { readonly id: string }).id),
  loader: (link, { signal }) => {
    const gate = slow.get(link.params.id);
    signal.addEventListener("abort", () => gate?.reject(signal.reason));
    return gate?.promise;
  },
  params: { "~standard": type({ id: "string" })["~standard"] },
});
const sheet = defineEntrypoint<undefined, undefined, unknown, Facts>({
  availability: (facts) => openUnlessBlocked(facts, "sheet"),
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

const SheetView = () => <p>sheet</p>;

const appOf = ({
  facts = createStore<Facts>({ blocked: [] }, { name: "facts" }),
  saved = [],
}: {
  readonly facts?: Store<Facts>;
  readonly saved?: readonly string[];
} = {}) =>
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
        module: { default: sheet },
        path: "/features/sheet/overlay/entrypoint.ts",
      },
      {
        module: () => Promise.resolve({ default: SheetView }),
        path: "/features/sheet/overlay/view.tsx",
      },
    ],
    {
      navigation: {
        facts,
        onEntrypointError: ignore,
        ...(saved.length === 0
          ? {}
          : {
              history: {
                load: () =>
                  Promise.resolve({
                    entries: saved.map((id) => ({
                      key: `saved-${id}`,
                      workspace: chat.link({ id }),
                    })),
                    index: saved.length - 1,
                  }),
                save: ignore,
              },
            }),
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
const connect = (app: ReturnType<typeof appOf>, host?: BrowserWindow) => {
  const disconnect = connectBrowserHistory(app.runtime, {
    ...urls,
    ...(host === undefined ? {} : { window: host }),
  });
  disconnects.push(disconnect);
  return disconnect;
};

/**
 * A window whose traversals land in a later task, one after another, and keep the forward entries, as in a real
 * browser (happy-dom's land inside `go`, and its `replaceState` drops what is ahead).
 */
const tab = () => {
  const entries: { state: unknown; url: string }[] = [
    { state: null, url: "/" },
  ];
  let at = 0;
  let reloads = 0;
  let strays = 0;
  const listeners = new Set<(event: { readonly state: unknown }) => void>();
  const url = () => entries[at]?.url ?? "";
  const go = (delta: number) => {
    if (delta === 0) {
      reloads += 1;
      return;
    }
    setTimeout(() => {
      const target = entries[at + delta];
      if (target === undefined) {
        strays += 1;
        return;
      }
      at += delta;
      for (const listener of listeners) {
        listener({ state: target.state });
      }
    }, 0);
  };
  const host: BrowserWindow = {
    addEventListener: (_type, listener) => listeners.add(listener),
    history: {
      go,
      pushState: (state, _unused, next) => {
        entries.splice(at + 1, entries.length, { state, url: next });
        at += 1;
      },
      replaceState: (state, _unused, next) => {
        entries[at] = { state, url: next };
      },
      get state() {
        return entries[at]?.state;
      },
    },
    location: {
      hash: "",
      get pathname() {
        return url();
      },
      search: "",
    },
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  return {
    go,
    host,
    position: () => at,
    reloads: () => reloads,
    /** Traversals past either end: a real browser ignores them, or leaves the app. */
    strays: () => strays,
    url,
    urls: () => entries.map((entry) => entry.url),
  };
};

/** Chats `a`, `b` and `c` opened in a connected tab. */
const threeChats = async () => {
  const app = appOf();
  const browser = tab();
  const disconnect = connect(app, browser.host);
  const { actions } = app.runtime;
  await actions.open(chat.link({ id: "a" }));
  await actions.open(chat.link({ id: "b" }));
  await actions.open(chat.link({ id: "c" }));
  /** The browser holds exactly the runtime's entries and stands on the same one. */
  const expectInStep = () => {
    const { entries, index } = app.runtime.store.getState().history;
    expect(browser.urls()).toEqual(
      entries.map(({ workspace }) => urls.toUrl(workspace as LinkValue) ?? "/")
    );
    expect(browser.position()).toBe(index);
    expect(browser.strays()).toBe(0);
  };
  /** Backs to the first entry and an open from there, in step all the way. */
  const expectInStepToTheFirstEntryAndOn = async () => {
    for (;;) {
      expectInStep();
      // oxlint-disable-next-line eslint/no-await-in-loop -- one back after another
      if ((await actions.back()) === "dropped") {
        break;
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- the browser arrives before the next one
      await settleAll();
    }
    expect(browser.position()).toBe(0);
    await actions.open(chat.link({ id: "z" }));
    await settleAll();
    expectInStep();
    expect(browser.urls()).toEqual(["/", "/chat/z"]);
  };
  return {
    ...browser,
    actions,
    app,
    disconnect,
    expectInStep,
    expectInStepToTheFirstEntryAndOn,
  };
};

/** Long enough for a traversal, the restore it asks for and the traversal that answers it. */
const settleAll = async () => {
  await settle();
  await settle();
  await settle();
  await settle();
};

afterEach(() => {
  for (const disconnect of disconnects.splice(0)) {
    disconnect();
  }
  slow.clear();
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

const ALL = ["/", "/chat/a", "/chat/b", "/chat/c"];

test("two quick browser backs go back two entries, whichever chat is still loading", async () => {
  const { app, go, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  slow.set("a", Promise.withResolvers());
  go(-1);
  go(-1);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  slow.get("a")?.resolve(undefined);
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(url()).toBe("/chat/a");
  expect(held()).toEqual(ALL);
});

test("quick browser backs whose last chat fails to load return the browser to the chat on screen", async () => {
  const { app, go, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  slow.set("a", Promise.withResolvers());
  go(-1);
  go(-1);
  await settleAll();
  slow.get("a")?.reject(new Error("offline"));
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  expect(url()).toBe("/chat/c");
  expect(held()).toEqual(ALL);
});

test("a browser back undone by a browser forward stays on the chat without a reload", async () => {
  const { actions, app, go, reloads, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  go(-1);
  await settle();
  expect(url()).toBe("/chat/b");
  go(1);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  expect(url()).toBe("/chat/c");
  expect(reloads()).toBe(0);
  await actions.open(chat.link({ id: "d" }));
  await actions.back();
  await settleAll();
  expect(url()).toBe("/chat/c");
  expect(held()).toEqual([...ALL, "/chat/d"]);
});

test("the app's back during a loading browser back goes one entry further, and so does the URL", async () => {
  const { actions, app, go, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  go(-1);
  await settle();
  await actions.back();
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(url()).toBe("/chat/a");
  expect(held()).toEqual(ALL);
  go(2);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  expect(url()).toBe("/chat/c");
});

test("two quick backs of the app move the browser two entries", async () => {
  const { actions, app, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  const backs = [actions.back(), actions.back()];
  await expect(Promise.all(backs)).resolves.toEqual(["dropped", "presented"]);
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(url()).toBe("/chat/a");
  expect(held()).toEqual(ALL);
});

test("an open during a loading browser back pushes its URL after the chat on screen", async () => {
  const { actions, app, go, url, urls: held } = await threeChats();
  slow.set("b", Promise.withResolvers());
  go(-1);
  await settle();
  await actions.open(chat.link({ id: "d" }));
  await settleAll();
  expect(workspaceId(app)).toBe("d");
  expect(url()).toBe("/chat/d");
  expect(held()).toEqual([...ALL, "/chat/d"]);
});

test("every open made while the browser follows a back gets its own entry", async () => {
  const {
    actions,
    expectInStepToTheFirstEntryAndOn,
    urls: held,
  } = await threeChats();
  await actions.back();
  await actions.open(chat.link({ id: "d" }));
  await actions.open(chat.link({ id: "e" }));
  await settleAll();
  expect(held()).toEqual(["/", "/chat/a", "/chat/b", "/chat/d", "/chat/e"]);
  await expectInStepToTheFirstEntryAndOn();
});

test("a close during a loading browser back lands after the chat on screen", async () => {
  const {
    actions,
    expectInStepToTheFirstEntryAndOn,
    go,
    urls: held,
  } = await threeChats();
  slow.set("b", Promise.withResolvers());
  go(-1);
  await settle();
  await actions.close("workspace", { history: "push" });
  slow.clear();
  await settleAll();
  expect(held()).toEqual([...ALL, "/"]);
  await expectInStepToTheFirstEntryAndOn();
});

test("a browser back that lands before the browser has followed the app does not part them", async () => {
  const { actions, app, expectInStep, go, url } = await threeChats();
  go(-1);
  await actions.goTo(-2);
  await settleAll();
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(url()).toBe("/chat/a");
  expectInStep();
});

test("backs through a restored history stay inside a new tab", async () => {
  const app = appOf({ saved: ["a", "b", "c"] });
  await settle();
  const browser = tab();
  connect(app, browser.host);
  const { actions } = app.runtime;
  for (const id of ["b", "a", null]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one back after another
    await actions.back();
    // oxlint-disable-next-line eslint/no-await-in-loop -- the browser arrives before the next one
    await settleAll();
    expect(workspaceId(app)).toBe(id);
    expect(browser.url()).toBe(id === null ? "/" : `/chat/${id}`);
  }
  await actions.open(chat.link({ id: "z" }));
  await actions.back();
  await actions.forward();
  await settleAll();
  expect(browser.urls()).toEqual(["/", "/chat/z"]);
  expect(browser.url()).toBe("/chat/z");
  expect(browser.strays()).toBe(0);
});

test("after a reload, the browser's back and forward open the chats from before it", async () => {
  const { disconnect, go, host, reloads, url } = await threeChats();
  disconnect();
  const app = appOf();
  connect(app, host);
  await settle();
  await app.runtime.actions.open(chat.link({ id: "d" }));
  await settleAll();
  const steps = [
    [-1, "c"],
    [-1, "b"],
    [-1, "a"],
    [-1, null],
    [1, "a"],
    [1, "b"],
    [1, "c"],
    [1, "d"],
  ] as const;
  for (const [delta, id] of steps) {
    go(delta);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one press after another
    await settleAll();
    expect(workspaceId(app)).toBe(id);
    expect(url()).toBe(id === null ? "/" : `/chat/${id}`);
  }
  expect(reloads()).toBe(0);
});

test("a disconnected adapter leaves the browser alone, also when a restore was pending", async () => {
  const { disconnect, go, url } = await threeChats();
  const gate = Promise.withResolvers<undefined>();
  slow.set("b", gate);
  go(-1);
  await settle();
  disconnect();
  gate.reject(new Error("offline"));
  await settleAll();
  expect(url()).toBe("/chat/b");
});

/** Chat `a`, then `b` on screen, after a facts change took `a` and the sheet both were opened under away. */
const chatWithoutOneBefore = async () => {
  const facts = createStore<Facts>({ blocked: [] }, { name: "facts" });
  const app = appOf({ facts });
  const browser = tab();
  connect(app, browser.host);
  const { actions, store } = app.runtime;
  await actions.open(sheet.link());
  await actions.open(chat.link({ id: "a" }));
  await actions.open(chat.link({ id: "b" }));
  facts.set({ blocked: ["a", "sheet"] });
  await settleAll();
  expect(
    store.getState().history.entries.map(({ workspace }) => workspace)
  ).toEqual([null, chat.link({ id: "b" })]);
  expect(browser.urls()).toEqual(["/", "/", "/chat/a", "/chat/b"]);
  expect(browser.url()).toBe("/chat/b");
  return { ...browser, actions, app };
};

test("the app's back and forward pass over browser entries that left the app's history", async () => {
  const {
    actions,
    app,
    position,
    strays,
    url,
    urls: held,
  } = await chatWithoutOneBefore();
  await actions.back();
  await settleAll();
  expect(workspaceId(app)).toBeNull();
  expect([url(), position()]).toEqual(["/", 0]);
  await actions.forward();
  await settleAll();
  expect(workspaceId(app)).toBe("b");
  expect([url(), position()]).toEqual(["/chat/b", 3]);
  expect(held()).toEqual(["/", "/", "/chat/a", "/chat/b"]);
  expect(strays()).toBe(0);
});

test("a browser back onto a chat that can no longer open shows the URL of the one on screen; the next goes on", async () => {
  const { app, go, position, url, urls: held } = await chatWithoutOneBefore();
  go(-1);
  await settleAll();
  expect(workspaceId(app)).toBe("b");
  expect(url()).toBe("/chat/b");
  expect(held()).toEqual(["/", "/", "/chat/b", "/chat/b"]);
  go(-1);
  await settleAll();
  expect(workspaceId(app)).toBeNull();
  expect([url(), position()]).toEqual(["/", 1]);
  await app.runtime.actions.open(chat.link({ id: "z" }));
  await settleAll();
  expect(held()).toEqual(["/", "/", "/chat/z"]);
});
