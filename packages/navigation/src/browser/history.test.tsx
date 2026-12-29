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
/** What the guard of chat `guarded` answers. */
const leaving: { answer: boolean | Promise<boolean> } = { answer: false };
const Guard = () => {
  useLeaveGuard({ active: true, confirm: () => leaving.answer });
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
 * A window at the last of `visited`, whose traversals land in a later task, one after another, and keep the forward
 * entries, as in a real browser (happy-dom's land inside `go`, and its `replaceState` drops what is ahead).
 */
const tab = (...visited: readonly string[]) => {
  const entries: { state: unknown; url: string }[] = [
    ...(visited.length === 0 ? ["/"] : visited),
  ].map((url) => ({ state: null, url }));
  let at = entries.length - 1;
  let reloads = 0;
  let strays = 0;
  const listeners = new Set<(event: { readonly state: unknown }) => void>();
  const url = () => entries[at]?.url ?? "";
  const go = (delta: number, onMissing = ignore) => {
    setTimeout(() => {
      const target = entries[at + delta];
      if (target === undefined) {
        onMissing();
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
      go: (delta) => {
        if (delta === 0) {
          reloads += 1;
        } else {
          go(delta, () => {
            strays += 1;
          });
        }
      },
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
    /** The user's presses. Past either end they do nothing. */
    go: (delta: number) => go(delta),
    host,
    position: () => at,
    reloads: () => reloads,
    /** The adapter's own traversals past either end: a real browser ignores them, or leaves the app. */
    strays: () => strays,
    url,
    urls: () => entries.map((entry) => entry.url),
  };
};

/** Chats `a`, `b` and `c` opened in a connected tab. */
const threeChats = async (facts?: Store<Facts>) => {
  const app = appOf(facts === undefined ? {} : { facts });
  const browser = tab();
  const disconnect = connect(app, browser.host);
  const { actions } = app.runtime;
  await actions.open(chat.link({ id: "a" }));
  await actions.open(chat.link({ id: "b" }));
  await actions.open(chat.link({ id: "c" }));
  /** The browser holds exactly the runtime's entries and stands on the same one. */
  const expectSameHistory = () => {
    const { entries, index } = app.runtime.store.getState().history;
    expect(browser.urls()).toEqual(
      entries.map(({ workspace }) => urls.toUrl(workspace as LinkValue) ?? "/")
    );
    expect(browser.position()).toBe(index);
  };
  const expectInStep = () => {
    expectSameHistory();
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
    expectSameHistory,
  };
};

/** Long enough for a traversal, the restore it asks for and the traversal that answers it. */
const settleAll = async () => {
  await settle();
  await settle();
  await settle();
  await settle();
};

/** Long enough for the adapter to act again after a press that raced its own traversal. */
const quiet = async () => {
  await Bun.sleep(150);
  await settleAll();
};

afterEach(() => {
  for (const disconnect of disconnects.splice(0)) {
    disconnect();
  }
  slow.clear();
  leaving.answer = false;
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
  await quiet();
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

/** The tab of `threeChats`, reloaded at chat `c`. */
const reloadedChats = async () => {
  const { disconnect, ...browser } = await threeChats();
  disconnect();
  const app = appOf();
  const disconnectAgain = connect(app, browser.host);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  return {
    ...browser,
    actions: app.runtime.actions,
    app,
    disconnect: disconnectAgain,
  };
};

test("after a reload, a chat that is still loading keeps its URL, and so does one a second press skips", async () => {
  const { app, go, url, urls: held } = await reloadedChats();
  slow.set("b", Promise.withResolvers());
  go(-1);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  expect(url()).toBe("/chat/b");
  expect(held()).toEqual(ALL);
  go(-1);
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(held()).toEqual(ALL);
  slow.clear();
  go(1);
  await settleAll();
  expect(workspaceId(app)).toBe("b");
  expect(url()).toBe("/chat/b");
  expect(held()).toEqual(ALL);
});

test("after a reload, a chat that fails to load keeps its URL; the browser returns to the one on screen", async () => {
  const { app, go, url, urls: held } = await reloadedChats();
  const gate = Promise.withResolvers<undefined>();
  slow.set("b", gate);
  go(-1);
  await settle();
  gate.reject(new Error("offline"));
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  expect(url()).toBe("/chat/c");
  expect(held()).toEqual(ALL);
});

test("after a reload, a leave guard returns the browser when it vetoes, and as soon as the app stays while it asks", async () => {
  const { actions, disconnect, go, host, url, urls: held } = await threeChats();
  await actions.open(chat.link({ id: "guarded" }));
  disconnect();
  const app = appOf();
  connect(app, host);
  await act(async () => {
    render(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await settleAll();
  });
  const back = () =>
    act(async () => {
      go(-1);
      await settleAll();
    });
  const expectReturned = () => {
    expect(workspaceId(app)).toBe("guarded");
    expect(url()).toBe("/chat/guarded");
    expect(held()).toEqual([...ALL, "/chat/guarded"]);
  };
  await back();
  expectReturned();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  leaving.answer = promise;
  await back();
  expect(url()).toBe("/chat/c");
  await act(async () => {
    const { entries, index } = app.runtime.store.getState().history;
    await app.runtime.actions.goTo(entries[index]?.key ?? "");
    await settleAll();
  });
  expectReturned();
  await act(async () => {
    resolve(true);
    await settleAll();
  });
  expectReturned();
});

/** Every press shows the chat its URL names, and no entry of the browser changes its URL. */
const expectPresses = async (
  browser: ReturnType<typeof tab> & { readonly app: ReturnType<typeof appOf> },
  presses: readonly (readonly [delta: number, id: string | null])[]
) => {
  const before = browser.urls();
  for (const [delta, id] of presses) {
    browser.go(delta);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one press after another
    await settleAll();
    expect(workspaceId(browser.app)).toBe(id);
    expect(browser.url()).toBe(id === null ? "/" : `/chat/${id}`);
    expect(browser.urls()).toEqual(before);
  }
};

test("after a reload, a jump over chats opened from their URLs lands on the right one", async () => {
  const browser = await reloadedChats();
  await browser.actions.open(chat.link({ id: "d" }));
  await expectPresses(browser, [
    [-1, "c"],
    [-1, "b"],
    [2, "d"],
    [-1, "c"],
    [-2, "a"],
    [3, "d"],
  ]);
});

/** Chats `a`, `b` and `c`, where the ones in `dropped` left the app's history after `steps` back. */
const chatsWithout = async (dropped: readonly string[], steps = 0) => {
  const facts = createStore<Facts>({ blocked: [] }, { name: "facts" });
  const browser = await threeChats(facts);
  const { actions, app } = browser;
  await actions.goTo(-steps);
  await settleAll();
  facts.set({ blocked: dropped });
  // Entries that can no longer open leave with the next navigation, here one that changes nothing.
  await actions.replace(chat.link({ id: workspaceId(app) ?? "" }));
  expect(app.runtime.store.getState().history.entries).toHaveLength(
    ALL.length - dropped.length
  );
  return { ...browser, facts };
};

test("a jump over a chat that left the app's history and can open again lands on the right one", async () => {
  const browser = await chatsWithout(["b"]);
  browser.facts.set({ blocked: [] });
  await expectPresses(browser, [
    [-1, "b"],
    [-1, "a"],
    [2, "c"],
    [-1, "b"],
    [-2, null],
    [3, "c"],
  ]);
});

test("a browser forward onto a chat that can no longer open leaves the way back in order", async () => {
  const { actions, app, go, url, urls: held } = await chatsWithout(["c"], 2);
  go(2);
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(held()).toEqual(["/", "/chat/a", "/chat/b", "/chat/a"]);
  await actions.back();
  await settleAll();
  expect(workspaceId(app)).toBeNull();
  expect(url()).toBe("/");
  expect(held()).toEqual(["/", "/chat/a", "/chat/b", "/chat/a"]);
});

test("a browser back onto a chat that can no longer open, then forward, leaves the way back in order", async () => {
  const { actions, app, go, position, urls: held } = await chatsWithout(["b"]);
  go(-1);
  await settleAll();
  go(1);
  await settleAll();
  expect(workspaceId(app)).toBe("c");
  await actions.back();
  await settleAll();
  expect(workspaceId(app)).toBe("a");
  expect(position()).toBe(1);
  expect(held()).toEqual(["/", "/chat/a", "/chat/c", "/chat/c"]);
});

test("a replace and an open made while the browser follows a back both reach it", async () => {
  const {
    actions,
    expectInStepToTheFirstEntryAndOn,
    urls: held,
  } = await threeChats();
  await actions.back();
  await actions.replace(chat.link({ id: "d" }));
  await actions.open(chat.link({ id: "e" }));
  await settleAll();
  expect(held()).toEqual(["/", "/chat/a", "/chat/d", "/chat/e"]);
  await expectInStepToTheFirstEntryAndOn();
});

test("opens the app already went back from when the browser catches up are ahead of it", async () => {
  const browser = await threeChats();
  const { actions, app, expectInStep, urls: held } = browser;
  await actions.back();
  await actions.open(chat.link({ id: "d" }));
  await actions.open(chat.link({ id: "e" }));
  await actions.goTo(-2);
  await settleAll();
  expect(workspaceId(app)).toBe("b");
  expect(held()).toEqual(["/", "/chat/a", "/chat/b", "/chat/d", "/chat/e"]);
  expectInStep();
  await expectPresses(browser, [
    [1, "d"],
    [1, "e"],
    [-3, "a"],
  ]);
});

test.each([
  { chats: () => threeChats(), when: "in the app's history" },
  { chats: () => reloadedChats(), when: "after a reload" },
])(
  "a browser back the app cancels returns the URL at once, though its chat keeps loading, $when",
  async ({ chats }) => {
    const { actions, app, go, url, urls: held } = await chats();
    const gate = Promise.withResolvers<undefined>();
    slow.set("b", gate);
    // Something else wants the chat too, so canceling the back does not stop its loader.
    const release = actions.prepare(chat.link({ id: "b" }));
    go(-1);
    await settleAll();
    expect(url()).toBe("/chat/b");
    // An open that is still loading itself.
    slow.set("d", Promise.withResolvers());
    const opened = actions.open(chat.link({ id: "d" }));
    await settleAll();
    expect(workspaceId(app)).toBe("c");
    expect(url()).toBe("/chat/c");
    slow.get("d")?.resolve(undefined);
    await opened;
    gate.resolve(undefined);
    release();
    await settleAll();
    expect(url()).toBe("/chat/d");
    expect(held()).toEqual([...ALL, "/chat/d"]);
  }
);

test("a browser back racing the app's does not leave the app", async () => {
  const app = appOf();
  const browser = tab("/elsewhere", "/");
  connect(app, browser.host);
  const { actions } = app.runtime;
  await actions.open(chat.link({ id: "a" }));
  await actions.open(chat.link({ id: "b" }));
  browser.go(-1);
  await actions.goTo(-2);
  await quiet();
  expect(workspaceId(app)).toBeNull();
  expect([browser.url(), browser.position()]).toEqual(["/", 1]);
  expect(browser.strays()).toBe(0);
  expect(browser.urls()).toEqual(["/elsewhere", "/", "/chat/a", "/chat/b"]);
});

test("the URL the app starts at stays while its chat loads, and shows home when the chat does not open", async () => {
  const facts = createStore<Facts>({ blocked: ["secret"] }, { name: "facts" });
  const gate = Promise.withResolvers<undefined>();
  slow.set("a", gate);
  const loading = tab("/chat/a");
  const blocked = tab("/chat/secret");
  connect(appOf(), loading.host);
  connect(appOf({ facts }), blocked.host);
  await settleAll();
  expect(loading.url()).toBe("/chat/a");
  expect(blocked.url()).toBe("/");
  gate.reject(new Error("offline"));
  await settleAll();
  expect(loading.url()).toBe("/");
});

/** Numbers from 0 up to `below`, the same ones for the same seed. */
const randomFrom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
};

/** Twenty random steps of the app and the user, some at once; then the browser holds the app's history. */
const expectSameHistoryAfter = async (seed: number) => {
  const random = randomFrom(seed);
  const { actions, expectSameHistory, go } = await threeChats();
  let opened = 0;
  /** A chat of its own. Every other one has a slow loader, which can fail. */
  const nextChat = () => {
    opened += 1;
    const id = `s${seed}n${opened}`;
    if (random(2) === 0) {
      const gate = Promise.withResolvers<undefined>();
      gate.promise.catch(ignore);
      slow.set(id, gate);
      const end = random(4) === 0 ? gate.reject : gate.resolve;
      setTimeout(() => end(undefined), random(4));
    }
    return chat.link({ id });
  };
  const steps = [
    () => actions.open(nextChat()),
    () => actions.open(nextChat()),
    () => actions.replace(nextChat()),
    () => actions.close("workspace", { history: "push" }),
    () => actions.back(),
    () => actions.forward(),
    () => actions.goTo(random(5) - 2),
    () => go(-1),
    () => go(-2),
    () => go(1),
    () => go(2),
    settle,
    settle,
    settleAll,
  ];
  const started: unknown[] = [];
  for (let left = 20; left > 0; left -= 1) {
    const step = steps[random(steps.length)]?.();
    started.push(step);
    if (random(2) === 0) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- some steps wait for the one before, some do not
      await step;
    }
  }
  await Promise.all(started);
  await quiet();
  await quiet();
  expectSameHistory();
};

test("whatever the app and the user do at once, the browser ends up with the app's history", async () => {
  await Promise.all(
    Array.from({ length: 100 }, (_, seed) => expectSameHistoryAfter(seed + 1))
  );
});
