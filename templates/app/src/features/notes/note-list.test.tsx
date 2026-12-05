import { expect, test } from "bun:test";

import { act, render, screen } from "@testing-library/react";

import { createApp } from "@/app/app";
import { Root } from "@/app/root";
import { memoryBackend, memoryStorage } from "@/test/memory-app";

test("the app shows the notes from the backend in the sidebar", async () => {
  const app = createApp({
    ports: { notes: memoryBackend(), storage: memoryStorage() },
  });
  // React retries a suspended boundary only inside an awaited act.
  await act(async () => {
    render(<Root app={app} />);
    await Promise.resolve();
  });
  expect(await screen.findByText("Welcome to Spice")).toBeDefined();
  expect(screen.getByText("No note open")).toBeDefined();
});
