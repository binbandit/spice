import { expect, test } from "bun:test";

import { act, fireEvent, render, screen } from "@testing-library/react";

import { createApp } from "@/app/app";
import { Root } from "@/app/root";
import noteEntry from "@/features/notes/workspace/entrypoint";
import { memoryBackend, memoryStorage } from "@/test/memory-app";

test("a link to a note that is not there says so, and leads back to the list", async () => {
  const app = createApp({
    ports: { notes: memoryBackend(), storage: memoryStorage() },
  });
  // React retries a suspended boundary only inside an awaited act.
  await act(async () => {
    render(<Root app={app} />);
    await app.runtime.actions.open(noteEntry.link({ id: "gone" }));
  });
  expect(await screen.findByText("Note not found.")).toBeDefined();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Back to notes" }));
    await Promise.resolve();
  });
  expect(await screen.findByText("No note open")).toBeDefined();
});
