// The open pipeline: tickets, loaders, redirects, resolve outcomes, availability, prepare, restore and persistence.

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type {
  HistoryRecord,
  Link,
  NavContext,
  NavOutcome,
  Redirect,
} from "@/impl/navigation-types";
import type { Deferred } from "@/support/async";
import { deferred, flushMicrotasks } from "@/support/async";
import { entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";
import { runtimeOf } from "@/support/runtime";

const {
  RedirectLimitError,
  declareSurfaces,
  external,
  locationText,
  redirect,
  retained,
  unavailable,
} = navigation;

const idParams = paramsSchema(type({ id: "string" }));

/** The entrypoint id a slot commits, or null. */
const committedId = (committed: unknown): string | null =>
  typeof committed === "object" &&
  committed !== null &&
  "entrypointId" in committed
    ? String(committed.entrypointId)
    : null;

/** A loader result that settles only by rejecting when its signal aborts. */
const untilAborted = <T>(signal: AbortSignal): Promise<T> => {
  const { promise, reject } = Promise.withResolvers<T>();
  signal.addEventListener("abort", () => reject(signal.reason));
  return promise;
};
const numberParams = paramsSchema(type({ n: "number" }));

describe("tickets", () => {
  test("14. a newer open on the same slot aborts the older loader's signal; the older open resolves dropped", async () => {
    const signals: AbortSignal[] = [];
    const slow = entrypoint<{ readonly id: string }, string>(
      "/features/slow/workspace",
      {
        loader: (link, context: NavContext<unknown>) => {
          signals.push(context.signal);
          return link.params.id === "first"
            ? untilAborted<string>(context.signal)
            : "second value";
        },
        params: idParams,
      }
    );
    const { actions, errors, state } = runtimeOf([slow]);
    const first = actions.open(slow.declaration.link({ id: "first" }));
    await flushMicrotasks();
    const second = actions.open(slow.declaration.link({ id: "second" }));
    await expect(second).resolves.toBe("presented");
    await expect(first).resolves.toBe("dropped");
    expect(signals[0]?.aborted).toBe(true);
    expect(errors).toEqual([]);
    expect(locationText(state().surfaces.workspace?.committed as Link)).toBe(
      'workspace:view:slow?{"id":"second"}'
    );
  });

  test("a superseded open waits for its loader even after the abort: loaders must honor their signal", async () => {
    const gate = deferred<string>();
    const slow = entrypoint<{ readonly id: string }, string>(
      "/features/slow/workspace",
      {
        loader: (link) =>
          link.params.id === "first" ? gate.promise : "second value",
        params: idParams,
      }
    );
    const { actions } = runtimeOf([slow]);
    const settled: string[] = [];
    const first = actions
      .open(slow.declaration.link({ id: "first" }))
      .then((outcome) => settled.push(outcome));
    await flushMicrotasks();
    await actions.open(slow.declaration.link({ id: "second" }));
    await flushMicrotasks();
    expect(settled).toEqual([]);
    gate.resolve("late");
    await first;
    expect(settled).toEqual(["dropped"]);
  });

  test("an open shows as pending on its slot until it commits", async () => {
    const gate = deferred<string>();
    const slow = entrypoint<undefined, string>("/features/slow/workspace", {
      loader: () => gate.promise,
    });
    const { actions, runtime, state } = runtimeOf([slow]);
    const opening = actions.open(slow.declaration.link());
    await flushMicrotasks();
    expect(state().surfaces.workspace?.pending?.link.entrypointId).toBe(
      "view:slow"
    );
    expect(runtime.store.getState().pending.workspace).toBe(true);
    gate.resolve("ready");
    await opening;
    expect(state().surfaces.workspace?.pending).toBeNull();
  });
});

describe("redirects", () => {
  const chain = entrypoint<{ readonly n: number }>(
    "/features/chain/workspace",
    {
      loader: (link): Redirect | undefined =>
        link.params.n < 10
          ? redirect(chain.declaration.link({ n: link.params.n + 1 }))
          : undefined,
      params: numberParams,
    }
  );
  const target = entrypoint("/features/target/workspace");
  const hop = entrypoint("/features/hop/workspace", {
    loader: () => redirect(target.declaration.link()),
  });

  test("15. a loader returning redirect(link) commits the target instead", async () => {
    const { actions, state } = runtimeOf([chain, target, hop]);
    await expect(actions.open(hop.declaration.link())).resolves.toBe(
      "presented"
    );
    expect(committedId(state().surfaces.workspace?.committed)).toBe(
      "view:target"
    );
  });

  test("15. a loader may also throw redirect(link)", async () => {
    const thrower = entrypoint("/features/thrower/workspace", {
      loader: () => {
        throw redirect(target.declaration.link());
      },
    });
    const { actions, state } = runtimeOf([target, thrower]);
    await actions.open(thrower.declaration.link());
    expect(committedId(state().surfaces.workspace?.committed)).toBe(
      "view:target"
    );
  });

  test("15. a chain past MAX_REDIRECT_HOPS reports RedirectLimitError and commits nothing", async () => {
    const { actions, errors, state } = runtimeOf([chain, target, hop]);
    expect(navigation.MAX_REDIRECT_HOPS).toBe(5);
    await expect(actions.open(chain.declaration.link({ n: 0 }))).resolves.toBe(
      "dropped"
    );
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(state().surfaces.workspace?.pending).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.error).toBeInstanceOf(RedirectLimitError);
    expect(errors[0]).toMatchObject({
      entrypointId: "view:chain",
      phase: "preload",
      surface: "workspace",
    });
  });
});

describe("loader failures", () => {
  test("16. a loader that throws reports a preload error from the loader, clears pending and drops the open", async () => {
    const boom = new Error("loader failed");
    const broken = entrypoint("/features/broken/workspace", {
      loader: () => {
        throw boom;
      },
    });
    const { actions, errors, state } = runtimeOf([broken]);
    await expect(actions.open(broken.declaration.link())).resolves.toBe(
      "dropped"
    );
    expect(errors).toEqual([
      {
        entrypointId: "view:broken",
        error: boom,
        phase: "preload",
        source: "loader",
        surface: "workspace",
      },
    ]);
    expect(state().surfaces.workspace?.pending).toBeNull();
    expect(state().surfaces.workspace?.committed).toBeNull();
  });
});

const recordingHost = () => {
  const seen: string[] = [];
  const openInHost = (link: Link) => {
    seen.push(link.entrypointId);
    return link.entrypointId === "view:remote";
  };
  return { openInHost, seen };
};

describe("openInHost", () => {
  test("the host can take a normalized link before local availability", async () => {
    const { openInHost, seen } = recordingHost();
    const local = entrypoint("/features/local/workspace");
    const remote = entrypoint("/features/remote/workspace", {
      availability: () => {
        seen.push("availability");
        return unavailable("only in the host");
      },
    });
    const { actions, state } = runtimeOf([local, remote], {
      runtime: { openInHost, resolveLink: () => remote.declaration.link() },
    });
    const before = state();
    expect(await actions.replace(local.declaration.link())).toBe("presented");
    expect(seen).toEqual(["view:remote"]);
    expect(state()).toBe(before);
  });

  test("a declined open stays local and the host gets each redirect in turn", async () => {
    const { openInHost, seen } = recordingHost();
    const alias = entrypoint("/features/alias/workspace");
    const remote = entrypoint("/features/remote/workspace");
    const hop = entrypoint("/features/hop/workspace", {
      loader: () => redirect(alias.declaration.link()),
    });
    const local = entrypoint("/features/local/workspace", {
      resolve: () => redirect(hop.declaration.link()),
    });
    const { actions, state } = runtimeOf([local, hop, alias, remote], {
      runtime: {
        resolveLink: (link) =>
          alias.declaration.is(link) ? remote.declaration.link() : link,
        openInHost,
      },
    });
    const history = state().history;
    expect(await actions.open(local.declaration.link())).toBe("presented");
    expect(seen).toEqual(["view:local", "view:hop", "view:remote"]);
    expect(state().history).toBe(history);
    expect(state().surfaces.workspace?.pending).toBeNull();
  });

  test.each(["cleanup", "normalization"])(
    "a newer open during redirect %s wins before the host gets the target",
    async (stage) => {
      const remote = entrypoint("/features/remote/workspace");
      const local = entrypoint("/features/local/workspace", {
        loader: () => redirect(remote.declaration.link()),
      });
      const next = entrypoint("/features/next/workspace");
      const { openInHost, seen } = recordingHost();
      let newer: Promise<NavOutcome> | undefined;
      const { actions, runtime } = runtimeOf([local, remote, next], {
        runtime: {
          openInHost,
          resolveLink: (link) => {
            if (stage === "normalization" && remote.declaration.is(link)) {
              newer = actions.open(next.declaration.link());
            }
            return link;
          },
        },
      });
      if (stage === "cleanup") {
        const stop = runtime.store.subscribe(() => {
          if (!runtime.store.getState().pending.workspace) {
            stop();
            newer = actions.open(next.declaration.link());
          }
        });
      }
      expect(await actions.open(local.declaration.link())).toBe("dropped");
      expect(await newer).toBe("presented");
      expect(seen).toEqual(["view:local", "view:next"]);
    }
  );

  test.each(["workspace", "overlay"])(
    "a host open clears a pending %s resolve even when its result comes late",
    async (slot) => {
      const gate = deferred<undefined>();
      const slow = entrypoint(`/features/slow/${slot}`, {
        resolve: () => gate.promise,
      });
      const remote = entrypoint("/features/remote/workspace");
      const { actions, state } = runtimeOf([slow, remote], {
        surfaces: declareSurfaces({}, { covers: { overlay: ["workspace"] } }),
        runtime: { openInHost: (link) => remote.declaration.is(link) },
      });
      const pending = actions.open(slow.declaration.link());
      expect(state().surfaces[slot]?.pending?.resolving).toBe(true);
      expect(await actions.open(remote.declaration.link())).toBe("presented");
      expect(state().surfaces[slot]?.pending).toBeNull();
      gate.resolve(undefined);
      expect(await pending).toBe("dropped");
      expect(state().surfaces[slot]?.committed).toBeNull();
    }
  );

  test("a resolver can hand off to a link outside this catalog without leaving a pending ticket", async () => {
    const remote = {
      entrypointId: "view:remote",
      surface: "workspace",
      params: undefined,
    };
    const { openInHost, seen } = recordingHost();
    const local = entrypoint("/features/local/workspace", {
      resolve: async () => {
        await actions.open(remote);
        return undefined;
      },
    });
    const { actions, state } = runtimeOf([local], { runtime: { openInHost } });
    const pending = actions.open(local.declaration.link());
    expect(state().surfaces.workspace?.pending).toBeNull();
    expect(await pending).toBe("dropped");
    expect(seen).toEqual(["view:local", "view:remote"]);
  });

  test("prepare, stack pushes and history do not send links to the host", async () => {
    const { openInHost, seen } = recordingHost();
    const page = entrypoint("/features/page/workspace");
    const panel = entrypoint("/features/tool/panel");
    const { actions } = runtimeOf([page, panel], {
      surfaces: declareSurfaces({ panel: "stack" }),
      runtime: { openInHost },
    });
    const link = page.declaration.link();
    actions.prepare(link)();
    expect(await actions.open(link)).toBe("presented");
    actions.push(panel.declaration.link());
    await flushMicrotasks();
    expect(await actions.back()).toBe("presented");
    expect(seen).toEqual(["view:page"]);
  });

  test("a stack push stays local through redirects outside the stack", async () => {
    const { openInHost, seen } = recordingHost();
    const remote = entrypoint("/features/remote/workspace");
    const page = entrypoint("/features/page/workspace", {
      resolve: () => redirect(remote.declaration.link()),
    });
    const panel = entrypoint("/features/tool/panel", {
      loader: () => redirect(page.declaration.link()),
    });
    const { actions, state } = runtimeOf([page, panel, remote], {
      surfaces: declareSurfaces({ panel: "stack" }),
      runtime: { openInHost },
    });
    actions.push(panel.declaration.link());
    await flushMicrotasks();
    expect(seen).toEqual([]);
    expect(state().surfaces.workspace?.committed).toEqual(
      remote.declaration.link()
    );
  });
});

describe("resolve", () => {
  test("an unavailable target never runs its resolver", async () => {
    let calls = 0;
    const locked = entrypoint("/features/locked/workspace", {
      availability: () => unavailable("locked"),
      resolve: () => {
        calls += 1;
      },
    });
    const { actions } = runtimeOf([locked]);
    expect(await actions.open(locked.declaration.link())).toBe("dropped");
    expect(calls).toBe(0);
  });

  test.each([true, false])(
    "a superseded resolver cannot open an external URL (next available: %p)",
    async (allowed) => {
      const gate = deferred<undefined>();
      const opened: string[] = [];
      const slow = entrypoint("/features/slow/workspace", {
        resolve: async () => {
          await gate.promise;
          return external("https://example.org/stale");
        },
      });
      const next = entrypoint("/features/next/workspace", {
        availability: () =>
          allowed ? navigation.available() : unavailable("locked"),
      });
      const { actions } = runtimeOf([slow, next], {
        runtime: { openExternal: (url) => opened.push(url) },
      });
      const first = actions.open(slow.declaration.link());
      await actions.open(next.declaration.link());
      gate.resolve(undefined);
      expect(await first).toBe("dropped");
      expect(opened).toEqual([]);
    }
  );

  test("redirects cannot open grids that have no row", async () => {
    const grid = entrypoint<{ readonly tilesetId: string }>(
      "/features/grid/workspace",
      {
        params: paramsSchema(type({ tilesetId: "string" })),
        tileset: "route",
      }
    );
    const old = entrypoint("/features/old/workspace", {
      resolve: () => redirect(grid.declaration.link({ tilesetId: "gone" })),
    });
    const { actions } = runtimeOf([old, grid]);
    expect(await actions.open(old.declaration.link())).toBe("dropped");
  });

  test("availability and resolve run before a tab joins a shown route", async () => {
    const route = entrypoint<{ readonly tilesetId: string }>(
      "/features/grid/workspace",
      {
        params: paramsSchema(type({ tilesetId: "string" })),
        tileset: "route",
      }
    );
    const seed = entrypoint("/features/seed/workspace", { tileset: true });
    const calls: string[] = [];
    const tab = entrypoint<{ readonly id: string }>("/features/tab/workspace", {
      availability: (_facts, link) =>
        (link.params as { id: string }).id === "locked"
          ? unavailable("locked")
          : navigation.available(),
      params: idParams,
      resolve: (link) => {
        calls.push(link.params.id);
        return link.params.id === "handled" ? navigation.handled() : undefined;
      },
      tileset: true,
    });
    const { actions, runtime } = runtimeOf([route, seed, tab]);
    actions.createTilesetAt(
      route.declaration.link({ tilesetId: "row" }),
      seed.declaration.link()
    );
    await flushMicrotasks();
    const open = (id: string) => actions.open(tab.declaration.link({ id }));
    expect(await open("locked")).toBe("dropped");
    expect(await open("handled")).toBe("presented");
    expect(await open("pass")).toBe("presented");
    expect(calls).toEqual(["handled", "pass"]);
    expect(runtime.tilesets.row("row").get()?.layout.panes).toMatchObject({
      tabs: [seed.declaration.link(), tab.declaration.link({ id: "pass" })],
    });
  });

  test("17. resolve returning external(url) calls openExternal and commits nothing", async () => {
    const opened: unknown[] = [];
    const outbound = entrypoint("/features/outbound/workspace", {
      resolve: () => external("https://example.com/doc"),
    });
    const { actions, state } = runtimeOf([outbound], {
      runtime: { openExternal: (url, context) => opened.push([url, context]) },
    });
    await expect(
      actions.open(outbound.declaration.link(), { disposition: "side" })
    ).resolves.toBe("presented");
    expect(opened).toEqual([
      ["https://example.com/doc", { disposition: "side" }],
    ]);
    expect(state().surfaces.workspace?.committed).toBeNull();
  });

  test("17. a resolve promise marks the slot pending.resolving until it settles", async () => {
    const gate = deferred<null>();
    const slow = entrypoint("/features/slow/workspace", {
      resolve: async () => {
        await gate.promise;
      },
    });
    const { actions, runtime, state } = runtimeOf([slow]);
    const opening = actions.open(slow.declaration.link());
    expect(state().surfaces.workspace?.pending).toMatchObject({
      resolving: true,
    });
    expect(runtime.store.getState().pending.workspace).toBe(true);
    gate.resolve(null);
    await expect(opening).resolves.toBe("presented");
    expect(committedId(state().surfaces.workspace?.committed)).toBe(
      "view:slow"
    );
  });

  test("resolve returning handled() commits nothing and counts as presented", async () => {
    const handledHere = entrypoint("/features/handled/workspace", {
      resolve: () => navigation.handled(),
    });
    const { actions, state } = runtimeOf([handledHere]);
    await expect(actions.open(handledHere.declaration.link())).resolves.toBe(
      "presented"
    );
    expect(state().surfaces.workspace?.committed).toBeNull();
  });
});

describe("availability", () => {
  const gated = entrypoint<
    undefined,
    undefined,
    { readonly allowed?: boolean }
  >("/features/gated/workspace", {
    availability: (facts: { readonly allowed?: boolean }) =>
      facts.allowed === true ? navigation.available() : unavailable("locked"),
  });
  const home = entrypoint("/features/home/workspace");

  test("18. an unavailable entrypoint cannot be opened", async () => {
    const { actions, state } = runtimeOf([gated, home]);
    await expect(actions.open(gated.declaration.link())).resolves.toBe(
      "dropped"
    );
    expect(state().surfaces.workspace?.committed).toBeNull();
  });

  test("18. facts that make a committed link unavailable close its slot, replacing the history entry", async () => {
    const { actions, facts, state } = runtimeOf([gated, home], {
      facts: { allowed: true },
    });
    await actions.open(home.declaration.link());
    await actions.open(gated.declaration.link());
    const entries = state().history.entries.length;
    facts.set({ allowed: false });
    await flushMicrotasks();
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(state().history.entries).toHaveLength(entries);
    expect(state().cause).toBe("close");
  });

  test("18. a throwing policy blocks the open and is reported once per facts value", async () => {
    const failure = new Error("policy bug");
    const shaky = entrypoint("/features/shaky/workspace", {
      availability: () => {
        throw failure;
      },
    });
    const { actions, errors, facts } = runtimeOf([shaky]);
    await expect(actions.open(shaky.declaration.link())).resolves.toBe(
      "dropped"
    );
    await actions.open(shaky.declaration.link());
    expect(errors).toEqual([
      {
        entrypointId: "view:shaky",
        error: failure,
        phase: "availability",
        surface: "workspace",
      },
    ]);
    facts.set({ changed: true });
    await actions.open(shaky.declaration.link());
    expect(errors).toHaveLength(2);
  });

  test("back never shows an entry that facts made unavailable, though nothing on screen closed", async () => {
    const { actions, facts, state } = runtimeOf([gated, home], {
      facts: { allowed: true },
    });
    await actions.open(gated.declaration.link());
    await actions.open(home.declaration.link());
    facts.set({ allowed: false });
    await actions.back();
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(state().history.index).toBe(0);
  });

  test("a retained link can stay committed but cannot be opened anew", async () => {
    const legacy = entrypoint<
      undefined,
      undefined,
      { readonly retain?: boolean }
    >("/features/legacy/workspace", {
      availability: (facts: { readonly retain?: boolean }) =>
        facts.retain === true ? retained("sunset") : navigation.available(),
    });
    const { actions, facts, state } = runtimeOf([legacy, home]);
    await actions.open(legacy.declaration.link());
    facts.set({ retain: true });
    await flushMicrotasks();
    expect(committedId(state().surfaces.workspace?.committed)).toBe(
      "view:legacy"
    );
    await actions.open(home.declaration.link());
    await expect(actions.open(legacy.declaration.link())).resolves.toBe(
      "dropped"
    );
  });
});

describe("prepare", () => {
  test("19. prepare starts the loader once and an open during that run reuses it", async () => {
    const causes: string[] = [];
    const gate = deferred<string>();
    const counted = entrypoint<undefined, string>(
      "/features/counted/workspace",
      {
        loader: (_link, context) => {
          causes.push(context.cause);
          return gate.promise;
        },
      }
    );
    const { actions, state } = runtimeOf([counted]);
    const link = counted.declaration.link();
    actions.prepare(link);
    actions.prepare(link);
    await flushMicrotasks();
    const opening = actions.open(link);
    await flushMicrotasks();
    gate.resolve("value");
    await expect(opening).resolves.toBe("presented");
    expect(causes).toEqual(["prepare"]);
    expect(state().surfaces.workspace?.committed).toBe(link);
  });

  test("an open after a prepared run settled runs the loader again", async () => {
    const causes: string[] = [];
    const counted = entrypoint<undefined, string>(
      "/features/counted/workspace",
      {
        loader: (_link, context) => {
          causes.push(context.cause);
          return "value";
        },
      }
    );
    const { actions } = runtimeOf([counted]);
    const link = counted.declaration.link();
    actions.prepare(link);
    await flushMicrotasks();
    await actions.open(link);
    expect(causes).toEqual(["prepare", "open"]);
  });

  test("preparing a loaded link again runs no loader, and only the newest 50 unopened links are kept", async () => {
    const loaded: string[] = [];
    const page = entrypoint<{ readonly id: string }, string>(
      "/features/page/workspace",
      {
        loader: ({ params }) => {
          loaded.push(params.id);
          return Promise.resolve("value");
        },
        params: idParams,
      }
    );
    const { actions } = runtimeOf([page]);
    const hover = async (id: number) => {
      const leave = actions.prepare(page.declaration.link({ id: String(id) }));
      await flushMicrotasks();
      leave();
    };
    await hover(0);
    await hover(0);
    expect(loaded).toEqual(["0"]);
    await Promise.all(Array.from({ length: 50 }, (_, at) => hover(at + 1)));
    loaded.length = 0;
    await hover(50);
    await hover(0);
    expect(loaded).toEqual(["0"]);
  });

  test("a hover that ends does not abort the loader of the tab it opened", async () => {
    const signals: AbortSignal[] = [];
    const doc = entrypoint<{ readonly id: string }, string>(
      "/features/doc/workspace",
      {
        loader: (_link, { signal }) => {
          signals.push(signal);
          return deferred<string>().promise;
        },
        params: idParams,
        tileset: true,
      }
    );
    const grid = entrypoint<{ readonly tilesetId: string }>(
      "/features/grid/workspace",
      {
        params: paramsSchema(type({ tilesetId: "string" })),
        tileset: { role: "route" },
      }
    );
    const { actions } = runtimeOf([doc, grid]);
    const first = doc.declaration.link({ id: "a" });
    const hovered = doc.declaration.link({ id: "b" });
    actions.createTileset(first, {
      active: 0,
      id: "p1",
      kind: "pane",
      tabs: [first],
      window: "main",
    });
    await flushMicrotasks();
    const leave = actions.prepare(hovered);
    expect(await actions.open(hovered)).toBe("presented");
    leave();
    expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
    actions.closeTabs(hovered);
    await flushMicrotasks();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  });

  test("prepare warms the link that an open would show", async () => {
    const loaded: string[] = [];
    const page = entrypoint<{ readonly id: string }, string>(
      "/features/page/workspace",
      {
        loader: ({ params }) => {
          loaded.push(params.id);
          return "value";
        },
        params: idParams,
      }
    );
    const { actions } = runtimeOf([page], {
      runtime: { resolveLink: () => page.declaration.link({ id: "latest" }) },
    });
    actions.prepare(page.declaration.link({ id: "old" }));
    await flushMicrotasks();
    expect(loaded).toEqual(["latest"]);
  });

  test("the preload hook runs with the open's cause", async () => {
    const causes: string[] = [];
    const hooked = entrypoint("/features/hooked/workspace", {
      preload: (_link, context) => {
        causes.push(context.cause);
      },
    });
    const { actions } = runtimeOf([hooked]);
    actions.prepare(hooked.declaration.link(), { cause: "intent" });
    await actions.open(hooked.declaration.link());
    expect(causes).toEqual(["intent", "open"]);
  });

  test("an open that brings back a following slot's link prepares that link before it commits", async () => {
    const panelCauses: string[] = [];
    const chatGate: { current: Deferred<undefined> | null } = { current: null };
    const chat = entrypoint<{ readonly id: string }, undefined>(
      "/features/chat/workspace",
      { loader: () => chatGate.current?.promise, params: idParams }
    );
    const panel = entrypoint<{ readonly id: string }, string>(
      "/features/panel/rhs",
      {
        loader: (link, context) => {
          panelCauses.push(`${link.params.id} ${context.cause}`);
          return "panel";
        },
        params: idParams,
      }
    );
    const { actions, state } = runtimeOf([chat, panel], {
      runtime: { follow: { rhs: (link) => locationText(link) } },
      surfaces: declareSurfaces(
        { rhs: "single" },
        { follow: { rhs: "workspace" } }
      ),
    });
    const panelLink = panel.declaration.link({ id: "p" });
    const rhsText = () => locationText(state().surfaces.rhs?.committed as Link);
    await actions.open(chat.declaration.link({ id: "a" }));
    await actions.open(panelLink);
    await actions.open(chat.declaration.link({ id: "b" }));
    expect(state().surfaces.rhs?.committed).toBeNull();
    actions.invalidate(panelLink);
    panelCauses.length = 0;

    chatGate.current = deferred();
    const opening = actions.open(chat.declaration.link({ id: "a" }));
    await flushMicrotasks();
    expect(panelCauses).toEqual(["p prepare"]);
    expect(state().surfaces.rhs?.committed).toBeNull();
    chatGate.current.resolve(undefined);
    await expect(opening).resolves.toBe("presented");
    expect(rhsText()).toBe(locationText(panelLink));
    expect(panelCauses).toEqual(["p prepare"]);
  });
});

describe("restore", () => {
  test("20. back to an entry whose loader now redirects rewrites that entry in place and shows the target", async () => {
    const moved = { now: false };
    const target = entrypoint("/features/target/workspace");
    const old = entrypoint("/features/old/workspace", {
      loader: () =>
        moved.now ? redirect(target.declaration.link()) : undefined,
    });
    const other = entrypoint("/features/other/workspace");
    const { actions, state } = runtimeOf([target, old, other]);
    await actions.open(old.declaration.link());
    await actions.open(other.declaration.link());
    moved.now = true;
    await expect(actions.back()).resolves.toBe("presented");
    expect(committedId(state().surfaces.workspace?.committed)).toBe(
      "view:target"
    );
    expect(state().history.index).toBe(1);
    expect(state().history.entries).toHaveLength(3);
    expect(committedId(state().history.entries[1]?.workspace)).toBe(
      "view:target"
    );
  });
});

/** Docs `a`, `b` and `c` opened in turn; a restored doc's loader waits for its gate, or for its signal. */
const threeDocs = async (
  extra: Parameters<typeof runtimeOf>[0] = [],
  runtime: NonNullable<Parameters<typeof runtimeOf>[1]>["runtime"] = {}
) => {
  const gates = new Map<string, Deferred<string>>();
  const restored: { readonly id: string; readonly signal: AbortSignal }[] = [];
  const doc = entrypoint<
    { readonly id: string },
    string,
    { readonly blocked?: readonly string[] }
  >("/features/doc/workspace", {
    availability: (facts, link) =>
      facts.blocked?.includes((link.params as { id: string }).id) === true
        ? unavailable("blocked")
        : navigation.available(),
    loader: (link, { cause, signal }) => {
      if (cause !== "restore") {
        return "value";
      }
      const gate = deferred<string>();
      gates.set(link.params.id, gate);
      restored.push({ id: link.params.id, signal });
      signal.addEventListener("abort", () => gate.reject(signal.reason));
      return gate.promise;
    },
    params: idParams,
  });
  const harness = runtimeOf([doc, ...extra], { runtime });
  const { actions, state } = harness;
  const docLink = (id: string) => doc.declaration.link({ id });
  await actions.open(docLink("a"));
  await actions.open(docLink("b"));
  await actions.open(docLink("c"));
  return {
    ...harness,
    docLink,
    gate: (id: string) => {
      const gate = gates.get(id);
      if (gate === undefined) {
        throw new Error(`doc ${id} is not being restored`);
      }
      return gate;
    },
    restored,
    shown: () => {
      const link = state().surfaces.workspace?.committed as Link | null;
      return link === null ? null : locationText(link);
    },
    textOf: (id: string) => locationText(docLink(id)),
  };
};

/** `sheet` opened over the docs and `detail` over the sheet; showing the sheet again waits for `gate`. */
const stackedOverlays = async () => {
  const gate = deferred<undefined>();
  const sheet = entrypoint<undefined, undefined>("/features/sheet/overlay", {
    loader: (_link, { cause }) =>
      cause === "restore" ? gate.promise : undefined,
  });
  const detail = entrypoint("/features/detail/overlay");
  const harness = await threeDocs([sheet, detail]);
  const { actions, state } = harness;
  await actions.open(sheet.declaration.link());
  return {
    ...harness,
    openDetail: () => actions.open(detail.declaration.link()),
    overlay: () => committedId(state().surfaces.overlay?.committed),
    sheetGate: gate,
  };
};

describe("steps during a pending restore", () => {
  test("back twice goes back two entries; the first back resolves dropped", async () => {
    const { actions, errors, gate, shown, state, textOf } = await threeDocs();
    const first = actions.back();
    await flushMicrotasks();
    const second = actions.back();
    await expect(first).resolves.toBe("dropped");
    gate("a").resolve("value");
    await expect(second).resolves.toBe("presented");
    expect(shown()).toBe(textOf("a"));
    expect(state().history.index).toBe(1);
    expect(errors).toEqual([]);
  });

  test("a step with no entry left changes nothing: the pending restore carries on", async () => {
    const { actions, gate, shown, state, textOf } = await threeDocs();
    const pending = actions.goTo(-2);
    await expect(actions.goTo(-2)).resolves.toBe("dropped");
    await expect(actions.goTo(3)).resolves.toBe("dropped");
    gate("a").resolve("value");
    await expect(pending).resolves.toBe("presented");
    expect(shown()).toBe(textOf("a"));

    const forth = actions.goTo(2);
    gate("c").resolve("value");
    await forth;
    const steps = [
      actions.back(),
      actions.back(),
      actions.back(),
      actions.back(),
    ];
    await expect(Promise.all(steps)).resolves.toEqual([
      "dropped",
      "dropped",
      "presented",
      "dropped",
    ]);
    expect(shown()).toBeNull();
    expect(state().history.index).toBe(0);
  });

  test("back then forward ends where it started, with nothing pending", async () => {
    const { actions, runtime, shown, state, textOf } = await threeDocs();
    const before = state().history;
    const back = actions.back();
    await flushMicrotasks();
    await expect(actions.forward()).resolves.toBe("presented");
    await expect(back).resolves.toBe("dropped");
    expect(shown()).toBe(textOf("c"));
    expect(state().history).toBe(before);
    expect(runtime.store.getState().pending.workspace).toBe(false);
  });

  test("goTo with an entry key does not count from the pending restore", async () => {
    const { actions, gate, shown, state, textOf } = await threeDocs();
    const key = state().history.entries[2]?.key ?? "";
    const pending = actions.goTo(-2);
    const absolute = actions.goTo(key);
    gate("b").resolve("value");
    await expect(Promise.all([pending, absolute])).resolves.toEqual([
      "dropped",
      "presented",
    ]);
    expect(shown()).toBe(textOf("b"));
  });

  test("an open cancels the pending back and lands after the entry on screen; the next back returns there", async () => {
    const { actions, docLink, gate, shown, state, textOf } = await threeDocs();
    const back = actions.back();
    const open = actions.open(docLink("d"));
    await expect(Promise.all([back, open])).resolves.toEqual([
      "dropped",
      "presented",
    ]);
    expect(
      state()
        .history.entries.slice(1)
        .map((entry) => locationText(entry.workspace as Link))
    ).toEqual(["a", "b", "c", "d"].map(textOf));
    expect(shown()).toBe(textOf("d"));
    const next = actions.back();
    gate("c").resolve("value");
    await next;
    expect(shown()).toBe(textOf("c"));
  });

  test("a restore that failed is no longer counted from: the next back tries its entry again", async () => {
    const { actions, errors, gate, shown, textOf } = await threeDocs();
    const failed = actions.back();
    gate("b").reject(new Error("offline"));
    await expect(failed).resolves.toBe("dropped");
    expect(errors).toHaveLength(1);
    const again = actions.back();
    gate("b").resolve("value");
    await expect(again).resolves.toBe("presented");
    expect(shown()).toBe(textOf("b"));
  });

  test("a back from the error report of a failed one tries the same entry again", async () => {
    const retried: Promise<NavOutcome>[] = [];
    const { actions, gate, restored, shown, textOf } = await threeDocs([], {
      onEntrypointError: () => retried.push(actions.back()),
    });
    const failed = actions.back();
    gate("b").reject(new Error("offline"));
    await expect(failed).resolves.toBe("dropped");
    expect(restored.map(({ id }) => id)).toEqual(["b", "b"]);
    gate("b").resolve("value");
    await expect(Promise.all(retried)).resolves.toEqual(["presented"]);
    expect(shown()).toBe(textOf("b"));
  });

  test("a forward to a screen that closes meanwhile does not bring it back", async () => {
    const { actions, facts, shown, state } = await threeDocs();
    const back = actions.back();
    const forward = actions.forward();
    facts.set({ blocked: ["c"] });
    const { entries } = state().history;
    await expect(Promise.all([back, forward])).resolves.toEqual([
      "dropped",
      "dropped",
    ]);
    expect(shown()).toBeNull();
    expect(state().history.entries).toEqual(entries);
  });

  test("a forward whose screen closes from the abort of the back before it does not load that screen", async () => {
    const { actions, facts, restored, shown } = await threeDocs();
    const back = actions.back();
    restored[0]?.signal.addEventListener("abort", () =>
      facts.set({ blocked: ["c"] })
    );
    const forward = actions.forward();
    await expect(Promise.all([back, forward])).resolves.toEqual([
      "dropped",
      "dropped",
    ]);
    expect(shown()).toBeNull();
    expect(restored.map(({ id }) => id)).toEqual(["b"]);
  });

  test("back during a restore that redirected within its slot counts from the redirecting entry and leaves it as it was", async () => {
    const { actions, docLink, gate, shown, state, textOf } = await threeDocs();
    const entries = [...state().history.entries];
    const first = actions.back();
    gate("b").reject(redirect(docLink("moved")));
    await flushMicrotasks();
    // The redirect target is loading now.
    expect(gate("moved")).toBeDefined();
    const second = actions.back();
    gate("a").resolve("value");
    await expect(Promise.all([first, second])).resolves.toEqual([
      "dropped",
      "presented",
    ]);
    expect(shown()).toBe(textOf("a"));
    expect(state().history.entries).toEqual(entries);
  });

  test("entries dropped while a restore is pending do not shift where the next back goes", async () => {
    const { actions, facts, shown, state } = await threeDocs();
    const pending = actions.back();
    // `a` leaves the history; `c`, on screen, closes in place.
    facts.set({ blocked: ["a", "c"] });
    expect(state().history.entries).toHaveLength(3);
    await expect(Promise.all([pending, actions.back()])).resolves.toEqual([
      "dropped",
      "presented",
    ]);
    expect(shown()).toBeNull();
    expect(state().history.index).toBe(0);
  });

  test.each([
    { presses: ["dismiss", "dismiss"] },
    { presses: ["back", "dismiss"] },
    { presses: ["back", "back", "dismiss"] },
  ] as const)(
    "dismiss goes back one entry from the screen it dismisses: $presses",
    async ({ presses }) => {
      const { actions, openDetail, overlay, sheetGate, state } =
        await stackedOverlays();
      await openDetail();
      const { index } = state().history;
      const backs: Promise<unknown>[] = [];
      for (const press of presses) {
        if (press === "back") {
          backs.push(actions.back());
        } else {
          actions.dismiss("overlay");
        }
      }
      sheetGate.resolve(undefined);
      await Promise.all(backs);
      await flushMicrotasks();
      expect(overlay()).toBe("overlay:sheet");
      expect(state().history.index).toBe(index - 1);
    }
  );

  test("a screen that was opened over nothing closes, and the pending restore is dropped", async () => {
    const { actions, overlay, shown, state, textOf } = await stackedOverlays();
    const pending = actions.goTo(-2);
    actions.dismiss("overlay");
    await expect(pending).resolves.toBe("dropped");
    expect(overlay()).toBeNull();
    expect(shown()).toBe(textOf("c"));
    expect(state().cause).toBe("close");
  });
});

describe("a navigation started from the abort of the one before", () => {
  const surfaces = declareSurfaces({ panel: "stack" });

  /** Docs `a` and `b` with a card over `b`; aborting the pending restore of `a` starts `newest`. */
  const backPending = async (
    newest: (
      actions: ReturnType<typeof runtimeOf>["actions"],
      keys: readonly string[]
    ) => Promise<NavOutcome>
  ) => {
    const started: string[] = [];
    const newer: Promise<NavOutcome>[] = [];
    const doc = entrypoint<{ readonly id: string }, unknown>(
      "/features/doc/workspace",
      {
        loader: (link, { cause, signal }) => {
          if (cause !== "restore" || link.params.id !== "a") {
            return "value";
          }
          signal.addEventListener("abort", () =>
            newer.push(newest(actions, keys))
          );
          return untilAborted(signal);
        },
        params: idParams,
        resolve: (link) => {
          started.push(link.params.id);
        },
      }
    );
    const card = entrypoint("/features/card/panel");
    const harness = runtimeOf([doc, card], { surfaces });
    const { actions, state } = harness;
    const docLink = (id: string) => doc.declaration.link({ id });
    await actions.open(docLink("a"));
    await actions.open(docLink("b"));
    await actions.open(card.declaration.link());
    const keys = state().history.entries.map(({ key }) => key);
    const back = actions.goTo(-2);
    await flushMicrotasks();
    return { ...harness, back, docLink, keys, newer, started };
  };

  test.each([
    ["an open", ({ actions, docLink }) => actions.open(docLink("late"))],
    ["a restore", ({ actions, keys }) => actions.goTo(keys[0] ?? "")],
    ["a close", ({ actions }) => actions.close("workspace")],
    ["a pop", ({ actions }) => actions.pop("panel")],
  ] as const satisfies readonly (readonly [
    string,
    (pending: Awaited<ReturnType<typeof backPending>>) => Promise<NavOutcome>,
  ])[])(
    "wins over %s that caused the abort, which does nothing",
    async (_name, older) => {
      const pending = await backPending((actions, keys) =>
        actions.goTo(keys[2] ?? "")
      );
      const { back, keys, newer, started, state } = pending;
      const { history } = state();
      await expect(
        Promise.all([back, older(pending), ...newer])
      ).resolves.toEqual(["dropped", "dropped", "presented"]);
      expect(state().history).toEqual({ ...history, index: 2 });
      expect(state().history.entries.map(({ key }) => key)).toEqual(keys);
      expect(started).toEqual(["a", "b"]);
    }
  );

  test("loads its screen again when that load is the one that was aborted", async () => {
    const newer: Promise<NavOutcome>[] = [];
    let loads = 0;
    const doc = entrypoint<{ readonly id: string }, unknown>(
      "/features/doc/workspace",
      {
        loader: (_link, { cause, signal }) => {
          loads += cause === "restore" ? 1 : 0;
          if (cause !== "restore" || loads > 1) {
            return "value";
          }
          signal.addEventListener("abort", () => newer.push(actions.back()));
          return untilAborted(signal);
        },
        params: idParams,
      }
    );
    const { actions, state } = runtimeOf([doc]);
    const docLink = (id: string) => doc.declaration.link({ id });
    await actions.open(docLink("a"));
    await actions.open(docLink("b"));
    const back = actions.back();
    await flushMicrotasks();
    const open = actions.open(docLink("c"));
    await expect(Promise.all([back, open])).resolves.toEqual([
      "dropped",
      "dropped",
    ]);
    await expect(Promise.all(newer)).resolves.toEqual(["presented"]);
    expect(loads).toBe(2);
    expect(state().history.index).toBe(1);
  });

  test("counts its steps from where the one that caused the abort is heading", async () => {
    const { actions, back, keys, newer, state } = await backPending((later) =>
      later.goTo(2)
    );
    const older = actions.goTo(keys[0] ?? "");
    await expect(Promise.all([back, older, ...newer])).resolves.toEqual([
      "dropped",
      "dropped",
      "presented",
    ]);
    expect(state().history.index).toBe(2);
  });
});

describe("persistence", () => {
  const chat = entrypoint<{ readonly id: string }>("/features/chat/workspace", {
    params: idParams,
  });
  const panel = entrypoint("/features/tools/scratch");
  const surfaces = declareSurfaces(
    { scratch: "single" },
    { persist: { scratch: false } }
  );

  test("a superseded startup loader does not delay saving later navigation", async () => {
    const gate = deferred<string>();
    const slow = entrypoint<undefined, string>("/features/slow/workspace", {
      loader: () => gate.promise,
    });
    const saved: HistoryRecord[] = [];
    const { actions } = runtimeOf([slow, chat], {
      runtime: {
        history: {
          load: () =>
            Promise.resolve({
              entries: [{ key: "old", workspace: slow.declaration.link() }],
              index: 0,
            }),
          save: (record) => saved.push(record),
        },
      },
    });
    await flushMicrotasks();
    const fresh = chat.declaration.link({ id: "fresh" });
    await actions.open(fresh);
    await flushMicrotasks();
    expect(saved.at(-1)?.entries.at(-1)?.workspace).toEqual(fresh);
    gate.resolve("late");
  });

  test("21. history.save writes non-persisted slots as idle", async () => {
    const saved: HistoryRecord[] = [];
    const { actions } = runtimeOf([chat, panel], {
      runtime: {
        history: {
          load: () => Promise.resolve(null),
          save: (record) => saved.push(record),
        },
      },
      surfaces,
    });
    await actions.open(chat.declaration.link({ id: "a" }));
    await actions.open(panel.declaration.link());
    const last = saved.at(-1);
    expect(last?.entries.map((entry) => entry.scratch ?? null)).toEqual(
      last?.entries.map(() => null)
    );
    expect(committedId(last?.entries.at(-1)?.workspace)).toBe("view:chat");
  });

  test("21. a loaded history installs at boot only when the user has not navigated yet", async () => {
    const restoredEntry = (id: string) => ({
      key: "history-9",
      workspace: chat.declaration.link({ id }),
    });
    const quiet = runtimeOf([chat, panel], {
      runtime: {
        history: {
          load: () =>
            Promise.resolve({ entries: [restoredEntry("restored")], index: 0 }),
          save: () => null,
        },
      },
      surfaces,
    });
    await flushMicrotasks();
    expect(
      quiet
        .state()
        .history.entries.map((entry) => locationText(entry.workspace as Link))
    ).toContain('workspace:view:chat?{"id":"restored"}');

    const gate = deferred<HistoryRecord | null>();
    const busy = runtimeOf([chat, panel], {
      runtime: { history: { load: () => gate.promise, save: () => null } },
      surfaces,
    });
    await busy.actions.open(chat.declaration.link({ id: "fresh" }));
    gate.resolve({ entries: [restoredEntry("restored")], index: 0 });
    await flushMicrotasks();
    expect(
      busy
        .state()
        .history.entries.map((entry) => locationText(entry.workspace as Link))
    ).not.toContain('workspace:view:chat?{"id":"restored"}');
  });
});
