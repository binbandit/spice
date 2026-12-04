import { compareText, parentDeclarationPath, SLUG } from "@/catalog/paths";
import type { EntrypointLocation } from "@/catalog/paths";
import { idPrefixOf } from "@/catalog/surfaces";

/** Declared ids look like `overlay:settings` or `view:chat/agent`. */
export const ENTRYPOINT_ID =
  /^[a-z][a-z0-9-]{0,31}:[a-z0-9-]+(?:\/[a-z0-9-]+)*$/u;

export interface TreeInput<Value> {
  readonly location: EntrypointLocation;
  readonly declaredId?: string;
  readonly index?: true;
  readonly value: Value;
}

export interface TreeNode<Value> extends TreeInput<Value> {
  readonly id: string;
  /** Ids from the outermost ancestor down to this node, inclusive. */
  readonly path: readonly string[];
}

const idProblem = (sourcePath: string, id: string): string | null => {
  if (id.trim().length === 0) {
    return `${sourcePath} declares an empty entrypoint id`;
  }
  if (id !== id.trim()) {
    return `${sourcePath} entrypoint id "${id}" has surrounding whitespace; declare the trimmed id`;
  }
  if (id.includes("?")) {
    return `${sourcePath} entrypoint id "${id}" contains "?", which separates a location's params; declare an id without it`;
  }
  if (!ENTRYPOINT_ID.test(id)) {
    return `${sourcePath} entrypoint id "${id}" does not match ${ENTRYPOINT_ID.source}; declare a surface-prefixed id such as "overlay:settings"`;
  }
  return null;
};

const locationProblem = (input: TreeInput<unknown>): string | null => {
  const { location } = input;
  if (!SLUG.test(location.feature)) {
    return `${location.sourcePath} feature folder "${location.feature}" is not a valid feature slug; rename the folder to match ^[a-z0-9-]+$ so discovery derives a stable entrypoint identity`;
  }
  const badSegment = location.segments.find((segment) => !SLUG.test(segment));
  if (badSegment !== undefined) {
    return `${location.sourcePath} nested entrypoint segment "${badSegment}" is not a valid slug; rename it to match ^[a-z0-9-]+$`;
  }
  return input.declaredId === undefined
    ? null
    : idProblem(location.sourcePath, input.declaredId);
};

/**
 * Derives each entrypoint's id and ancestor path from its folder: `<prefix>:<feature>` at the top level and
 * `<parent id>/<segment>` below it, unless the declaration names its own id. Every problem is collected.
 */
export const buildTree = <Value>(inputs: readonly TreeInput<Value>[]) => {
  const problems: string[] = [];
  const bySource = new Map<string, TreeInput<Value>>();
  for (const input of inputs.toSorted((a, b) =>
    compareText(a.location.sourcePath, b.location.sourcePath)
  )) {
    const problem = locationProblem(input);
    if (problem === null) {
      bySource.set(input.location.sourcePath, input);
    } else {
      problems.push(problem);
    }
  }

  const resolved = new Map<string, TreeNode<Value> | null>();
  const resolve = (input: TreeInput<Value>): TreeNode<Value> | null => {
    const known = resolved.get(input.location.sourcePath);
    if (known !== undefined) {
      return known;
    }
    const { location } = input;
    let parent: TreeNode<Value> | null = null;
    if (location.segments.length > 0) {
      const parentPath = parentDeclarationPath(location.sourcePath);
      const parentInput = bySource.get(parentPath);
      if (parentInput === undefined) {
        problems.push(
          `${location.sourcePath} is nested beneath a missing parent entrypoint "${parentPath}"`
        );
        resolved.set(location.sourcePath, null);
        return null;
      }
      parent = resolve(parentInput);
      if (parent === null) {
        resolved.set(location.sourcePath, null);
        return null;
      }
    }
    const id =
      input.declaredId ??
      (parent === null
        ? `${idPrefixOf(location.surface)}:${location.feature}`
        : `${parent.id}/${location.segment}`);
    const node: TreeNode<Value> = {
      ...input,
      id,
      path: parent === null ? [id] : [...parent.path, id],
    };
    resolved.set(location.sourcePath, node);
    return node;
  };
  const nodes = [...bySource.values()].flatMap((input) => {
    const node = resolve(input);
    return node === null ? [] : [node];
  });

  const idOwners = new Map<string, string>();
  const indexOwners = new Map<string, string>();
  for (const node of nodes) {
    const { sourcePath, surface } = node.location;
    const owner = idOwners.get(node.id);
    if (owner === undefined) {
      idOwners.set(node.id, sourcePath);
    } else {
      problems.push(
        `Duplicate entrypoint id "${node.id}" is declared by ${owner} and ${sourcePath}`
      );
    }
    if (node.index === true) {
      const indexOwner = indexOwners.get(surface);
      if (indexOwner === undefined) {
        indexOwners.set(surface, sourcePath);
      } else {
        problems.push(
          `Duplicate index entrypoint for the ${surface} surface is declared by ${indexOwner} and ${sourcePath}`
        );
      }
    }
  }
  return { nodes, problems };
};
