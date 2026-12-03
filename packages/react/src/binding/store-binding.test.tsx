// Type flow into components: a declaration, a resource and a family member read with the types `create` built.
import { expect, expectTypeOf, test } from "bun:test";

import {
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} from "@dune/core";
import type { Settled, Store, StoreFamily } from "@dune/core";
import { act, render, screen } from "@testing-library/react";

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
