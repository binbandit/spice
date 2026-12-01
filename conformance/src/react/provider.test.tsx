// StoresProvider, useStoreHandle and declaration sources (spec 2.2, 3.4).

import { describe, expect, test } from "bun:test";

import { screen } from "@testing-library/react";
import { createRef, useLayoutEffect } from "react";

import { ErrorBoundary, muteConsoleError } from "@/support/error-boundary";
import { impl } from "@/support/harness";
import { actOn, renderInAct } from "@/support/render";

const { createStore, createStores, declareStore } = impl.core;
const {
  StoresProvider,
  StoresProviderMissingError,
  useStoreHandle,
  useStoreValue,
} = impl.react;

const counter = declareStore({
  create: ({ name }) => {
    const value = createStore(0, { name });
    return { increment: () => value.update((count) => count + 1), value };
  },
  dependencies: [],
  name: "counter",
});

const UnprovidedCounter = () => <span>{useStoreValue(counter)}</span>;

describe("StoresProvider", () => {
  test("useStoreHandle returns the created object and useStoreValue reads a declaration through the registry", async () => {
    const stores = createStores([counter], {});
    const seen: { handle?: unknown } = {};
    const Counter = () => {
      const handle = useStoreHandle(counter);
      useLayoutEffect(() => {
        seen.handle = handle;
      });
      return <span>count {useStoreValue(counter)}</span>;
    };
    await renderInAct(
      <StoresProvider stores={stores}>
        <Counter />
      </StoresProvider>
    );
    expect(seen.handle).toBe(stores.get(counter));
    await actOn(() => {
      stores.get(counter).increment();
    });
    expect(screen.getByText("count 1")).toBeTruthy();
  });

  test("a declaration read outside a StoresProvider throws StoresProviderMissingError", async () => {
    const restore = muteConsoleError();
    const boundary = createRef<ErrorBoundary>();
    try {
      await renderInAct(
        <ErrorBoundary ref={boundary}>
          <UnprovidedCounter />
        </ErrorBoundary>
      );
    } finally {
      restore();
    }
    expect(
      screen.getByText(
        'caught: store "counter" was read outside a <StoresProvider>'
      )
    ).toBeTruthy();
    const caught = boundary.current?.state.error;
    expect(caught).toBeInstanceOf(StoresProviderMissingError);
    expect(caught?.name).toBe("StoresProviderMissingError");
  });
});
