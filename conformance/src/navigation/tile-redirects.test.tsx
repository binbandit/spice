import { afterEach, describe, expect, test } from "bun:test";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { type } from "arktype";
import { createContext, StrictMode, useContext } from "react";

import type {
  EntrypointError,
  LayoutProps,
  Link,
  Panes,
  Redirect,
  RenderTracing,
  ViewProps,
} from "@/impl/navigation-types";
import { deferred, flushMicrotasks } from "@/support/async";
import { entrypoint, paramsSchema } from "@/support/catalog";
import { muteConsoleError } from "@/support/error-boundary";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";

const {
  Spice,
  createSpiceApp,
  listTilePanes,
  locationText,
  redirect,
  useLeaveGuard,
  useNavigationRuntime,
} = navigation;

const FirstPane = createContext(false);
const Grid = ({
  params,
}: ViewProps<{ readonly tilesetId: string }, undefined>) => {
  const row = impl.react.useStoreValue(
    useNavigationRuntime().tilesets.row(params.tilesetId)
  );
  return row === null
    ? null
    : listTilePanes(row.layout.panes).map((pane) => {
        const link = pane.tabs[pane.active];
        return (
          <FirstPane key={pane.id} value={pane.id === "first"}>
            {link && <Spice.Tile active key={locationText(link)} link={link} />}
          </FirstPane>
        );
      });
};
const pane = (id: string, source: Link): Panes => ({
  active: 0,
  id,
  kind: "pane",
  tabs: [source],
  window: "main",
});

type Destination = "tab" | "page" | "locked" | "missing" | "self" | "cycle";
const setup = (
  destination: Destination,
  options: {
    readonly duplicate?: boolean;
    readonly confirm?: (signal: AbortSignal) => boolean | Promise<boolean>;
    readonly loadPage?: (signal: AbortSignal) => Promise<undefined>;
    readonly openInHost?: (link: Link) => boolean;
    readonly tracing?: RenderTracing;
    readonly strict?: boolean;
    readonly push?: boolean;
  } = {}
) => {
  const errors: EntrypointError[] = [];
  const prompts: AbortSignal[] = [];
  const Guard = ({ children }: LayoutProps) => {
    useLeaveGuard({
      active: useContext(FirstPane),
      confirm: (signal) => {
        prompts.push(signal);
        return options.confirm?.(signal) ?? true;
      },
    });
    return children;
  };
  const grid = entrypoint<{ readonly tilesetId: string }>(
    "/features/grid/workspace",
    {
      params: paramsSchema(type({ tilesetId: "string" })),
      tileset: { history: "tab", role: "route" },
    },
    { view: Grid }
  );
  const tab = entrypoint(
    "/features/tab/workspace",
    { tileset: true },
    { view: () => <p>new tab</p> }
  );
  const page = entrypoint(
    "/features/page/workspace",
    {
      loader: (_link, { signal }) => options.loadPage?.(signal),
    },
    { view: () => <p>new page</p> }
  );
  const locked = entrypoint("/features/locked/workspace", {
    availability: () => navigation.unavailable("locked"),
  });
  const other = entrypoint(
    "/features/other/workspace",
    {},
    { view: () => <p>other page</p> }
  );
  const cycle = entrypoint("/features/cycle/workspace", {
    loader: (): Redirect => {
      throw redirect(source.declaration.link());
    },
    tileset: true,
  });
  let loads = 0;
  const source = entrypoint(
    "/features/source/workspace",
    {
      loader: (): Redirect => {
        loads += 1;
        const targets = {
          cycle: cycle.declaration.link(),
          locked: locked.declaration.link(),
          missing: {
            entrypointId: "view:missing",
            params: undefined,
            surface: "workspace",
          },
          page: page.declaration.link(),
          self: source.declaration.link(),
          tab: tab.declaration.link(),
        };
        return redirect(targets[destination], {
          history: options.push ? "push" : "replace",
        });
      },
      tileset: true,
    },
    { layout: Guard, loading: () => <p>handing off</p> }
  );
  const app = createSpiceApp(
    [grid, source, tab, page, other, locked, cycle].flatMap(
      (entry) => entry.modules
    ),
    {
      ...(options.tracing === undefined ? {} : { tracing: options.tracing }),
      navigation: {
        facts: impl.core.createStore({}),
        ...(options.openInHost && { openInHost: options.openInHost }),
        onEntrypointError: (error) => errors.push(error),
      },
    }
  );
  const { actions, tilesets, store } = app.runtime;
  const link = source.declaration.link();
  const first = pane("first", link);
  const id =
    actions.createTileset(
      link,
      options.duplicate
        ? {
            children: [first, pane("second", source.declaration.link())],
            direction: "row",
            kind: "split",
          }
        : first
    ) ?? "";
  const row = () => tilesets.row(id).get();
  const show = async () => {
    await flushMicrotasks();
    const root = (
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    return renderInAct(options.strict ? <StrictMode>{root}</StrictMode> : root);
  };
  return {
    actions,
    app,
    errors,
    id,
    link,
    loads: () => loads,
    other: other.declaration.link(),
    prompts,
    row,
    show,
    state: store.getCanonicalSnapshot,
    target: tab.declaration.link(),
    tilesets,
  };
};

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
});

describe("mounted tile redirects", () => {
  test.each(["page", "locked"] as const)(
    "the host gets the confirmed %s redirect, not the tileset's own route",
    async (destination) => {
      const seen: string[] = [];
      const h = setup(destination, {
        confirm: () => {
          seen.push("confirmed");
          return true;
        },
        openInHost: (link) => {
          seen.push(link.entrypointId);
          return true;
        },
      });
      await h.show();
      expect(seen).toEqual(["confirmed", `view:${destination}`]);
      expect(h.prompts).toHaveLength(1);
      expect(h.row()).toBeNull();
      expect(h.state().surfaces.workspace?.committed).toBeNull();
      expect(h.state().history.entries.at(-1)?.workspace).toBeNull();
      expect(screen.queryByText("new page")).toBeNull();
      expect(h.errors).toEqual([]);
    }
  );

  test("declining a host-only destination leaves the source row intact", async () => {
    restore = muteConsoleError();
    const h = setup("locked", { openInHost: () => false });
    await h.show();
    expect(h.prompts).toHaveLength(1);
    expect(h.errors[0]?.error).toBeInstanceOf(
      navigation.RedirectTargetUnavailableError
    );
    expect(h.row()).not.toBeNull();
  });

  test("only the destination counts as presented, never the redirect's loading fallback", async () => {
    const links: string[] = [];
    const h = setup("tab", {
      tracing: navigation.createTileTraceSink({
        requestFrame: null,
        onTrace: (trace) => links.push(trace.link),
      }),
    });
    await h.show();
    expect(links).toEqual([locationText(h.target) ?? ""]);
  });

  test("two panes and a background row share one guarded retarget even through StrictMode replay", async () => {
    const gate = deferred<boolean>();
    const h = setup("tab", {
      duplicate: true,
      strict: true,
      confirm: () => gate.promise,
    });
    const background =
      h.actions.createTileset(h.link, pane("hidden", h.link), {
        open: false,
      }) ?? "";
    await h.show();
    expect(screen.getAllByText("handing off")).toHaveLength(2);
    expect(h.prompts).toHaveLength(1);
    expect(h.prompts[0]?.aborted).toBe(false);
    await actOn(() => gate.resolve(true));
    expect(screen.getAllByText("new tab")).toHaveLength(2);
    expect(h.tilesets.row(background).get()?.layout.panes).toMatchObject({
      tabs: [h.target],
    });
    expect(h.state().history.entries.at(-1)?.tiles).toMatchObject({
      [h.id]: { tab: locationText(h.target) },
    });
    expect(h.errors).toEqual([]);
  });

  test("an incompatible replacement waits for confirmation and a successful open before closing the source", async () => {
    const gate = deferred<boolean>();
    const load = deferred<undefined>();
    let started = false;
    const h = setup("page", {
      confirm: () => gate.promise,
      loadPage: () => {
        started = true;
        return load.promise;
      },
    });
    await h.show();
    expect(started).toBe(false);
    expect(screen.getByText("handing off")).toBeTruthy();
    await actOn(() => gate.resolve(true));
    expect(started).toBe(true);
    expect(h.row()).not.toBeNull();
    await actOn(() => load.resolve(undefined));
    expect(screen.getByText("new page")).toBeTruthy();
    expect(h.state().cause).toBe("replace");
    expect(h.row()).toBeNull();
    expect(h.prompts).toHaveLength(1);
    expect(h.errors).toEqual([]);
  });

  test("a veto preserves all source tabs and shares one typed failure", async () => {
    restore = muteConsoleError();
    const h = setup("tab", { confirm: () => false, duplicate: true });
    await h.show();
    expect(h.prompts).toHaveLength(1);
    expect(h.errors).toHaveLength(2);
    expect(h.errors[0]?.error).toBeInstanceOf(navigation.RetargetDeclinedError);
    expect(h.errors[1]?.error).toBe(h.errors[0]?.error);
    expect(h.row()?.layout.panes).toMatchObject({
      children: [{ tabs: [h.link] }, { tabs: [h.link] }],
    });
  });

  test("a changed row invalidates the plan while confirmation is pending", async () => {
    const gate = deferred<boolean>();
    const h = setup("page", { confirm: () => gate.promise });
    await h.show();
    await actOn(() =>
      h.actions.openInPane(h.target, "first", { activate: false })
    );
    await actOn(() => gate.resolve(true));
    expect(h.row()?.layout.panes).toMatchObject({ tabs: [h.link, h.target] });
    expect(screen.queryByText("new page")).toBeNull();
    expect(h.errors).toEqual([]);
  });

  for (const destination of ["locked", "missing"] as const) {
    test(`a ${destination} target fails at the source boundary`, async () => {
      restore = muteConsoleError();
      const h = setup(destination);
      await h.show();
      expect(h.errors[0]?.error).toBeInstanceOf(
        navigation.RedirectTargetUnavailableError
      );
      expect(h.errors[0]).toMatchObject({ phase: "preload", source: "loader" });
      expect(h.row()).not.toBeNull();
      expect(h.prompts).toHaveLength(0);
    });
  }

  test("a self redirect fails before a guard and a mounted cycle stops at the shared hop budget", async () => {
    restore = muteConsoleError();
    const self = setup("self");
    const view = await self.show();
    expect(self.errors[0]?.error).toBeInstanceOf(navigation.RedirectLimitError);
    expect(self.prompts).toHaveLength(0);
    view.unmount();
    const h = setup("cycle");
    await h.show();
    expect(h.errors[0]?.error).toBeInstanceOf(navigation.RedirectLimitError);
    expect(h.errors[0]?.error).toMatchObject({
      hops: navigation.MAX_REDIRECT_HOPS + 1,
    });
  });

  test("detaching one mounted copy keeps the other participant's replacement alive", async () => {
    const load = deferred<undefined>();
    const signals: AbortSignal[] = [];
    const h = setup("page", {
      loadPage: (signal) => {
        signals.push(signal);
        return load.promise;
      },
    });
    const first = await h.show();
    await h.show();
    first.unmount();
    await flushMicrotasks();
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    await actOn(() => load.resolve(undefined));
    expect(screen.getByText("new page")).toBeTruthy();
    expect(h.row()).toBeNull();
    expect(h.errors).toEqual([]);
  });

  test("unmount aborts a pending replacement and cannot commit a late result", async () => {
    const gate = deferred<undefined>();
    const signals: AbortSignal[] = [];
    const h = setup("page", {
      loadPage: (signal) => {
        signals.push(signal);
        return gate.promise;
      },
    });
    const view = await h.show();
    view.unmount();
    await flushMicrotasks();
    expect(signals[0]?.aborted).toBe(true);
    expect(h.state().surfaces.workspace?.pending).toBeNull();
    gate.resolve(undefined);
    await flushMicrotasks();
    expect(h.row()).not.toBeNull();
    expect(h.errors).toEqual([]);
  });

  test("remounting between an early unmount and its cleanup microtask starts a fresh redirect", async () => {
    const h = setup("tab");
    await flushMicrotasks();
    const root = (
      <Spice.Root app={h.app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await act(async () => {
      const first = render(root);
      // Queue remount after join's start microtask (M1) and before unmount's cleanup microtask (M2).
      queueMicrotask(() => {
        render(root);
      });
      first.unmount();
      await flushMicrotasks();
    });
    expect(screen.getByText("new tab")).toBeTruthy();
    expect(h.row()?.layout.panes).toMatchObject({ tabs: [h.target] });
    expect(h.errors).toEqual([]);
  });

  test("supersession leaves the newer open alone and reports no target failure", async () => {
    const gate = deferred<undefined>();
    const h = setup("page", { loadPage: () => gate.promise });
    await h.show();
    await actOn(() => h.actions.open(h.other));
    await actOn(() => gate.resolve(undefined));
    expect(screen.getByText("other page")).toBeTruthy();
    expect(h.row()).not.toBeNull();
    expect(h.errors).toEqual([]);
  });

  test("a failed replacement preserves the row and retry runs the loader afresh", async () => {
    restore = muteConsoleError();
    let failing = true;
    const h = setup("page", {
      push: true,
      loadPage: () =>
        failing
          ? Promise.reject(new Error("offline"))
          : Promise.resolve(undefined),
    });
    await h.show();
    expect(h.errors.at(-1)?.error).toBeInstanceOf(
      navigation.RedirectTargetFailedError
    );
    expect(h.row()?.layout.panes).toMatchObject({ tabs: [h.link] });
    failing = false;
    await actOn(() => fireEvent.click(screen.getByText("Retry")));
    expect(h.loads()).toBe(2);
    expect(screen.getByText("new page")).toBeTruthy();
    expect(h.state().cause).toBe("open");
    expect(h.row()).toBeNull();
  });
});
