// The resource phase machine on its own: which steps supersede, and which settles free a phase.
import { expect, test } from "bun:test";

import { advance } from "@/store/resource/phase";
import type { Phase } from "@/store/resource/phase";

const done = Promise.resolve(undefined);
const idle: Phase = { kind: "idle", ticket: 0 };

test("a read keeps the ticket; a write or a supersede moves it", () => {
  const reading = advance(idle, {
    controller: new AbortController(),
    done,
    kind: "read",
  });
  expect([reading.kind, reading.ticket]).toEqual(["reading", 0]);
  expect(advance(reading, { kind: "write" })).toEqual({
    kind: "writing",
    ticket: 1,
  });
  expect(advance(reading, { kind: "supersede" })).toEqual({
    kind: "idle",
    ticket: 1,
  });
});

test("a settle frees only the phase its operation entered", () => {
  const writing = advance(idle, { kind: "write" });
  const readingDuringWrite = advance(writing, {
    controller: new AbortController(),
    done,
    kind: "read",
  });
  expect(advance(readingDuringWrite, { kind: "finish", phase: writing })).toBe(
    readingDuringWrite
  );
  expect(
    advance(readingDuringWrite, { kind: "finish", phase: readingDuringWrite })
  ).toEqual({
    kind: "idle",
    ticket: 1,
  });
});

test("nothing leaves disposed", () => {
  const disposed = advance(idle, { kind: "dispose" });
  for (const step of [
    { kind: "write" },
    { kind: "supersede" },
    { kind: "dispose" },
  ] as const) {
    expect(advance(disposed, step)).toBe(disposed);
  }
});
