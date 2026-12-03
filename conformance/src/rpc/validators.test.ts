// RPC field validators: accepted values and the issue each rejection reports (spec 2.9 validators).

import { expect, test } from "bun:test";

import type { Validator } from "@/impl/types";
import { brand } from "@/support/brand";
import { impl } from "@/support/harness";

const {
  rpcArray,
  rpcBoolean,
  rpcBytes,
  rpcLiteral,
  rpcNullable,
  rpcNumber,
  rpcObject,
  rpcOptional,
  rpcRecord,
  rpcString,
  rpcUnion,
  rpcUnknown,
} = impl.rpc;

/** The single issue a validator reports for `value`, or the accepted value. */
const verdict = (validator: Validator<unknown>, value: unknown) =>
  validator["~standard"].validate(value);

const rejects = (message: string, path: readonly (string | number)[] = []) => ({
  issues: [{ message, path }],
});

test("rpc validators are Standard Schema v1 values from the implementation's vendor", () => {
  const schema = rpcObject({ id: rpcString() });
  expect(schema["~standard"].version).toBe(1);
  expect(schema["~standard"].vendor).toBe(brand.schemaVendor);
  expect(schema.expects).toBe("object");
  expect(Object.keys(schema.fields)).toEqual(["id"]);
});

test("scalar validators accept their type and name what they received", () => {
  expect(verdict(rpcString(), "a")).toEqual({ value: "a" });
  expect(verdict(rpcString(), null)).toEqual(
    rejects("must be string, got null")
  );
  expect(verdict(rpcNumber(), Number.POSITIVE_INFINITY)).toEqual(
    rejects("must be number, got non-finite number")
  );
  expect(verdict(rpcBoolean(), "true")).toEqual(
    rejects("must be boolean, got string")
  );
  expect(verdict(rpcBytes(), new Uint8Array([1]))).toEqual({
    value: new Uint8Array([1]),
  });
  expect(verdict(rpcBytes(), [1])).toEqual(
    rejects("must be Uint8Array, got array")
  );
  expect(verdict(rpcUnknown(), undefined)).toEqual({ value: undefined });
});

test("literal, union and nullable validators describe the accepted shapes", () => {
  expect(verdict(rpcLiteral("list"), "list")).toEqual({ value: "list" });
  expect(verdict(rpcLiteral("list"), "board")).toEqual(
    rejects('must be "list", got string')
  );
  expect(verdict(rpcUnion(rpcLiteral("a"), rpcLiteral(1)), "b")).toEqual(
    rejects('must be "a" | 1, got string')
  );
  expect(verdict(rpcNullable(rpcString()), null)).toEqual({ value: null });
  expect(verdict(rpcNullable(rpcString()), 1)).toEqual(
    rejects("must be string | null, got number")
  );
});

test("array issues point at the element; record issues point at the record", () => {
  expect(verdict(rpcArray(rpcNumber()), [1, "x"])).toEqual(
    rejects("must be number, got string", [1])
  );
  expect(verdict(rpcRecord(rpcNumber()), { a: 1 })).toEqual({
    value: { a: 1 },
  });
  expect(verdict(rpcRecord(rpcNumber()), { a: "x" })).toEqual(
    rejects("must be record of number, got string")
  );
});

test("object fields: optional fields may be missing, present fields are checked, unknown fields are dropped", () => {
  const schema = rpcObject({ id: rpcString(), note: rpcOptional(rpcString()) });
  expect(verdict(schema, { extra: 1, id: "a" })).toEqual({
    value: { id: "a" },
  });
  expect(verdict(schema, { id: "a", note: null })).toEqual(
    rejects("must be string, got null", ["note"])
  );
  expect(verdict(schema, { id: 1 })).toEqual(
    rejects("must be string, got number", ["id"])
  );
  expect(verdict(schema, [])).toEqual(rejects("must be object, got array"));
});
