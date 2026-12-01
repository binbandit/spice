// useMemberValue: family member reads from React (spec 2.6, 2.7 member-binding, 4.5 test 32).

import { describe, expect, test } from "bun:test";

import { screen } from "@testing-library/react";
import { Suspense } from "react";

import type { Store, StoreFamily } from "@/impl/types";
import { deferred, flushMicrotasks } from "@/support/async";
import type { Deferred } from "@/support/async";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";
import { actOn, renderInAct } from "@/support/render";

const {
  createDerivedStore,
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} = impl.core;
const { StoresProvider, useMemberValue } = impl.react;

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
