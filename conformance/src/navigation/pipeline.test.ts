// The open pipeline: tickets, loaders, redirects, resolve outcomes, availability, prepare, restore and persistence.

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type {
  HistoryRecord,
  Link,
  NavContext,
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

describe("persistence", () => {
  const chat = entrypoint<{ readonly id: string }>("/features/chat/workspace", {
    params: idParams,
  });
  const panel = entrypoint("/features/tools/scratch");
  const surfaces = declareSurfaces(
    { scratch: "single" },
    { persist: { scratch: false } }
  );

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
