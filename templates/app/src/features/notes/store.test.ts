import { expect, test } from "bun:test";

import { notes } from "@/features/notes/store";
import { memoryStores } from "@/test/memory-app";

const titlesOf = (
  snapshot: ReturnType<ReturnType<typeof setup>["list"]["snapshots"]["get"]>
) =>
  snapshot.status === "ready" ? snapshot.value.map((note) => note.title) : [];

const setup = () => memoryStores().get(notes);

test("the list loads its notes", async () => {
  const handle = setup();
  await handle.list.load();
  expect(titlesOf(handle.list.snapshots.get())).toEqual([
    "Welcome to Spice",
    "Ideas",
  ]);
});

test("while the list is observed, a created note appears in it", async () => {
  const handle = setup();
  const stop = handle.list.snapshots.subscribe(() => {});
  await handle.list.load();
  await handle.create("Groceries");
  // The push refreshes the list quietly; wait for that read to settle.
  await handle.list.load();
  await Promise.resolve();
  expect(titlesOf(handle.list.snapshots.get())[0]).toBe("Groceries");
  stop();
});

test("an observed note takes the saved version from the backend's push", async () => {
  const handle = setup();
  const note = handle.note("ideas");
  const stop = note.snapshots.subscribe(() => {});
  await note.load();
  await handle.save("ideas", { title: "Better ideas" });
  await Promise.resolve();
  const snapshot = note.snapshots.get();
  expect(snapshot.status === "ready" && snapshot.value.title).toBe(
    "Better ideas"
  );
  stop();
});
