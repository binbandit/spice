// The character classes deep links refuse, at their edges.
import { expect, test } from "bun:test";

import {
  hasControlCharacters,
  hasLoneSurrogates,
  isPrintableAscii,
} from "@/characters";

test("control characters: C0, DEL and C1, with tab, LF and CR allowed on request", () => {
  expect(
    ["\u0000", "\u001F", "\u007F", "\u0085", "\u009F"].map((value) =>
      hasControlCharacters(value)
    )
  ).toEqual([true, true, true, true, true]);
  expect(hasControlCharacters("  é")).toBe(false);
  expect(hasControlCharacters("a\tb\nc\r", true)).toBe(false);
  expect(hasControlCharacters("a\tb", false)).toBe(true);
  expect(hasControlCharacters("a\u0000b", true)).toBe(true);
});

test("lone surrogates are found, paired ones are not", () => {
  expect(hasLoneSurrogates("😀")).toBe(false);
  expect(hasLoneSurrogates("a\uD83D")).toBe(true);
  expect(hasLoneSurrogates("\uDE00b")).toBe(true);
});

test("printable ASCII is ! through ~", () => {
  expect(isPrintableAscii("acme://app/v1/open?id=1")).toBe(true);
  expect(isPrintableAscii("a b")).toBe(false);
  expect(isPrintableAscii("é")).toBe(false);
});
