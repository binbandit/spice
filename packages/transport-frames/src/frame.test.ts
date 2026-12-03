// The frame codec against the golden fixtures the Rust crate (`crates/spice-edge`) also reads.
import { describe, expect, test } from "bun:test";

import { framesOf, messageOf, parseFrame } from "@/frame";
import { throughJson } from "@/testing/json";

interface FrameFixtures {
  readonly valid: readonly {
    readonly name: string;
    readonly json: unknown;
    readonly canonical?: unknown;
    readonly payload?: "absent";
  }[];
  readonly invalid: readonly {
    readonly name: string;
    readonly json: unknown;
  }[];
  readonly batches: readonly {
    readonly name: string;
    readonly json: unknown;
    readonly frames: number;
  }[];
}

const fixtures: FrameFixtures = await Bun.file(
  new URL("../fixtures/frames.json", import.meta.url)
).json();

describe("golden frames", () => {
  for (const fixture of fixtures.valid) {
    test(`reads: ${fixture.name}`, () => {
      const frame = parseFrame(fixture.json);
      expect(frame).not.toBeNull();
      // Through JSON, as a link would carry it back.
      expect(throughJson(frame)).toEqual(fixture.canonical ?? fixture.json);
      if (fixture.payload === "absent") {
        expect(frame).toHaveProperty("p", undefined);
      }
    });
  }

  for (const fixture of fixtures.invalid) {
    test(`drops: ${fixture.name}`, () => {
      expect(parseFrame(fixture.json)).toBeNull();
    });
  }

  for (const fixture of fixtures.batches) {
    test(`batches: ${fixture.name}`, () => {
      expect(framesOf(fixture.json)).toHaveLength(fixture.frames);
    });
  }
});

test("a lone frame is sent bare and several as a batch", () => {
  const call = { ch: "c", id: 1, k: "call", p: null } as const;
  expect(messageOf([call])).toBe(call);
  expect(messageOf([call, call])).toEqual([call, call]);
});
