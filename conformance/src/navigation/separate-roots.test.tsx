import { expect, test } from "bun:test";

import { fireEvent, within } from "@testing-library/react";
import { type } from "arktype";
import { useEffect, useState } from "react";

import type {
  HistoryRecord,
  NavigationRuntime,
  ViewProps,
} from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { entrypoint, paramsSchema } from "@/support/catalog";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";

const { Spice, createSpiceApp, useNavigationRuntime } = navigation;

test("roots sharing declarations restore, keep component state, navigate and unmount independently", async () => {
  const live = new Set<NavigationRuntime>();
  const View = ({ params }: ViewProps<{ readonly id: string }, undefined>) => {
    const runtime = useNavigationRuntime();
    const [count, setCount] = useState(0);
    useEffect(() => {
      live.add(runtime);
      return () => {
        live.delete(runtime);
      };
    }, [runtime]);
    return (
      <button type="button" onClick={() => setCount(count + 1)}>
        {params.id} {count}
      </button>
    );
  };
  const doc = entrypoint<{ readonly id: string }>(
    "/features/doc/workspace",
    {
      params: paramsSchema(type({ id: "string" })),
    },
    { view: View }
  );
  const openWindow = async (id: string) => {
    const saves: HistoryRecord[] = [];
    const app = createSpiceApp(doc.modules, {
      navigation: {
        facts: impl.core.createStore({}),
        history: {
          load: () =>
            Promise.resolve({
              entries: [
                { key: "history-1", workspace: doc.declaration.link({ id }) },
              ],
              index: 0,
            }),
          save: (record) => saves.push(record),
        },
        onEntrypointError: ({ error }) => {
          throw error;
        },
      },
    });
    await flushMicrotasks();
    const root = await renderInAct(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    return {
      runtime: app.runtime,
      actions: app.runtime.actions,
      saves,
      screen: within(root.container),
      close: root.unmount,
    };
  };
  const left = await openWindow("left");
  const right = await openWindow("right");
  expect(left.screen.getByText("left 0")).toBeTruthy();
  const rightSaves = right.saves.length;
  const rightState = right.runtime.navigation.get();
  await actOn(() => left.actions.open(doc.declaration.link({ id: "right" })));
  await actOn(() => fireEvent.click(left.screen.getByText("right 0")));
  expect(left.screen.getByText("right 1")).toBeTruthy();
  expect(right.screen.getByText("right 0")).toBeTruthy();
  expect(right.saves).toHaveLength(rightSaves);
  expect(right.runtime.navigation.get()).toBe(rightState);
  await actOn(() => left.actions.back());
  expect(left.screen.getByText("left 0")).toBeTruthy();
  expect(live.size).toBe(2);
  left.close();
  expect(live.has(left.runtime)).toBe(false);
  expect(live.has(right.runtime)).toBe(true);
  const leftSaves = left.saves.length;
  await actOn(() => right.actions.open(doc.declaration.link({ id: "next" })));
  expect(right.screen.getByText("next 0")).toBeTruthy();
  expect(right.saves.length).toBeGreaterThan(rightSaves);
  expect(left.saves).toHaveLength(leftSaves);
  right.close();
  expect(live.size).toBe(0);
});
