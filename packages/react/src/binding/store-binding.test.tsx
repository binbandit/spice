// Type flow into components: a declaration, a resource and a family member read with the types `create` built.
import { expect, expectTypeOf, spyOn, test } from "bun:test";

import { act, render, screen } from "@testing-library/react";
import {
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} from "@usespice/core";
import type { Settled, Store, StoreFamily } from "@usespice/core";
import { Suspense } from "react";

import { useMemberValue } from "@/binding/member-binding";
import { useStoreValue } from "@/binding/store-binding";
import { StoresProvider, useStoreHandle } from "@/stores-provider";

interface Profile {
  readonly id: number;
  readonly label: string;
}

const profiles = declareStore({
  create: ({ name }) => ({
    members: createStore(
      storeFamily<number, Store<Profile>>({
        create: ({ key }) =>
          createStore(
            { id: key, label: `profile ${key}` },
            { name: `${name}:${key}` }
          ),
      }),
      { name: `${name}.members` }
    ),
    selected: createStore(1, { name: `${name}.selected` }),
    value: createStore<readonly number[]>([1], { name }),
  }),
  dependencies: [],
  name: "profiles",
});

const settledDoc = createResourceStore({
  name: "doc",
  read: () => Promise.resolve("# doc"),
});

test("hooks read declarations, members and resources with the types create built", async () => {
  await settledDoc.load();
  const stores = createStores([profiles], {});
  memberOf(stores.get(profiles).members, 1);
  const Probe = () => {
    const handle = useStoreHandle(profiles);
    expectTypeOf(handle.members).toEqualTypeOf<
      Store<StoreFamily<number, Store<Profile>>>
    >();
    const ids = useStoreValue(profiles);
    expectTypeOf(ids).toEqualTypeOf<readonly number[]>();
    const selected = useStoreValue(handle.selected, (id) => id + 1);
    expectTypeOf(selected).toEqualTypeOf<number>();
    const label = useMemberValue(handle.members, 1, (profile) => profile.label);
    expectTypeOf(label).toEqualTypeOf<string | null>();
    // @ts-expect-error the family is keyed by number
    useMemberValue(handle.members, "1");
    const doc = useStoreValue(settledDoc);
    expectTypeOf(doc).toEqualTypeOf<Settled<string>>();
    return <span>{`${ids.join(",")} ${selected} ${label} ${doc.status}`}</span>;
  };
  await act(async () => {
    render(
      <StoresProvider stores={stores}>
        <Probe />
      </StoresProvider>
    );
    await Promise.resolve();
  });
  expect(screen.getByText("1 2 profile 1 ready")).toBeTruthy();
});

const settleAll = async (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  await promise;
};

test("a reader that suspended on its first load resumes without React's conditional-use warning", async () => {
  const errors: string[] = [];
  const spy = spyOn(console, "error").mockImplementation(
    (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    }
  );
  const reads: ReturnType<typeof Promise.withResolvers<string>>[] = [];
  const doc = createResourceStore<string>({
    read: () => {
      const read = Promise.withResolvers<string>();
      reads.push(read);
      return read.promise;
    },
  });
  const View = () => {
    const snapshot = useStoreValue(doc);
    return (
      <span>
        {snapshot.status === "ready" ? snapshot.value : snapshot.status}
      </span>
    );
  };
  try {
    await act(async () => {
      render(
        <Suspense fallback={<span>waiting</span>}>
          <View />
        </Suspense>
      );
      await settleAll();
    });
    await act(async () => {
      reads[0]?.resolve("one");
      await settleAll();
    });
    await act(async () => {
      void doc.refresh();
      await settleAll();
    });
    await act(async () => {
      reads[1]?.resolve("two");
      await settleAll();
    });
  } finally {
    spy.mockRestore();
  }
  expect(screen.getByText("two")).toBeTruthy();
  expect(errors.filter((error) => error.includes("use()"))).toEqual([]);
});

test("a handle whose value is a resource store reads as the resource's settled snapshot", async () => {
  await settledDoc.load();
  const handle = { value: settledDoc };
  const Probe = () => {
    const doc = useStoreValue(handle);
    expectTypeOf(doc).toEqualTypeOf<Settled<string>>();
    const status = useStoreValue(handle, (snapshot) => snapshot.status);
    expectTypeOf(status).toEqualTypeOf<Settled<string>["status"]>();
    return <span>{`handle ${status}`}</span>;
  };
  await act(async () => {
    render(<Probe />);
    await Promise.resolve();
  });
  expect(screen.getByText("handle ready")).toBeTruthy();
});
