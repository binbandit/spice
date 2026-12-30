// contentEquals: the structural equality Spice exports for selectors and derived stores.
import { describe, expect, test } from "bun:test";

import { impl } from "@/support/harness";

const { contentEquals } = impl.core;

/** Nodes that each point at the next, the last one back at the first. */
const ring = (values: readonly number[]) => {
  const nodes = values.map((value) => ({ next: {}, value }));
  for (const [index, node] of nodes.entries()) {
    node.next = nodes[(index + 1) % nodes.length] ?? node;
  }
  return nodes[0];
};

/** 40 arrays, each holding the next one `width` times, around `leaf`. */
const layered = (width: number, leaf: unknown): unknown => {
  let value = leaf;
  for (let level = 0; level < 40; level += 1) {
    value = Array<unknown>(width).fill(value);
  }
  return value;
};

/** 100 rows that share `record`. */
const inRows = (record: unknown): unknown =>
  Array.from({ length: 100 }, (_, id) => ({ id, record }));

/** A node that holds `record` and itself. */
const inCycle = (record: unknown): unknown => {
  const node: Record<string, unknown> = { record };
  node.self = node;
  return node;
};

/** A long list with one row marked read. */
const longList = (readId: number) =>
  Array.from({ length: 60_000 }, (_, id) => ({
    id,
    meta: { read: id === readId },
  }));

describe("contentEquals", () => {
  test("compares arrays and plain objects by content, recursively", () => {
    expect(contentEquals({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(
      true
    );
    expect(contentEquals({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(contentEquals({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(
      contentEquals(Object.assign(Object.create(null), { a: 1 }), { a: 1 })
    ).toBe(true);
  });

  test("uses Object.is for leaves", () => {
    expect(contentEquals([Number.NaN], [Number.NaN])).toBe(true);
    expect(contentEquals([0], [-0])).toBe(false);
  });

  test("a hole reads as undefined in either direction, never as a wildcard", () => {
    const hole = Array<unknown>(1);
    expect(contentEquals(hole, [undefined])).toBe(true);
    expect(contentEquals([undefined], hole)).toBe(true);
    for (const value of [1, Number.NaN, 0, -0]) {
      expect(contentEquals(hole, [value])).toBe(false);
      expect(contentEquals([value], hole)).toBe(false);
    }
  });

  test("cyclic sparse arrays compare every index after revisiting the cycle", () => {
    const left = Array<unknown>(3);
    const right = Array<unknown>(3);
    left[0] = left;
    right[0] = right;
    left[2] = Number.NaN;
    right[2] = Number.NaN;
    expect(contentEquals(left, right)).toBe(true);
    right[1] = 1;
    expect(contentEquals(left, right)).toBe(false);
    expect(contentEquals(right, left)).toBe(false);
  });

  test("compares Map values by content and Map keys by identity", () => {
    const key = { id: 1 };
    expect(
      contentEquals(new Map([[key, { v: 1 }]]), new Map([[key, { v: 1 }]]))
    ).toBe(true);
    expect(
      contentEquals(new Map([[{ id: 1 }, 1]]), new Map([[{ id: 1 }, 1]]))
    ).toBe(false);
  });

  test("compares Set members by identity", () => {
    const member = { id: 1 };
    expect(contentEquals(new Set([member, 2]), new Set([2, member]))).toBe(
      true
    );
    expect(contentEquals(new Set([{ id: 1 }]), new Set([{ id: 1 }]))).toBe(
      false
    );
  });

  test("treats class instances, dates and arrays-versus-objects as unequal unless identical", () => {
    expect(contentEquals(new Date(0), new Date(0))).toBe(false);
    expect(contentEquals([1], { 0: 1 })).toBe(false);
    const date = new Date(0);
    expect(contentEquals({ date }, { date })).toBe(true);
  });

  test("terminates on cycles", () => {
    const a: { self?: unknown; n: number } = { n: 1 };
    a.self = a;
    const b: { self?: unknown; n: number } = { n: 1 };
    b.self = b;
    expect(contentEquals(a, b)).toBe(true);
  });

  test("a cycle equals the same cycle unrolled, and differs when any lap would", () => {
    expect(contentEquals(ring([1, 2]), ring([1, 2, 1, 2, 1, 2]))).toBe(true);
    expect(contentEquals(ring([1, 1]), ring([1, 1, 1]))).toBe(true);
    expect(contentEquals(ring([1, 2]), ring([1, 2, 1]))).toBe(false);
    const long = Array.from({ length: 5000 }, (_, index) => index);
    expect(contentEquals(ring(long), ring(long))).toBe(true);
    expect(contentEquals(ring(long), ring([...long.slice(0, -1), -1]))).toBe(
      false
    );
  });

  test("compares values nested deeper than the call stack", () => {
    const wrappers: ((inner: unknown) => unknown)[] = [
      (inner) => [inner],
      (inner) => ({ inner }),
      (inner) => new Map([["inner", inner]]),
    ];
    for (const wrap of wrappers) {
      const nested = (leaf: number) => {
        let value: unknown = leaf;
        for (let level = 0; level < 100_000; level += 1) {
          value = wrap(value);
        }
        return value;
      };
      expect(contentEquals(nested(1), nested(1))).toBe(true);
      expect(contentEquals(nested(1), nested(2))).toBe(false);
    }
  });

  // Walking every path through these would take 2 ** 40 or 10 ** 40 steps.
  test("compares a node reached along many paths without walking every path", () => {
    for (const width of [2, 10]) {
      const graph = layered(width, { leaf: 1 });
      expect(contentEquals(graph, structuredClone(graph))).toBe(true);
      expect(contentEquals(graph, layered(width, { leaf: 2 }))).toBe(false);
    }
  });

  test("reads a record once, however many paths or laps of a cycle lead to it", () => {
    const reads = [0, 0];
    for (const [shape, around] of [inRows, inCycle].entries()) {
      const counted = {
        get value() {
          reads[shape] = (reads[shape] ?? 0) + 1;
          return 1;
        },
      };
      expect(contentEquals(around(counted), around({ value: 1 }))).toBe(true);
    }
    expect(reads).toEqual([1, 1]);
  });

  // Comparing the members on even a few thousand of the paths would outlast the test's timeout many times over.
  test("compares a large Set reached along many paths without comparing it on each", () => {
    const members = Array.from({ length: 300_000 }, (_, index) => index);
    const graph = layered(2, new Set(members));
    expect(contentEquals(graph, layered(2, new Set(members)))).toBe(true);
    expect(contentEquals(graph, layered(2, new Set([...members, -1])))).toBe(
      false
    );
  });

  test("stops at the first row that differs, without reading the rest of the list", () => {
    let reads = 0;
    const rows = Array.from({ length: 100 }, (_, id) => ({ id }));
    const counted = new Proxy(rows, {
      get: (target, key, receiver): unknown => {
        reads += key === "length" ? 0 : 1;
        return Reflect.get(target, key, receiver);
      },
    });
    expect(contentEquals(counted, rows.with(0, { id: -1 }))).toBe(false);
    expect(reads).toBe(1);

    // A difference in shape is visible before descending, even deep in a tree.
    reads = 0;
    let left: unknown = [[], counted];
    let right: unknown = [[1], rows];
    for (let i = 0; i < 63; i += 1) {
      left = [left];
      right = [right];
    }
    expect(contentEquals(left, right)).toBe(false);
    expect(reads).toBe(0);
  });

  test("finds a difference anywhere in a long list", () => {
    expect(contentEquals(longList(-1), longList(-1))).toBe(true);
    for (const changed of [0, 30_000, 59_999]) {
      expect(contentEquals(longList(-1), longList(changed))).toBe(false);
    }
  });
});
