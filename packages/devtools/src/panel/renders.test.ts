// Folding render batches for the Renders page: per-boundary timings, fallbacks paired by id, newest overruns first.
import { expect, test } from "bun:test";

import type { RenderEvent } from "@usespice/core";

import { countOverruns, emptyRenders, withRenderEvents } from "@/panel/renders";

const subject = {
  boundary: "todos",
  budgetId: "workspace:todos",
  entrypoint: "todos",
  link: "workspace:todos",
  slot: "workspace",
};

const render = (actualMs: number, phase: "mount" | "update" = "update") =>
  ({
    ...subject,
    actualMs,
    baseMs: actualMs,
    budgetMs: 16,
    kind: "render",
    overBudget: actualMs > 16,
    phase,
    startMs: 0,
  }) as const satisfies RenderEvent;

test("renders fold into count, average and max per boundary", () => {
  const folded = withRenderEvents(emptyRenders, [
    render(4, "mount"),
    render(20),
    render(6),
  ]);
  expect(folded.boundaries.get("todos")).toEqual({
    boundary: "todos",
    budgetId: "workspace:todos",
    budgetMs: 16,
    fallbacks: null,
    renders: { count: 3, lastMs: 6, maxMs: 20, over: 1, totalMs: 30 },
    shown: true,
    slot: "workspace",
  });
  expect(folded.overruns).toEqual([
    {
      atMs: 0,
      boundary: "todos",
      budgetMs: 16,
      kind: "render",
      link: "workspace:todos",
      ms: 20,
      phase: "update",
      seq: 1,
    },
  ]);
});

test("a layout and the home view are boundaries of their own", () => {
  const folded = withRenderEvents(emptyRenders, [
    render(2),
    {
      ...render(3),
      boundary: "layout:todos",
      budgetId: "layout:workspace:todos",
    },
    {
      ...render(1),
      boundary: "home",
      budgetId: "home",
      entrypoint: null,
      link: null,
    },
  ]);
  expect([...folded.boundaries.keys()]).toEqual([
    "todos",
    "layout:todos",
    "home",
  ]);
});

test("a fallback is showing until its dismissal, which times it", () => {
  const shown = withRenderEvents(emptyRenders, [
    { ...subject, atMs: 10, id: 7, kind: "fallback-shown" },
  ]);
  expect([...shown.showing.keys()]).toEqual([7]);
  expect(shown.boundaries.get("todos")?.fallbacks).toBeNull();

  const dismissed = withRenderEvents(shown, [
    {
      ...subject,
      atMs: 260,
      budgetMs: 200,
      durationMs: 250,
      id: 7,
      kind: "fallback-dismissed",
      overBudget: true,
    },
  ]);
  expect(dismissed.showing.size).toBe(0);
  expect(dismissed.boundaries.get("todos")?.fallbacks).toEqual({
    count: 1,
    lastMs: 250,
    maxMs: 250,
    over: 1,
    totalMs: 250,
  });
  expect(dismissed.overruns[0]).toMatchObject({
    atMs: 10,
    kind: "fallback",
    ms: 250,
  });
});

test("a dismissal counts even when its show came before watching", () => {
  const folded = withRenderEvents(emptyRenders, [
    {
      ...subject,
      atMs: 5,
      budgetMs: null,
      durationMs: 5,
      id: 1,
      kind: "fallback-dismissed",
      overBudget: false,
    },
  ]);
  expect(folded.showing.size).toBe(0);
  expect(folded.boundaries.get("todos")?.fallbacks?.count).toBe(1);
});

test("a view that leaves is dimmed until it renders again; one never seen is not listed", () => {
  const gone = withRenderEvents(emptyRenders, [
    render(2),
    { ...subject, atMs: 40, kind: "view-dismissed" },
    { ...subject, atMs: 40, boundary: "settings", kind: "view-dismissed" },
  ]);
  expect(gone.boundaries.get("todos")?.shown).toBe(false);
  expect(gone.boundaries.has("settings")).toBe(false);
  const back = withRenderEvents(gone, [render(2)]);
  expect(back.boundaries.get("todos")?.shown).toBe(true);
});

test("first-presented records how long the first view took after the app was created", () => {
  const folded = withRenderEvents(emptyRenders, [
    { ...subject, atMs: 180, kind: "first-presented", startMs: 30 },
  ]);
  expect(folded.firstPresentedMs).toBe(150);
  expect(folded.boundaries.size).toBe(0);
});

test("overruns are newest first, capped, and counted across boundaries", () => {
  let folded = emptyRenders;
  for (let index = 0; index < 60; index += 1) {
    folded = withRenderEvents(folded, [render(17 + index)]);
  }
  expect(folded.overruns).toHaveLength(50);
  expect(folded.overruns[0]?.ms).toBe(76);
  expect(countOverruns(folded)).toBe(60);
});
