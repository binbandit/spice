// Slots, history, follow memory, revisions and transition types, driven through the runtime's actions.

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type { Link, NavigationEvent } from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { brand } from "@/support/brand";
import { entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";
import { runtimeOf } from "@/support/runtime";

const { declareSurfaces, locationText } = navigation;

/** A view-transition type under the implementation's prefix. */
const transitionType = (name: string) =>
  `${brand.viewTransitionPrefix}:${name}`;

const textOf = (committed: unknown): unknown => {
  if (Array.isArray(committed)) {
    return committed.map((link: Link) => locationText(link));
  }
  return committed === null ? null : locationText(committed as Link);
};

/** Opens each link in turn, waiting for each open to settle. */
const openEach = async (
  open: (link: Link) => Promise<unknown>,
  links: readonly Link[]
) => {
  for (const link of links) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each open must settle before the next one starts
    await open(link);
  }
};

const thrown = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected a throw");
};

const chat = entrypoint<{ readonly id: string }>("/features/chat/workspace", {
  params: paramsSchema(type({ id: "string" })),
});
const files = entrypoint("/features/files/workspace");
const search = entrypoint("/features/search/overlay");
const help = entrypoint("/features/help/overlay");
const first = entrypoint("/features/first/panel");
const second = entrypoint("/features/second/panel");
const browser = entrypoint<{ readonly url: string }>("/features/browser/rhs", {
  params: paramsSchema(type({ url: "string" })),
});

const panelSurfaces = declareSurfaces({ panel: "stack" });
const slots = () =>
  runtimeOf([chat, files, search, help, first, second], {
    surfaces: panelSurfaces,
  });

describe("opening", () => {
  test("6. open commits a single slot's link and a stack slot's [link]", async () => {
    const { actions, state } = slots();
    const link = chat.declaration.link({ id: "a" });
    await expect(actions.open(link)).resolves.toBe("presented");
    expect(state().surfaces.workspace?.committed).toBe(link);
    await actions.open(first.declaration.link());
    expect(textOf(state().surfaces.panel?.committed)).toEqual([
      "panel:panel:first",
    ]);
    expect(state().cause).toBe("open");
  });

  test("6. reopening the very same Link object keeps committed and history; only the pending clear bumps the revision", async () => {
    const { actions, events, state } = slots();
    const link = chat.declaration.link({ id: "a" });
    await actions.open(link);
    const before = state();
    await actions.open(link);
    expect(state().surfaces.workspace?.committed).toBe(link);
    expect(state().history).toBe(before.history);
    expect(state().revisions.workspace).toBe(
      (before.revisions.workspace ?? 0) + 1
    );
    expect(events.at(-1)).toEqual({ kind: "transition", types: [] });
  });

  test("opening an equal-text but distinct Link recommits and bumps the revision", async () => {
    const { actions, state } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    const revision = state().revisions.workspace ?? 0;
    const again = chat.declaration.link({ id: "a" });
    await actions.open(again);
    expect(state().surfaces.workspace?.committed).toBe(again);
    expect(state().revisions.workspace).toBe(revision + 1);
    expect(state().history.entries).toHaveLength(2);
  });

  test("7. opening into a covered slot resets the covering slot to idle", async () => {
    const { actions, state } = runtimeOf([chat, files, search], {
      surfaces: declareSurfaces({}, { covers: { overlay: ["workspace"] } }),
    });
    await actions.open(search.declaration.link());
    expect(textOf(state().surfaces.overlay?.committed)).toBe(
      "overlay:overlay:search"
    );
    await actions.open(files.declaration.link());
    expect(state().surfaces.overlay?.committed).toBeNull();
  });
});

describe("stacks", () => {
  test("an empty stack slot holds [] in canonical and presented state, at boot and after its last pop", async () => {
    const { actions, runtime, state } = slots();
    expect(state().surfaces.panel?.committed).toEqual([]);
    expect(state().idle.panel).toEqual([]);
    expect(runtime.store.getState().panel).toEqual([]);
    await actions.open(first.declaration.link());
    await actions.pop("panel");
    expect(state().surfaces.panel?.committed).toEqual([]);
    expect(runtime.store.getState().panel).toEqual([]);
  });

  test("8. push and pop on a single slot throw", () => {
    const { actions } = slots();
    expect(
      thrown(() => actions.push(chat.declaration.link({ id: "a" })))
    ).toBeInstanceOf(TypeError);
    expect(thrown(() => actions.pop("workspace"))).toBeInstanceOf(TypeError);
  });

  test("8. push appends to a stack; pop removes the top; popping the last link returns to idle", async () => {
    const { actions, state } = slots();
    await actions.open(first.declaration.link());
    actions.push(second.declaration.link());
    await flushMicrotasks();
    expect(textOf(state().surfaces.panel?.committed)).toEqual([
      "panel:panel:first",
      "panel:panel:second",
    ]);
    await actions.pop("panel");
    expect(textOf(state().surfaces.panel?.committed)).toEqual([
      "panel:panel:first",
    ]);
    await actions.pop("panel");
    expect(state().surfaces.panel?.committed).toEqual(
      state().idle.panel ?? null
    );
    expect(state().cause).toBe("close");
  });

  test("8. a pop command for a link that is not the top changes nothing", async () => {
    const { actions, runtime, state } = slots();
    const bottom = first.declaration.link();
    await actions.open(bottom);
    actions.push(second.declaration.link());
    await flushMicrotasks();
    const before = state();
    runtime.store.dispatch({ history: "push", kind: "pop", link: bottom });
    expect(state()).toBe(before);
  });
});

describe("history", () => {
  test("9. push opens append; replace rewrites the current entry; an equal entry is not appended", async () => {
    const { actions, state } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    await actions.open(chat.declaration.link({ id: "b" }));
    expect(state().history.entries).toHaveLength(3);
    await actions.replace(chat.declaration.link({ id: "c" }));
    expect(state().history.entries).toHaveLength(3);
    expect(textOf(state().history.entries.at(-1)?.workspace)).toBe(
      'workspace:view:chat?{"id":"c"}'
    );
    await actions.open(chat.declaration.link({ id: "c" }));
    expect(state().history.entries).toHaveLength(3);
  });

  test("9. history keeps at most 50 entries, and a push after going back truncates forward entries", async () => {
    const { actions, state } = slots();
    await openEach(
      actions.open,
      Array.from({ length: 55 }, (_, index) =>
        chat.declaration.link({ id: `n${index}` })
      )
    );
    expect(state().history.entries).toHaveLength(50);
    expect(state().history.index).toBe(49);
    expect(textOf(state().history.entries[0]?.workspace)).toBe(
      'workspace:view:chat?{"id":"n5"}'
    );
    await actions.back();
    await actions.back();
    expect(state().history.index).toBe(47);
    await actions.open(files.declaration.link());
    expect(state().history.entries).toHaveLength(49);
    expect(state().history.index).toBe(48);
  });

  test("10. dismiss goes back when the overlay replaced another overlay view; otherwise it closes", async () => {
    const stacked = slots();
    await stacked.actions.open(chat.declaration.link({ id: "a" }));
    await stacked.actions.open(help.declaration.link());
    expect(stacked.state().history.entries.at(-1)?.openedOver).toBeUndefined();
    await stacked.actions.open(search.declaration.link());
    expect(stacked.state().history.entries.at(-1)?.openedOver).toBe("overlay");
    stacked.actions.dismiss("overlay");
    await flushMicrotasks();
    expect(textOf(stacked.state().surfaces.overlay?.committed)).toBe(
      "overlay:overlay:help"
    );
    expect(stacked.state().cause).toBe("back");

    const single = slots();
    await single.actions.open(chat.declaration.link({ id: "a" }));
    await single.actions.open(search.declaration.link());
    single.actions.dismiss("overlay");
    await flushMicrotasks();
    expect(single.state().surfaces.overlay?.committed).toBeNull();
    expect(single.state().cause).toBe("close");
    expect(single.state().history.entries).toHaveLength(4);
  });

  test("10. an overlay view that replaces another with history: replace records no openedOver, so dismiss closes", async () => {
    const { actions, state } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    await actions.open(help.declaration.link());
    await actions.open(search.declaration.link(), { history: "replace" });
    expect(state().history.entries.at(-1)?.openedOver).toBeUndefined();
    actions.dismiss("overlay");
    await flushMicrotasks();
    expect(state().surfaces.overlay?.committed).toBeNull();
    expect(state().cause).toBe("close");
  });

  test("11. revisions bump on commit changes and pending clears, never on unrelated slots", async () => {
    const { actions, state } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    const afterOpen = { ...state().revisions };
    await actions.open(search.declaration.link());
    expect(state().revisions.workspace).toBe(afterOpen.workspace);
    expect(state().revisions.overlay).toBe((afterOpen.overlay ?? 0) + 1);
  });
});

describe("follow", () => {
  const followSurfaces = declareSurfaces(
    { rhs: "single" },
    { follow: { rhs: "workspace" } }
  );
  const followRuntime = () =>
    runtimeOf([chat, files, browser], {
      runtime: { follow: { rhs: (link) => locationText(link) } },
      surfaces: followSurfaces,
    });

  test("12. a following slot remembers its content per key of the followed slot", async () => {
    const { actions, state } = followRuntime();
    const pageA = browser.declaration.link({ url: "a" });
    await actions.open(chat.declaration.link({ id: "A" }));
    await actions.open(pageA);
    await actions.open(chat.declaration.link({ id: "B" }));
    expect(state().surfaces.rhs?.committed).toBeNull();
    await actions.open(browser.declaration.link({ url: "b" }));
    await actions.open(chat.declaration.link({ id: "A" }));
    expect(textOf(state().surfaces.rhs?.committed)).toBe(locationText(pageA));
  });

  test("12. rekey moves a key's memory; rekeying a slot that follows nothing throws", async () => {
    const { actions, state } = followRuntime();
    await actions.open(chat.declaration.link({ id: "draft" }));
    await actions.open(browser.declaration.link({ url: "kept" }));
    await actions.open(files.declaration.link());
    actions.rekey("rhs", {
      from: 'workspace:view:chat?{"id":"draft"}',
      to: 'workspace:view:chat?{"id":"real"}',
    });
    await actions.open(chat.declaration.link({ id: "real" }));
    expect(textOf(state().surfaces.rhs?.committed)).toBe(
      'rhs:rhs:browser?{"url":"kept"}'
    );
    expect(
      thrown(() => actions.rekey("workspace", { from: "a", to: "b" })).message
    ).toBe(
      'Slot "workspace" follows no slot; rekey moves the memory of a slot declared with declareSurfaces({ … }, { follow })'
    );
  });

  test("12. follow memory holds at most 200 keys", async () => {
    const { actions, state } = followRuntime();
    await openEach(
      actions.open,
      Array.from({ length: 205 }, (_, index) => [
        chat.declaration.link({ id: `k${index}` }),
        browser.declaration.link({ url: `u${index}` }),
      ]).flat()
    );
    expect(state().follow.rhs?.length).toBe(200);
  });
});

describe("transition types", () => {
  test("36. an open tags its transition <prefix>:open and <prefix>:workspace-only; back tags <prefix>:back", async () => {
    const { actions, events } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    await actions.open(chat.declaration.link({ id: "b" }));
    await actions.back();
    const transitions = events.flatMap((event) =>
      event.kind === "transition" ? [event.types] : []
    );
    expect(transitions).toEqual([
      [transitionType("open"), transitionType("workspace-only")],
      [transitionType("open"), transitionType("workspace-only")],
      [transitionType("back"), transitionType("workspace-only")],
    ]);
  });

  test("an open that changes neither workspace nor overlay carries no transition types", async () => {
    const { actions, events } = runtimeOf([chat, browser], {
      surfaces: declareSurfaces({ rhs: "single" }),
    });
    await actions.open(browser.declaration.link({ url: "a" }));
    const transitions = events.flatMap((event) =>
      event.kind === "transition" ? [event.types] : []
    );
    expect(transitions).toEqual([[]]);
  });

  test("the pending ticket commits as a default dispatch before the open's transition", async () => {
    const { actions, events } = slots();
    await actions.open(chat.declaration.link({ id: "a" }));
    expect(
      events.map((event) =>
        event.kind === "default" ? event.command.kind : "transition"
      )
    ).toEqual(["open-pending", "transition"]);
  });
});

const chatLink = (id: string) => chat.declaration.link({ id });

/** A default event's command, or `transition`. */
const heardAs = (event: NavigationEvent): string =>
  event.kind === "default" ? event.command.kind : event.kind;

describe("store events", () => {
  test("every listener hears every event in dispatch order, while a listener's own dispatch commits at once", async () => {
    const { actions, runtime, state } = slots();
    await actions.open(search.declaration.link());
    const heard: string[] = [];
    const closes: Promise<unknown>[] = [];
    // Closes the overlay whenever the workspace moves.
    runtime.store.subscribe((event) => {
      if (event.kind === "transition") {
        closes.push(actions.close("overlay"));
        expect(state().surfaces.overlay?.committed).toBeNull();
        expect(runtime.store.getState().overlay).toBeNull();
      }
    });
    runtime.store.subscribe((event) => heard.push(heardAs(event)));
    await actions.open(chatLink("a"));
    expect(await Promise.all(closes)).toEqual(["presented"]);
    expect(heard).toEqual(["open-pending", "transition", "close"]);
  });

  test("without a mounted root, the navigation store shows each commit as it is made, a listener's own included", () => {
    const { runtime } = slots();
    const { dispatch, getState, subscribe } = runtime.store;
    const shown: unknown[] = [];
    runtime.navigation.subscribe(() => {
      shown.push(textOf(runtime.navigation.get().workspace));
    });
    let reacted = false;
    subscribe(() => {
      if (!reacted) {
        reacted = true;
        dispatch({ history: "push", kind: "close", surface: "workspace" });
        expect(runtime.navigation.get()).toBe(getState());
        dispatch({ history: "push", kind: "open", link: chatLink("b") });
        expect(runtime.navigation.get()).toBe(getState());
      }
    });
    dispatch({ history: "push", kind: "open", link: chatLink("a") });
    expect(shown).toEqual([
      locationText(chatLink("a")),
      null,
      locationText(chatLink("b")),
    ]);
  });

  test("a dispatch made by a reader of the navigation store is heard after the one it reacts to", () => {
    const { runtime } = slots();
    const { dispatch, subscribe } = runtime.store;
    const heard: string[] = [];
    subscribe((event) => heard.push(heardAs(event)));
    let closed = false;
    runtime.navigation.subscribe(() => {
      if (!closed) {
        closed = true;
        dispatch({ history: "push", kind: "close", surface: "workspace" });
      }
    });
    dispatch({ history: "push", kind: "open", link: chatLink("a") });
    expect(heard).toEqual(["open", "close"]);
  });

  test("an error goes to the dispatch it came from, not to one made while readers of the navigation store are told", async () => {
    const { actions, runtime } = slots();
    await actions.open(chatLink("a"));
    await actions.open(search.declaration.link());
    await flushMicrotasks();
    const nested: Promise<unknown>[] = [];
    runtime.navigation.subscribe(() => {
      const { overlay, workspace } = runtime.navigation.get();
      if (overlay === null && workspace !== null) {
        nested.push(actions.close("workspace"));
      }
    });
    runtime.store.subscribe((event) => {
      if (event.kind === "default" && event.command.kind === "close") {
        throw new Error(`${event.command.surface} failed`);
      }
    });
    await expect(actions.close("overlay")).rejects.toThrow("overlay failed");
    expect(await Promise.all(nested)).toEqual(["presented"]);
  });

  test.each(["event listener", "navigation store reader"])(
    "an error of a navigation store reader about a navigation made by another %s goes to the outermost dispatch",
    async (origin) => {
      const { actions, runtime } = slots();
      await actions.open(chatLink("a"));
      await actions.open(search.declaration.link());
      await flushMicrotasks();
      const nested: Promise<unknown>[] = [];
      const react = () => {
        const { overlay, workspace } = runtime.navigation.get();
        if (overlay === null && workspace !== null) {
          nested.push(actions.close("workspace"));
        }
      };
      if (origin === "event listener") {
        runtime.store.subscribe(react);
      } else {
        runtime.navigation.subscribe(react);
      }
      runtime.navigation.subscribe(() => {
        if (runtime.navigation.get().workspace === null) {
          throw new Error("reader failed");
        }
      });
      await expect(actions.close("overlay")).rejects.toThrow("reader failed");
      expect(await Promise.all(nested)).toEqual(["presented"]);
    }
  );

  test("an error of a navigation store reader comes before the ones of event listeners, which all still run", () => {
    const { runtime } = slots();
    const { dispatch, subscribe } = runtime.store;
    const heard: string[] = [];
    runtime.navigation.subscribe(() => {
      throw new Error("reader failed");
    });
    subscribe(() => {
      throw new Error("listener failed");
    });
    subscribe((event) => heard.push(heardAs(event)));
    const open = () =>
      dispatch({ history: "push", kind: "open", link: chatLink("a") });
    expect(thrown(open).message).toBe("reader failed");
    expect(heard).toEqual(["open"]);
  });

  test("a listener subscribed twice hears each event twice, and each unsubscribe ends one of them", () => {
    const { runtime } = slots();
    const { dispatch, subscribe } = runtime.store;
    const heard: string[] = [];
    const listener = (event: NavigationEvent) => heard.push(heardAs(event));
    const stop = subscribe(listener);
    subscribe(listener);
    dispatch({ history: "push", kind: "open", link: chatLink("a") });
    expect(heard).toEqual(["open", "open"]);
    stop();
    stop();
    dispatch({ history: "push", kind: "close", surface: "workspace" });
    expect(heard).toEqual(["open", "open", "close"]);
  });

  test("a listener that throws keeps no event from the others; dispatch throws its first error once all are delivered", () => {
    const { runtime, state } = slots();
    const { dispatch, subscribe } = runtime.store;
    const heard: string[] = [];
    let failures = 0;
    subscribe((event) => {
      if (event.kind === "transition") {
        dispatch({ history: "push", kind: "close", surface: "workspace" });
      }
      failures += 1;
      throw new Error(`failure ${failures}`);
    });
    subscribe((event) => heard.push(heardAs(event)));
    const open = () =>
      dispatch(
        { history: "push", kind: "open", link: chatLink("a") },
        "transition"
      );
    expect(thrown(open).message).toBe("failure 1");
    expect(heard).toEqual(["transition", "close"]);
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(thrown(open).message).toBe("failure 3");
    expect(heard).toEqual(["transition", "close", "transition", "close"]);
  });

  test("a listener added during delivery hears what is dispatched from then on; a removed one hears nothing more", () => {
    const { runtime } = slots();
    const { dispatch, subscribe } = runtime.store;
    const late: string[] = [];
    const removed: string[] = [];
    const hearLate = (event: NavigationEvent) => late.push(heardAs(event));
    const stops: (() => void)[] = [];
    subscribe((event) => {
      if (event.kind === "transition") {
        dispatch({ history: "push", kind: "close", surface: "workspace" });
        for (const stop of stops) {
          stop();
        }
        subscribe(hearLate);
        dispatch({ history: "push", kind: "open", link: chatLink("b") });
      }
    });
    stops.push(
      subscribe((event) => removed.push(heardAs(event))),
      subscribe(hearLate)
    );
    dispatch(
      { history: "push", kind: "open", link: chatLink("a") },
      "transition"
    );
    expect(late).toEqual(["open"]);
    expect(removed).toEqual([]);
  });
});
