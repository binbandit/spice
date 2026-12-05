import { describe, expect, test } from "bun:test";

import { EdgeCallFailure } from "@usespice/rpc";

import { NOTE_NOT_FOUND } from "@/edges/notes";
import { memoryBackend } from "@/test/memory-app";

describe("notes edge", () => {
  test("lists notes newest first", async () => {
    const notes = memoryBackend();
    const created = await notes.create({ title: "Groceries" });
    const list = await notes.list();
    expect(list[0]?.id).toBe(created.id);
  });

  test("updating a missing note fails with the notes code", async () => {
    const notes = memoryBackend();
    const failure = await notes
      .update({ id: "missing", title: "x" })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EdgeCallFailure);
    expect(failure instanceof EdgeCallFailure && failure.code).toBe(
      NOTE_NOT_FOUND
    );
  });

  test("arguments are validated on the server", async () => {
    const notes = memoryBackend();
    // A caller that bypasses the types still cannot send a bad title.
    const create = notes.create as (args: unknown) => Promise<unknown>;
    const failure = await create({ title: 7 }).catch((error: unknown) => error);
    expect(failure instanceof EdgeCallFailure && failure.code).toBe(
      "edge/invalid-args"
    );
  });
});
