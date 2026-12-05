// Folding render batches for the Renders page: per-entrypoint timings, fallbacks paired by id, newest overruns first.
import { expect, test } from "bun:test";

import type { RenderEvent } from "@orni/core";

import { countOverruns, emptyRenders, withRenderEvents } from "@/panel/renders";

const named = {
  budgetId: "workspace:todos",
  entrypoint: "todos",
  link: "workspace:todos",
  slot: "workspace",
};

const render = (actualMs: number, phase: "mount" | "update" = "update") =>
  ({
    ...named,
    actualMs,
    baseMs: actualMs,
    budgetMs: 16,
    kind: "render",
    overBudget: actualMs > 16,
    phase,
    startMs: 0,
  }) as const satisfies RenderEvent;

test("renders fold into count, average and max per entrypoint", () => {
  const folded = withRenderEvents(emptyRenders, [
    render(4, "mount"),
    render(20),
    render(6),
  ]);
  expect(folded.entrypoints.get("todos")).toEqual({
    budgetId: "workspace:todos",
    budgetMs: 16,
    entrypoint: "todos",
    fallbacks: null,
    renders: { count: 3, lastMs: 6, maxMs: 20, over: 1, totalMs: 30 },
    slot: "workspace",
  });
  expect(folded.overruns).toEqual([
    {
      atMs: 0,
      budgetMs: 16,
      entrypoint: "todos",
      kind: "render",
      link: "workspace:todos",
      ms: 20,
      phase: "update",
      seq: 1,
    },
  ]);
});

test("a fallback is showing until its dismissal, which times it", () => {
  const shown = withRenderEvents(emptyRenders, [
    { ...named, atMs: 10, id: 7, kind: "fallback-shown" },
  ]);
  expect([...shown.showing.keys()]).toEqual([7]);
  expect(shown.entrypoints.get("todos")?.fallbacks).toBeNull();

  const dismissed = withRenderEvents(shown, [
    {
      ...named,
      atMs: 260,
      budgetMs: 200,
      durationMs: 250,
      id: 7,
      kind: "fallback-dismissed",
      overBudget: true,
    },
  ]);
  expect(dismissed.showing.size).toBe(0);
  expect(dismissed.entrypoints.get("todos")?.fallbacks).toEqual({
    count: 1,
    lastMs: 250,
    maxMs: 250,
    over: 1,
    totalMs: 250,
  });
  expect(dismissed.overruns[0]).toMatchObject({ kind: "fallback", ms: 250 });
});

test("a dismissal counts even when its show came before watching", () => {
  const folded = withRenderEvents(emptyRenders, [
    {
      ...named,
      atMs: 5,
      budgetMs: null,
      durationMs: 5,
      id: 1,
      kind: "fallback-dismissed",
      overBudget: false,
    },
  ]);
  expect(folded.showing.size).toBe(0);
  expect(folded.entrypoints.get("todos")?.fallbacks?.count).toBe(1);
});

test("overruns are newest first, capped, and counted across entrypoints", () => {
  let folded = emptyRenders;
  for (let index = 0; index < 60; index += 1) {
    folded = withRenderEvents(folded, [render(17 + index)]);
  }
  expect(folded.overruns).toHaveLength(50);
  expect(folded.overruns[0]?.ms).toBe(76);
  expect(countOverruns(folded)).toBe(60);
});
