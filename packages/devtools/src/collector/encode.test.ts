// The value encoder: what JSON cannot say becomes a tagged node, and a value can never forge a tag.
import { expect, test } from "bun:test";

import { encodeValue } from "@/collector/encode";

class Point {
  x = 1;
}

const greet = () => "hi";

test("non-JSON values become tagged nodes", () => {
  const value = {
    big: 10n,
    date: new Date("2026-12-03T00:00:00Z"),
    fn: greet,
    nan: Number.NaN,
    point: new Point(),
    undef: undefined,
  };
  expect(encodeValue(value)).toEqual({
    truncated: false,
    value: {
      big: { "~orni": "bigint", text: "10" },
      date: { "~orni": "date", iso: "2026-12-03T00:00:00.000Z" },
      fn: { "~orni": "function", name: "greet" },
      nan: { "~orni": "number", text: "NaN" },
      point: { "~orni": "instance", class: "Point", fields: { x: 1 } },
      undef: { "~orni": "undefined" },
    },
  });
});

test("cycles, throwing getters and forged tags are reported in place", () => {
  const loop: Record<string, unknown> = { name: "loop" };
  loop.self = loop;
  const getter = {
    get broken() {
      throw new Error("nope");
    },
  };
  expect(
    encodeValue({ getter, loop, forged: { "~orni": "date" } }).value
  ).toEqual({
    forged: { "~orni": "object", fields: { "~orni": "date" } },
    getter: { broken: { "~orni": "unreadable", error: "Error: nope" } },
    loop: { name: "loop", self: { "~orni": "cycle", path: "$.loop" } },
  });
});

test("the budget cuts lists and objects, and says how much is missing", () => {
  const { truncated, value } = encodeValue(
    { list: Array.from({ length: 100 }, (_, index) => index), text: "x" },
    { budget: 200 }
  );
  expect(truncated).toBe(true);
  expect(value).toEqual({
    "~orni": "object",
    fields: {
      list: [0, 1, 2, 3, 4, 5, { "~orni": "truncated", omitted: 94 }],
    },
    omitted: 1,
  });
});

test("a string longer than what is left keeps its head and its length", () => {
  const { value } = encodeValue("y".repeat(1000), { budget: 100 });
  expect(value).toEqual({
    "~orni": "truncated",
    head: "y".repeat(84),
    length: 1000,
  });
});

test("deep values stop at the depth limit instead of overflowing the stack", () => {
  let deep: unknown = "bottom";
  for (let level = 0; level < 10_000; level += 1) {
    deep = [deep];
  }
  const { truncated } = encodeValue(deep);
  expect(truncated).toBe(true);
});
