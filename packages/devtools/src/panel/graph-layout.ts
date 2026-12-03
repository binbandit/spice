// Lays the store graph out left to right: each store one column right of its deepest dependency, with rows
// ordered to keep edges short.
import type { GraphRow, StoreFamilyKind, StoreRow } from "@/protocol";

export interface GraphNode {
  readonly name: string;
  /** `declared` for a registry entry with no live store row. */
  readonly tone: StoreFamilyKind | "declared";
  readonly site: string | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
}

export interface GraphLayout {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly width: number;
  readonly height: number;
}

export const nodeHeight = 38;
const rowGap = 14;
const columnGap = 72;
const padding = 24;
const charWidth = 7;
const minWidth = 120;

interface Draft {
  tone: GraphNode["tone"];
  site: string | null;
  dependencies: Set<string>;
}

const collect = (
  graphs: readonly GraphRow[],
  stores: readonly StoreRow[]
): Map<string, Draft> => {
  const drafts = new Map<string, Draft>();
  const draft = (name: string): Draft => {
    let found = drafts.get(name);
    if (found === undefined) {
      found = { dependencies: new Set(), site: null, tone: "declared" };
      drafts.set(name, found);
    }
    return found;
  };
  for (const graph of graphs) {
    for (const store of graph.stores) {
      const node = draft(store.name);
      node.site ??= store.site;
      for (const dependency of store.dependencies) {
        node.dependencies.add(dependency);
        draft(dependency);
      }
    }
  }
  for (const row of stores) {
    // A plain store only joins the graph when a registry declared it or something depends on it.
    if (row.family === "derived" || drafts.has(row.name)) {
      const node = draft(row.name);
      node.tone = row.family;
      for (const dependency of row.dependencies ?? []) {
        node.dependencies.add(dependency);
        draft(dependency);
      }
    }
  }
  return drafts;
};

const depthsOf = (drafts: ReadonlyMap<string, Draft>): Map<string, number> => {
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (name: string): number => {
    const known = depths.get(name);
    if (known !== undefined) {
      return known;
    }
    // A cycle (registries reject them, but rows may disagree mid-update) counts as depth 0 for the back edge.
    if (visiting.has(name)) {
      return -1;
    }
    visiting.add(name);
    let depth = 0;
    for (const dependency of drafts.get(name)?.dependencies ?? []) {
      depth = Math.max(depth, depthOf(dependency) + 1);
    }
    visiting.delete(name);
    depths.set(name, depth);
    return depth;
  };
  for (const name of drafts.keys()) {
    depthOf(name);
  }
  return depths;
};

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

export const layoutGraph = (
  graphs: readonly GraphRow[],
  stores: readonly StoreRow[]
): GraphLayout => {
  const drafts = collect(graphs, stores);
  const depths = depthsOf(drafts);
  const columns: string[][] = [];
  for (const [name, depth] of depths) {
    (columns[depth] ??= []).push(name);
  }
  for (const column of columns) {
    column.sort((a, b) => a.localeCompare(b));
  }
  const dependents = new Map<string, string[]>();
  for (const [name, draft] of drafts) {
    for (const dependency of draft.dependencies) {
      dependents.set(dependency, [...(dependents.get(dependency) ?? []), name]);
    }
  }
  const linked = (name: string) =>
    (drafts.get(name)?.dependencies.size ?? 0) > 0 || dependents.has(name);
  const rowOf = new Map<string, number>();
  const reorder = (
    column: string[],
    neighbors: (name: string) => Iterable<string>
  ) => {
    const weight = new Map(
      column.map((name) => {
        const rows = [...neighbors(name)]
          .map((neighbor) => rowOf.get(neighbor))
          .filter((row) => row !== undefined);
        return [name, rows.length === 0 ? (rowOf.get(name) ?? 0) : mean(rows)];
      })
    );
    // Stores with no edges at all go last, out of the way of the ones that do.
    column.sort(
      (a, b) =>
        Number(!linked(a)) - Number(!linked(b)) ||
        (weight.get(a) ?? 0) - (weight.get(b) ?? 0)
    );
    for (const [index, name] of column.entries()) {
      rowOf.set(name, index);
    }
  };
  for (const column of columns) {
    reorder(column, () => []);
  }
  // Barycenter sweeps: right (toward dependencies), then left (toward dependents), twice.
  for (let sweep = 0; sweep < 2; sweep += 1) {
    for (const column of columns.slice(1)) {
      reorder(column, (name) => drafts.get(name)?.dependencies ?? []);
    }
    for (const column of columns.slice(0, -1).toReversed()) {
      reorder(column, (name) => dependents.get(name) ?? []);
    }
  }

  const nodes: GraphNode[] = [];
  let x = padding;
  let tallest = 0;
  for (const column of columns) {
    const width = Math.max(
      minWidth,
      ...column.map((name) => name.length * charWidth + 28)
    );
    for (const [index, name] of column.entries()) {
      const draft = drafts.get(name);
      nodes.push({
        name,
        site: draft?.site ?? null,
        tone: draft?.tone ?? "declared",
        width,
        x,
        y: padding + index * (nodeHeight + rowGap),
      });
    }
    tallest = Math.max(tallest, column.length);
    x += width + columnGap;
  }
  const edges = [...drafts].flatMap(([name, draft]) =>
    [...draft.dependencies].map((dependency) => ({
      from: dependency,
      to: name,
    }))
  );
  return {
    edges,
    height: padding * 2 + Math.max(0, tallest * (nodeHeight + rowGap) - rowGap),
    nodes,
    width: x - columnGap + padding,
  };
};

/** Everything `name` depends on or feeds, transitively. */
export const neighborhood = (
  edges: readonly GraphEdge[],
  name: string
): ReadonlySet<string> => {
  const near = new Set([name]);
  const walk = (orient: (edge: GraphEdge) => readonly [string, string]) => {
    const seen = new Set([name]);
    const queue = [name];
    for (let item = queue.pop(); item !== undefined; item = queue.pop()) {
      for (const edge of edges) {
        const [from, to] = orient(edge);
        if (from === item && !seen.has(to)) {
          seen.add(to);
          near.add(to);
          queue.push(to);
        }
      }
    }
  };
  walk((edge) => [edge.from, edge.to]);
  walk((edge) => [edge.to, edge.from]);
  return near;
};
