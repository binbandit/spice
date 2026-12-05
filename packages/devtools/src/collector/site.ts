// Where a store was declared, from the stack `declareStore` captured: the first frame outside Spice's own code.

import { coreFramePattern } from "@/brand";

// V8 (`at fn (file:1:2)`, `at file:1:2`) and Firefox/Safari (`fn@file:1:2`) frames.
const framePattern =
  /\((?<called>.+:\d+:\d+)\)$|^\s*at (?<bare>.+:\d+:\d+)$|@(?<gecko>.+:\d+:\d+)$/u;

const cacheQuery = /\?[^:]*(?=:\d+:\d+$)/u;

export const declarationSite = (stack: string | null): string | null => {
  if (stack === null) {
    return null;
  }
  for (const line of stack.split("\n").slice(1)) {
    const match = framePattern.exec(line.trim());
    const { bare, called, gecko } = match?.groups ?? {};
    const location = called ?? bare ?? gecko;
    if (location !== undefined && !coreFramePattern.test(line)) {
      // Dev servers add cache-busting queries (`?t=123`) that only add noise.
      return location.replace(cacheQuery, "");
    }
  }
  return null;
};
