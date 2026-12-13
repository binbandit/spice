// Family member reads from React, with and without Suspense.

import { describe, expect, test } from "bun:test";

import { screen } from "@testing-library/react";
import { Suspense, createRef, useLayoutEffect } from "react";

import type {
  ResourceSnapshot,
  ResourceStore,
  Store,
  StoreFamily,
} from "@/impl/types";
import { deferred, flushMicrotasks } from "@/support/async";
import type { Deferred } from "@/support/async";
import { ErrorBoundary, muteConsoleError } from "@/support/error-boundary";
import { Gate } from "@/support/gate";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";
import { actOn, renderInAct } from "@/support/render";

const {
  ClassifiedFailure,
  createDerivedStore,
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} = impl.core;
const { StoresProvider, useMemberSnapshot, useMemberValue } = impl.react;

const labels = (
  log: string[] = []
): Store<StoreFamily<string, Store<string>>> =>
  createStore(
    storeFamily<string, Store<string>>({
      create: ({ text }) =>
        createStore(`label ${text}`, { name: `labels:${text}` }),
      onObserved: ({ text }) => {
        log.push(`observed:${text}`);
        return () => log.push(`cleanup:${text}`);
      },
    }),
    { name: "labels" }
  );

describe("useMemberValue", () => {
  test("32. an absent key is created during render; the parent republishes as a transition and the member's value shows", async () => {
    const family = labels();
    const { commits } = recordCommits(family);
    const Reader = () => <span>{useMemberValue(family, "a")}</span>;
    await renderInAct(<Reader />);
    expect(screen.getByText("label a")).toBeTruthy();
    expect(family.get().has("a")).toBe(true);
    expect(commits.map((commit) => commit.kind)).toEqual(["transition"]);
  });

  test("an absent key under a read-only parent gives null until the member exists", async () => {
    const family = labels();
    const readOnly = createDerivedStore({
      name: "labels.view",
      read: (get) => get(family),
    });
    const Reader = () => <span>{useMemberValue(readOnly, "b") ?? "none"}</span>;
    await renderInAct(<Reader />);
    expect(screen.getByText("none")).toBeTruthy();
    expect(family.get().has("b")).toBe(false);
    await actOn(() => {
      memberOf(family, "b");
    });
    expect(screen.getByText("label b")).toBeTruthy();
  });

  test("member writes re-render through the selector", async () => {
    const family = labels();
    const member = memberOf(family, "a");
    const Reader = () => (
      <span>
        {useMemberValue(family, "a", (label: string) => label.length)}
      </span>
    );
    await renderInAct(<Reader />);
    expect(screen.getByText("7")).toBeTruthy();
    await actOn(() => {
      member.set("longer label");
    });
    expect(screen.getByText("12")).toBeTruthy();
  });

  test("a mounted member is observed through the family; unmounting releases it a microtask later", async () => {
    const log: string[] = [];
    const family = labels(log);
    const Reader = () => <span>{useMemberValue(family, "a")}</span>;
    const { unmount } = await renderInAct(<Reader />);
    expect(log).toEqual(["observed:a"]);
    unmount();
    await flushMicrotasks();
    expect(log).toEqual(["observed:a", "cleanup:a"]);
  });

  test("changing the key moves the binding to the other member", async () => {
    const family = labels();
    const Reader = ({ id }: { readonly id: string }) => (
      <span>{useMemberValue(family, id)}</span>
    );
    const { rerender } = await renderInAct(<Reader id="a" />);
    await actOn(() => {
      rerender(<Reader id="b" />);
    });
    expect(screen.getByText("label b")).toBeTruthy();
  });

  test("a declaration whose store holds a family resolves through StoresProvider", async () => {
    const declaration = declareStore({
      create: () => labels(),
      dependencies: [],
      name: "labels",
    });
    const stores = createStores([declaration], {});
    const Reader = () => <span>{useMemberValue(declaration, "x")}</span>;
    await renderInAct(
      <StoresProvider stores={stores}>
        <Reader />
      </StoresProvider>
    );
    expect(screen.getByText("label x")).toBeTruthy();
  });

  test("a resource member suspends on its first load and then reads as its settled snapshot", async () => {
    const reads: Deferred<string | null>[] = [];
    const docs = createStore(
      storeFamily({
        create: ({ text }) =>
          createResourceStore<string>({
            name: `docs:${text}`,
            read: () => {
              const read = deferred<string | null>();
              reads.push(read);
              return read.promise;
            },
          }),
      }),
      { name: "docs" }
    );
    const Reader = () => {
      const snapshot = useMemberValue(docs, "readme");
      return (
        <span>
          {snapshot?.status === "ready" ? snapshot.value : "not ready"}
        </span>
      );
    };
    await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <Reader />
      </Suspense>
    );
    expect(screen.getByText("fallback")).toBeTruthy();
    await actOn(() => {
      reads[0]?.resolve("# readme");
    });
    expect(screen.getByText("# readme")).toBeTruthy();
  });
});

const documents = (reads: Deferred<string | null>[] = []) =>
  createStore(
    storeFamily<string, ResourceStore<string>>({
      create: ({ text }) =>
        createResourceStore<string>({
          name: `docs:${text}`,
          read: () => {
            const read = deferred<string | null>();
            reads.push(read);
            return read.promise;
          },
          unavailableCodes: ["signed-out"],
        }),
    }),
    { name: "docs" }
  );

const DocumentReader = ({
  docs,
  id,
}: {
  readonly docs: ReturnType<typeof documents>;
  readonly id: string;
}) => {
  const snapshot = useMemberSnapshot(docs, id);
  return (
    <span>
      {snapshot?.status === "ready" ? snapshot.value : snapshot?.status}
    </span>
  );
};

describe("useMemberSnapshot", () => {
  test("reads every snapshot without starting a load or suspending", async () => {
    const reads: Deferred<string | null>[] = [];
    const docs = documents(reads);
    const seen: (ResourceSnapshot<string> | null)[] = [];
    const Reader = () => {
      const snapshot = useMemberSnapshot(docs, "readme");
      useLayoutEffect(() => {
        seen.push(snapshot);
      }, [snapshot]);
      return <span>{snapshot?.status}</span>;
    };
    const { container } = await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <Reader />
      </Suspense>
    );
    expect(container.textContent).toBe("loading");
    expect(reads).toHaveLength(0);
    expect(docs.get().has("readme")).toBe(true);
    const doc = memberOf(docs, "readme");
    await actOn(() => doc.ingest("one"));
    await actOn(() => {
      void doc.refresh();
    });
    expect(container.textContent).toBe("loading");
    await actOn(() =>
      reads[0]?.reject(new ClassifiedFailure({ code: "offline" }))
    );
    await actOn(() => doc.ingest(null));
    await actOn(() => {
      void doc.refresh();
    });
    await actOn(() =>
      reads[1]?.reject(new ClassifiedFailure({ code: "signed-out" }))
    );
    expect(seen).toEqual([
      { status: "loading" },
      { status: "ready", value: "one" },
      { status: "loading", previous: "one" },
      { status: "failed", failure: { code: "offline" }, previous: "one" },
      { status: "empty" },
      { status: "unavailable", reason: "signed-out" },
    ]);
    expect(container.textContent).toBe("unavailable");
  });

  test("a declared family of resource handles supports a selector and custom equality", async () => {
    const declaration = declareStore({
      create: ({ name }) => ({
        value: createStore(
          storeFamily<number, { value: ResourceStore<string> }>({
            create: () => ({
              value: createResourceStore({
                read: () => Promise.resolve("doc"),
              }),
            }),
          }),
          { name }
        ),
      }),
      dependencies: [],
      name: "docs",
    });
    const stores = createStores([declaration], {});
    const doc = memberOf(stores.get(declaration).value, 1).value;
    const commits: string[] = [];
    const Reader = () => {
      const title = useMemberSnapshot(
        declaration,
        1,
        (snapshot) =>
          snapshot.status === "ready" ? snapshot.value : snapshot.status,
        (a, b) => a.toLowerCase() === b.toLowerCase()
      );
      useLayoutEffect(() => {
        commits.push(title ?? "absent");
      });
      return <span>{title}</span>;
    };
    await renderInAct(
      <StoresProvider stores={stores}>
        <Reader />
      </StoresProvider>
    );
    await actOn(() => doc.ingest("Title"));
    await actOn(() => doc.ingest("TITLE"));
    expect(commits).toEqual(["loading", "Title"]);
    await actOn(() => doc.ingest("Updated"));
    expect(screen.getByText("Updated")).toBeTruthy();
  });

  test("switches subscriptions with the key, including changes while hidden", async () => {
    const docs = documents();
    const a = memberOf(docs, "a");
    const b = memberOf(docs, "b");
    a.ingest("first");
    b.ingest("second");
    const view = (mode: "visible" | "hidden", id: string) => (
      <Gate mode={mode}>
        <DocumentReader docs={docs} id={id} />
      </Gate>
    );
    const { rerender } = await renderInAct(view("visible", "a"));
    expect(screen.getByText("first")).toBeTruthy();
    await actOn(() => rerender(view("visible", "b")));
    await actOn(() => a.ingest("changed"));
    expect(screen.getByText("second")).toBeTruthy();
    await actOn(() => rerender(view("hidden", "b")));
    await actOn(() => rerender(view("hidden", "a")));
    await actOn(() => a.ingest("hidden change"));
    await actOn(() => rerender(view("visible", "a")));
    expect(screen.getByText("hidden change")).toBeTruthy();
    await actOn(() => a.ingest("visible change"));
    expect(screen.getByText("visible change")).toBeTruthy();
  });

  test("a read-only family returns null until the resource exists", async () => {
    const docs = documents();
    const readOnly = createDerivedStore({
      name: "view",
      read: (get) => get(docs),
    });
    const Reader = () => (
      <span>
        {useMemberSnapshot(readOnly, "a", (snapshot) => snapshot.status) ??
          "absent"}
      </span>
    );
    await renderInAct(<Reader />);
    expect(screen.getByText("absent")).toBeTruthy();
    expect(docs.get().has("a")).toBe(false);
    await actOn(() => {
      memberOf(docs, "a");
    });
    expect(screen.getByText("loading")).toBeTruthy();
  });

  test("a plain member reports a TypeError identifying the resource requirement", async () => {
    const family = labels();
    const Reader = () => {
      // @ts-expect-error plain stores are rejected both by the overloads and at runtime
      useMemberSnapshot(family, "a");
      return null;
    };
    const boundary = createRef<ErrorBoundary>();
    const restore = muteConsoleError();
    try {
      await renderInAct(
        <ErrorBoundary ref={boundary}>
          <Reader />
        </ErrorBoundary>
      );
    } finally {
      restore();
    }
    const error = boundary.current?.state.error;
    expect(error).toBeInstanceOf(TypeError);
    expect(error?.message).toContain("resource");
  });
});
