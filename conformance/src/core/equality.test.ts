// contentEquals: the structural equality Spice exports for selectors and derived stores (spec 3.1).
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
