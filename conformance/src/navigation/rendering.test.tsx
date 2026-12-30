// Rendering navigation: Spice.Root and slots, view props, loading and error views, retained overlays, tiles, leave
// guards and Link.

import { describe, expect, test } from "bun:test";

import { act, fireEvent, screen } from "@testing-library/react";
import { type } from "arktype";
import { useLayoutEffect, useState } from "react";

import type {
  AppNavigation,
  CatalogModule,
  ErrorViewProps,
  LinkPolicy,
  Surfaces,
  ViewProps,
} from "@/impl/navigation-types";
import type { Deferred } from "@/support/async";
import { deferred, flushMicrotasks } from "@/support/async";
import { brand } from "@/support/brand";
import { entrypointModules, paramsSchema } from "@/support/catalog";
import { ErrorBoundary, muteConsoleError } from "@/support/error-boundary";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";

const {
  Spice,
  createSpiceApp,
  defineEntrypoint,
  useAppNavigation,
  useLeaveGuard,
} = navigation;

const idParams = paramsSchema(type({ id: "string" }));

/** A Spice app over the given module records, recording entrypoint errors. */
const appOf = (
  modules: readonly CatalogModule[],
  options: { readonly surfaces?: Surfaces; readonly links?: LinkPolicy } = {}
) => {
  const errors: unknown[] = [];
  const app = createSpiceApp(modules, {
    ...options,
    navigation: {
      facts: impl.core.createStore({}, { name: "facts" }),
      onEntrypointError: (error) => errors.push(error),
    },
  });
  return { actions: app.runtime.actions, app, errors };
};

/** Whether a hidden `<Activity>` hides the element (it sets display: none on the subtree's top nodes). */
const isHidden = (element: HTMLElement) =>
  element.closest('[style*="display: none"]') !== null;

/** Runs a navigation inside an awaited act, letting it settle and React commit it. */
const openInAct = (open: () => Promise<unknown>) =>
  act(async () => {
    await open();
    await flushMicrotasks();
  });

const Home = () => <p>home</p>;
const ParamsView = ({
  params,
  preloaded,
}: ViewProps<{ readonly id: string }, string>) => (
  <p>
    view {params.id}: {preloaded}
  </p>
);
const IndexView = () => <p>index view</p>;
const Loading = () => <p>loading</p>;
const ErrorButton = ({ error, failed, retry }: ErrorViewProps) => (
  <button onClick={retry} type="button">
    {failed}: {(error as Error).message}
  </button>
);
const AlwaysThrows = () => {
  throw new Error("no luck");
};
const Counter = () => {
  const [count, setCount] = useState(0);
  return (
    <button onClick={() => setCount(count + 1)} type="button">
      count {count}
    </button>
  );
};
const OtherOverlay = () => <p>other overlay</p>;
const Away = () => <p>away</p>;
const TargetView = () => <p>target view</p>;
const DocView = ({ params }: ViewProps<{ readonly id: string }, undefined>) => (
  <p>doc {params.id}</p>
);

interface GuardSpec {
  readonly active: boolean;
  readonly confirm: (signal: AbortSignal) => boolean | Promise<boolean>;
}

/** An editor view holding one leave guard per spec, and an `away` entrypoint to navigate to. */
const guardedApp = (guards: readonly GuardSpec[]) => {
  const editor = defineEntrypoint();
  const away = defineEntrypoint();
  const Guard = ({ index }: { readonly index: number }) => {
    const guard = guards[index];
    useLeaveGuard({
      active: guard?.active ?? false,
      confirm: (signal) => guard?.confirm(signal) ?? true,
    });
    return null;
  };
  const Editor = () => (
    <>
      <p>editor</p>
      {guards.map((_, index) => (
        <Guard index={index} key={`guard-${String(index)}`} />
      ))}
    </>
  );
  const harness = appOf([
    ...entrypointModules("/features/editor/workspace", editor as never, {
      view: Editor,
    }),
    ...entrypointModules("/features/away/workspace", away as never, {
      view: Away,
    }),
  ]);
  return { ...harness, away, editor };
};

/** A home overlay rendering a Link to a workspace target whose loader records its causes. */
const linkApp = (links?: LinkPolicy) => {
  const causes: string[] = [];
  const target = defineEntrypoint<undefined, string>({
    loader: (_link, context) => {
      causes.push(context.cause);
      return "ok";
    },
  });
  const home = defineEntrypoint();
  const LinkHome = () => (
    <navigation.Link to={target.link()}>go</navigation.Link>
  );
  const harness = appOf(
    [
      ...entrypointModules("/features/target/workspace", target as never, {
        view: TargetView,
      }),
      ...entrypointModules("/features/home/overlay", home as never, {
        view: LinkHome,
      }),
    ],
    links === undefined ? {} : { links }
  );
  return { ...harness, causes, home, target };
};

const renderLinkApp = async (harness: ReturnType<typeof linkApp>) => {
  await renderInAct(
    <Spice.Root app={harness.app}>
      <Spice.Overlay />
      <Spice.Workspace />
    </Spice.Root>
  );
  await openInAct(() => harness.actions.open(harness.home.link()));
  return screen.getByText("go");
};

describe("Root and views", () => {
  test("31. Root with a home component while the workspace has an index entrypoint throws HomeAndIndexError", async () => {
    const index = defineEntrypoint({ index: true });
    const { app } = appOf(
      entrypointModules("/features/start/workspace", index as never)
    );
    const restore = muteConsoleError();
    try {
      await renderInAct(
        <ErrorBoundary>
          <Spice.Root app={app} home={Home}>
            <Spice.Workspace />
          </Spice.Root>
        </ErrorBoundary>
      );
    } finally {
      restore();
    }
    expect(
      screen.getByText(
        `caught: <${brand.name}.Root> received a home prop while "view:start" is the workspace index. Remove one of the two.`
      )
    ).toBeTruthy();
  });

  test("32. a view receives its params and the loader's value as preloaded", async () => {
    const chat = defineEntrypoint<{ readonly id: string }, string>({
      loader: (link) => `loaded ${link.params.id}`,
      params: idParams,
    });
    const { actions, app } = appOf(
      entrypointModules("/features/chat/workspace", chat as never, {
        view: ParamsView as never,
      })
    );
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await openInAct(() => actions.open(chat.link({ id: "a" })));
    expect(screen.getByText("view a: loaded a")).toBeTruthy();
  });

  test("32. loading.tsx shows while a committed view's chunk is still loading", async () => {
    const chunk = deferred<unknown>();
    const index = defineEntrypoint({ index: true });
    const { app } = appOf(
      entrypointModules("/features/start/workspace", index as never, {
        loadView: () => chunk.promise,
        loading: Loading,
      })
    );
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    expect(screen.getByText("loading")).toBeTruthy();
    await actOn(() => chunk.resolve({ default: IndexView }));
    expect(screen.getByText("index view")).toBeTruthy();
  });

  test("33. a view that throws shows error.tsx with the error; retry renders the view again", async () => {
    const failing = { now: true };
    const broken = defineEntrypoint();
    const View = () => {
      if (failing.now) {
        throw new Error("view broke");
      }
      return <p>recovered</p>;
    };
    const { actions, app, errors } = appOf(
      entrypointModules("/features/broken/workspace", broken as never, {
        error: ErrorButton as never,
        view: View,
      })
    );
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    const restore = muteConsoleError();
    try {
      await openInAct(() => actions.open(broken.link()));
    } finally {
      restore();
    }
    expect(screen.getByText("view: view broke")).toBeTruthy();
    expect(errors).toMatchObject([
      { entrypointId: "view:broken", phase: "render" },
    ]);
    failing.now = false;
    await actOn(() => fireEvent.click(screen.getByText("view: view broke")));
    expect(screen.getByText("recovered")).toBeTruthy();
  });

  test("33. a view chunk that fails to load shows error.tsx; retry loads the chunk again and renders the view", async () => {
    const attempts: string[] = [];
    const flaky = defineEntrypoint();
    const { actions, app, errors } = appOf(
      entrypointModules("/features/flaky/workspace", flaky as never, {
        error: ErrorButton as never,
        loadView: () => {
          attempts.push("load");
          return attempts.length === 1
            ? Promise.reject(new Error("chunk missing"))
            : Promise.resolve({ default: TargetView });
        },
      })
    );
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    const restore = muteConsoleError();
    let outcome: unknown = null;
    try {
      await openInAct(async () => {
        outcome = await actions.open(flaky.link());
      });
    } finally {
      restore();
    }
    expect(outcome).toBe("presented");
    expect(screen.getByText("view: chunk missing")).toBeTruthy();
    expect(errors).toMatchObject([
      { entrypointId: "view:flaky", phase: "chunk_load" },
    ]);
    await openInAct(async () => {
      fireEvent.click(screen.getByText("view: chunk missing"));
      await flushMicrotasks();
    });
    expect(screen.getByText("target view")).toBeTruthy();
    expect(attempts).toEqual(["load", "load"]);
  });

  test("33. a loader rejected while rendering shows error.tsx as a preload failure; retry runs the loader again", async () => {
    const causes: string[] = [];
    const failing = { now: true };
    const doc = defineEntrypoint<{ readonly id: string }, string>({
      loader: (_link, context) => {
        causes.push(context.cause);
        return failing.now
          ? Promise.reject(new Error("load failed"))
          : Promise.resolve("loaded");
      },
      params: idParams,
      tileset: true,
    });
    const { app, errors } = appOf(
      entrypointModules("/features/doc/workspace", doc as never, {
        error: ErrorButton as never,
        view: ParamsView as never,
      })
    );
    // A tile reads its link's loader while rendering; no open waits for it first.
    const restore = muteConsoleError();
    try {
      await renderInAct(
        <Spice.Root app={app}>
          <Spice.Tile active link={doc.link({ id: "a" })} />
        </Spice.Root>
      );
      await actOn(flushMicrotasks);
    } finally {
      restore();
    }
    expect(screen.getByText("view: load failed")).toBeTruthy();
    expect(errors).toMatchObject([
      {
        entrypointId: "view:doc",
        phase: "preload",
        source: "loader",
        surface: "workspace",
      },
    ]);
    failing.now = false;
    await openInAct(async () => {
      fireEvent.click(screen.getByText("view: load failed"));
      await flushMicrotasks();
    });
    expect(screen.getByText("view a: loaded")).toBeTruthy();
    expect(causes).toEqual(["open", "open"]);
  });

  test("a tab keeps loading when the hover that started its loader ends, and retry works after another hover", async () => {
    let gate = deferred<string>();
    const doc = defineEntrypoint<{ readonly id: string }, string>({
      loader: () => gate.promise,
      params: idParams,
      tileset: true,
    });
    const { app } = appOf(
      entrypointModules("/features/doc/workspace", doc as never, {
        error: ErrorButton as never,
        view: ParamsView as never,
      })
    );
    const link = doc.link({ id: "a" });
    const { actions } = app.runtime;
    const restore = muteConsoleError();
    try {
      const leave = actions.prepare(link);
      await renderInAct(
        <Spice.Root app={app}>
          <Spice.Tile active link={link} />
        </Spice.Root>
      );
      await actOn(leave);
      await actOn(() => gate.reject(new Error("load failed")));
    } finally {
      restore();
    }
    expect(screen.getByText("view: load failed")).toBeTruthy();
    gate = deferred<string>();
    gate.resolve("loaded");
    await actOn(() => {
      actions.prepare(link);
    });
    await openInAct(async () => {
      fireEvent.click(screen.getByText("view: load failed"));
      await flushMicrotasks();
    });
    expect(screen.getByText("view a: loaded")).toBeTruthy();
  });

  test("without error.tsx the default fallback says the view failed to load", async () => {
    const broken = defineEntrypoint();
    const { actions, app } = appOf(
      entrypointModules("/features/broken/workspace", broken as never, {
        view: AlwaysThrows,
      })
    );
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    const restore = muteConsoleError();
    try {
      await openInAct(() => actions.open(broken.link()));
    } finally {
      restore();
    }
    expect(screen.getByText("This view failed to load.")).toBeTruthy();
  });
});

describe("useAppNavigation", () => {
  test("returns the actions with the presented workspace and overlay, pending flags, history flags and cause", async () => {
    const chat = defineEntrypoint();
    const side = defineEntrypoint();
    const { app } = appOf(
      [
        ...entrypointModules("/features/chat/workspace", chat as never),
        ...entrypointModules("/features/side/rhs", side as never),
      ],
      { surfaces: navigation.declareSurfaces({ rhs: "single", tray: "stack" }) }
    );
    const seen: AppNavigation[] = [];
    const Probe = () => {
      const current = useAppNavigation();
      useLayoutEffect(() => {
        seen.push(current);
      });
      return null;
    };
    await renderInAct(
      <Spice.Root app={app}>
        <Probe />
      </Spice.Root>
    );
    await openInAct(() => app.runtime.actions.open(chat.link()));
    await openInAct(() => app.runtime.actions.open(side.link()));
    const current = seen.at(-1);
    expect(typeof current?.open).toBe("function");
    expect(current?.workspace).toMatchObject({ entrypointId: "view:chat" });
    expect(current?.overlay).toBeNull();
    // rekey is an action of the runtime, not of the hook's result.
    expect(typeof app.runtime.actions.rekey).toBe("function");
    expect(current?.pending).toEqual({
      overlay: false,
      rhs: false,
      tray: false,
      workspace: false,
    });
    expect([current?.canGoBack, current?.canGoForward, current?.cause]).toEqual(
      [true, false, "open"]
    );
  });
});

describe("retained overlays", () => {
  test("34. with retain: { overlay: 1 }, a closed overlay stays mounted hidden and comes back with its state", async () => {
    const counter = defineEntrypoint();
    const other = defineEntrypoint();
    const { actions, app } = appOf(
      [
        ...entrypointModules("/features/counter/overlay", counter as never, {
          view: Counter,
        }),
        ...entrypointModules("/features/other/overlay", other as never, {
          view: OtherOverlay,
        }),
      ],
      { surfaces: navigation.declareSurfaces({}, { retain: { overlay: 1 } }) }
    );
    const { container } = await renderInAct(
      <Spice.Root app={app}>
        <Spice.Overlay />
      </Spice.Root>
    );
    await openInAct(() => actions.open(counter.link()));
    await actOn(() => fireEvent.click(screen.getByText("count 0")));
    await openInAct(() => actions.close("overlay"));
    expect(isHidden(screen.getByText("count 1"))).toBe(true);
    await openInAct(() => actions.open(counter.link()));
    expect(isHidden(screen.getByText("count 1"))).toBe(false);
    await openInAct(() => actions.open(other.link()));
    await openInAct(() => actions.close("overlay"));
    expect(container.textContent).not.toContain("count 1");
  });
});

describe("leave guards", () => {
  test("22. an inactive guard is never asked; an active guard returning false keeps the view and drops the open", async () => {
    const asked: string[] = [];
    const { actions, app, away, editor } = guardedApp([
      {
        active: false,
        confirm: () => {
          asked.push("inactive");
          return true;
        },
      },
      {
        active: true,
        confirm: () => {
          asked.push("active");
          return false;
        },
      },
    ]);
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await openInAct(() => actions.open(editor.link()));
    const outcome: { value?: unknown } = {};
    await openInAct(async () => {
      outcome.value = await actions.open(away.link());
    });
    expect(outcome.value).toBe("dropped");
    expect(asked).toEqual(["active"]);
    expect(screen.getByText("editor")).toBeTruthy();
  });

  test("23. guards are asked in order, a veto stops the rest, and a newer navigation aborts a pending confirm", async () => {
    const asked: string[] = [];
    const pendingConfirm = deferred<boolean>();
    const signals: AbortSignal[] = [];
    const { actions, app, away, editor } = guardedApp([
      {
        active: true,
        confirm: (signal) => {
          asked.push("first");
          signals.push(signal);
          return pendingConfirm.promise;
        },
      },
      {
        active: true,
        confirm: () => {
          asked.push("second");
          return true;
        },
      },
    ]);
    await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await openInAct(() => actions.open(editor.link()));
    const opens: Promise<unknown>[] = [];
    await act(async () => {
      opens.push(actions.open(away.link()));
      await flushMicrotasks();
    });
    expect(asked).toEqual(["first"]);
    await act(async () => {
      opens.push(actions.open(away.link()));
      await flushMicrotasks();
    });
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => {
      pendingConfirm.resolve(false);
      await expect(Promise.all(opens)).resolves.toEqual(["dropped", "dropped"]);
    });
    expect(asked).toEqual(["first", "first"]);
  });

  test.each([
    ["allowed", true, ["dropped", "presented"], null],
    ["vetoed", false, ["dropped", "dropped"], "editor"],
  ])(
    "a second back asks an unanswered guard again, for the entry it goes to (%s)",
    async (_answer, allow, outcomes, view) => {
      const asked: { answer: Deferred<boolean>; signal: AbortSignal }[] = [];
      const { actions, app, away, editor } = guardedApp([
        {
          active: true,
          confirm: (signal) => {
            const answer = deferred<boolean>();
            asked.push({ answer, signal });
            return answer.promise;
          },
        },
      ]);
      await renderInAct(
        <Spice.Root app={app}>
          <Spice.Workspace />
        </Spice.Root>
      );
      await openInAct(() => actions.open(away.link()));
      await openInAct(() => actions.open(editor.link()));
      const backs: Promise<unknown>[] = [];
      await openInAct(async () => {
        backs.push(actions.back());
        await flushMicrotasks();
        backs.push(actions.back());
      });
      expect(asked.map(({ signal }) => signal.aborted)).toEqual([true, false]);
      await openInAct(async () => {
        // The question that was aborted no longer decides anything.
        asked[0]?.answer.resolve(true);
        await flushMicrotasks();
        expect(screen.getByText("editor")).toBeTruthy();
        asked[1]?.answer.resolve(allow);
        expect(await Promise.all(backs)).toEqual(outcomes);
      });
      expect(screen.queryByText("away")).toBeNull();
      expect(screen.queryByText("editor")?.textContent ?? null).toBe(view);
    }
  );
});

describe("Link", () => {
  test("37. a plain click opens the link through the app", async () => {
    const harness = linkApp();
    const anchor = await renderLinkApp(harness);
    expect(anchor.getAttribute("href")).toBe("workspace:view:target");
    await openInAct(async () => {
      fireEvent.click(anchor);
      await flushMicrotasks();
    });
    expect(screen.getByText("target view")).toBeTruthy();
  });

  test("37. a modified click with a toUrl policy is left to the browser", async () => {
    const anchor = await renderLinkApp(
      linkApp({ toUrl: () => "https://example.com/target" })
    );
    expect(anchor.getAttribute("href")).toBe("https://example.com/target");
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      metaKey: true,
    });
    await actOn(() => {
      anchor.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByText("target view")).toBeNull();
  });

  test("37. a mouse prepares the link on its first pointermove, not on pointerenter", async () => {
    const harness = linkApp();
    const anchor = await renderLinkApp(harness);
    await actOn(() => fireEvent.pointerEnter(anchor, { pointerType: "mouse" }));
    expect(harness.causes).toEqual([]);
    await actOn(() => fireEvent.pointerMove(anchor, { pointerType: "mouse" }));
    expect(harness.causes).toEqual(["intent"]);
  });

  test("37. leaving, blurring or unmounting a Link cancels its prepare: the preload hook's signal aborts", async () => {
    const prepared: { readonly cause: string; readonly signal: AbortSignal }[] =
      [];
    const target = defineEntrypoint({
      preload: (_link, { cause, signal }) => {
        prepared.push({ cause, signal });
      },
    });
    const { app } = appOf(
      entrypointModules("/features/target/workspace", target as never, {
        view: TargetView,
      })
    );
    const Page = ({ linked }: { readonly linked: boolean }) => (
      <Spice.Root app={app}>
        {linked ? (
          <navigation.Link to={target.link()}>go</navigation.Link>
        ) : null}
      </Spice.Root>
    );
    const { rerender } = await renderInAct(<Page linked />);
    const anchor = screen.getByText("go");
    const aborted = () => prepared.map(({ signal }) => signal.aborted);
    const hover = async () => {
      await actOn(() =>
        fireEvent.pointerEnter(anchor, { pointerType: "mouse" })
      );
      await actOn(() =>
        fireEvent.pointerMove(anchor, { pointerType: "mouse" })
      );
    };

    await hover();
    expect(aborted()).toEqual([false]);
    await actOn(() => fireEvent.pointerLeave(anchor, { pointerType: "mouse" }));
    expect(aborted()).toEqual([true]);
    await actOn(() => fireEvent.focus(anchor));
    expect(aborted()).toEqual([true, false]);
    await actOn(() => fireEvent.blur(anchor));
    expect(aborted()).toEqual([true, true]);
    await hover();
    await actOn(() => rerender(<Page linked={false} />));
    expect(aborted()).toEqual([true, true, true]);
    expect(prepared.map(({ cause }) => cause)).toEqual([
      "intent",
      "intent",
      "intent",
    ]);
  });
});

describe("tiles", () => {
  test("an inactive Spice.Tile stays mounted, hidden, and keeps its view", async () => {
    const doc = defineEntrypoint<{ readonly id: string }>({
      params: idParams,
      tileset: true,
    });
    const { app } = appOf(
      entrypointModules("/features/doc/workspace", doc as never, {
        view: DocView as never,
      })
    );
    const links = ["a", "b"].map((id) => doc.link({ id }));
    const Tiles = ({ active }: { readonly active: string }) => (
      <>
        {links.map((link) => (
          <Spice.Tile
            active={link.params.id === active}
            key={link.params.id}
            link={link}
          />
        ))}
      </>
    );
    const { rerender } = await renderInAct(
      <Spice.Root app={app}>
        <Tiles active="a" />
      </Spice.Root>
    );
    expect(isHidden(screen.getByText("doc b"))).toBe(true);
    await actOn(() =>
      rerender(
        <Spice.Root app={app}>
          <Tiles active="b" />
        </Spice.Root>
      )
    );
    expect(isHidden(screen.getByText("doc a"))).toBe(true);
    expect(isHidden(screen.getByText("doc b"))).toBe(false);
  });
});
