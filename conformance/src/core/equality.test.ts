// contentEquals: the structural equality Spice exports for selectors and derived stores.
import { describe, expect, test } from "bun:test";

import { impl } from "@/support/harness";

const { contentEquals } = impl.core;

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
});
