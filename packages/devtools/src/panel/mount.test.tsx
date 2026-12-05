// The overlay drawer: while open it publishes its height on <html>, so the app can keep its layout clear of it.
import { afterEach, expect, test } from "bun:test";

import { act } from "@testing-library/react";

import { channelName, drawerInsetProperty } from "@/brand";
import { installDevtoolsHook, uninstallDevtoolsHook } from "@/collector/hub";
import { mountDevtoolsOverlay } from "@/panel/mount";

afterEach(uninstallDevtoolsHook);

const inset = () =>
  document.documentElement.style.getPropertyValue(drawerInsetProperty);

const drawerHeight = () =>
  document
    .querySelector(`[data-${channelName}]`)
    ?.shadowRoot?.querySelector<HTMLElement>(".sd-drawer")?.style.height ?? "";

const toggle = () =>
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        altKey: true,
        code: "KeyD",
        shiftKey: true,
      })
    );
  });

test("the open drawer publishes its height, and the closed one none", async () => {
  const hub = installDevtoolsHook();
  let overlay: ReturnType<typeof mountDevtoolsOverlay> | undefined;
  await act(() => {
    overlay = mountDevtoolsOverlay({ hub });
  });
  expect(inset()).toBe("");

  await toggle();
  expect(drawerHeight()).toMatch(/^\d+px$/u);
  expect(inset()).toBe(drawerHeight());

  await toggle();
  expect(inset()).toBe("");

  await toggle();
  await act(() => overlay?.unmount());
  expect(inset()).toBe("");
});
