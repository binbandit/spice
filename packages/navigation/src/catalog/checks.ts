import { SLUG } from "@/catalog/paths";
import type { EntrypointLocation } from "@/catalog/paths";
import type { EntrypointShape } from "@/entrypoints/types";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Entrypoint params must be an object (not a callable) whose `~standard` has version 1 and a validate function. */
export const isObjectStandardSchema = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  const standard = value["~standard"];
  return (
    isRecord(standard) &&
    standard.version === 1 &&
    typeof standard.validate === "function"
  );
};

const show = (value: unknown): string => JSON.stringify(value);

const isShownTabHistory = (value: unknown): boolean =>
  isRecord(value) && value.tab === "shown" && Object.keys(value).length === 1;

const isPositiveInteger = (value: unknown): boolean =>
  Number.isInteger(value) && Number(value) >= 1;

type RouteFields = Readonly<Record<string, unknown>>;

/** A field that is given but not one of the values it takes. */
const invalid = (value: unknown, valid: (value: unknown) => boolean): boolean =>
  value !== undefined && !valid(value);

const oneOf =
  (...values: readonly unknown[]) =>
  (value: unknown): boolean =>
    values.includes(value);

const isParamNames = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every(
    (name) =>
      typeof name === "string" && name.length > 0 && name !== "tilesetId"
  );

const isReopen = (value: unknown): boolean =>
  isRecord(value) &&
  isPositiveInteger(value.max) &&
  (value.existing === undefined || oneOf("skip", "activate")(value.existing));

const perKey = (route: RouteFields): boolean => route.rows === "per-key";

// Each check is one problem the route config can have, in the order they are reported.
const ROUTE_CHECKS: readonly {
  readonly broken: (route: RouteFields) => boolean;
  readonly message: (route: RouteFields) => string;
}[] = [
  {
    broken: ({ inherit }) => invalid(inherit, isParamNames),
    message: ({ inherit }) =>
      `tileset.inherit: ${show(inherit)}; it takes param names other than tilesetId`,
  },
  {
    broken: ({ history }) =>
      invalid(
        history,
        (value) => oneOf("location", "tab")(value) || isShownTabHistory(value)
      ),
    message: ({ history }) =>
      `tileset.history: ${show(history)}; it takes "location", "tab", or { tab: "shown" }`,
  },
  {
    broken: ({ close }) =>
      invalid(close, oneOf("neighbour", "recent", "row-recent")),
    message: ({ close }) =>
      `tileset.close: ${show(close)}; it takes "neighbour", "recent", or "row-recent"`,
  },
  {
    broken: ({ maxRows }) => invalid(maxRows, isPositiveInteger),
    message: ({ maxRows }) =>
      `tileset.maxRows: ${show(maxRows)}; it takes a positive integer`,
  },
  {
    broken: ({ minPanes }) => invalid(minPanes, isPositiveInteger),
    message: ({ minPanes }) =>
      `tileset.minPanes: ${show(minPanes)}; it takes a positive integer`,
  },
  {
    broken: ({ rows }) => invalid(rows, oneOf("per-key")),
    message: ({ rows }) => `tileset.rows: ${show(rows)}; it takes "per-key"`,
  },
  {
    broken: (route) =>
      perKey(route) && Array.isArray(route.inherit) && route.inherit.length > 0,
    message: () =>
      `tileset.rows: "per-key" beside tileset.inherit; a per-key row belongs to its follow key, and its route takes no params from a seed`,
  },
  {
    broken: (route) =>
      perKey(route) && typeof route.minPanes === "number" && route.minPanes > 1,
    message: ({ minPanes }) =>
      `tileset.rows: "per-key" beside tileset.minPanes: ${show(minPanes)}; a per-key row stays while its key has no tab`,
  },
  {
    broken: ({ reopen }) => invalid(reopen, isReopen),
    message: ({ reopen }) =>
      `tileset.reopen: ${show(reopen)}; it takes { max, existing? } with a positive integer max and an existing of "skip" or "activate"`,
  },
  {
    broken: ({ reveal }) => invalid(reveal, oneOf("existing", "none")),
    message: ({ reveal }) =>
      `tileset.reveal: ${show(reveal)}; it takes "existing" or "none"`,
  },
  {
    broken: ({ join }) => invalid(join, oneOf("focused", "never")),
    message: ({ join }) =>
      `tileset.join: ${show(join)}; it takes "focused" or "never"`,
  },
  {
    broken: (route) => perKey(route) && route.join === "never",
    message: () =>
      `tileset.rows: "per-key" beside tileset.join: "never"; an open of a per-key route tab always lands in the row of its key`,
  },
];

const routeConfigProblems = (at: string, route: RouteFields): string[] =>
  ROUTE_CHECKS.flatMap((check) =>
    check.broken(route) ? [`${at} declares ${check.message(route)}`] : []
  );

const tilesetProblems = (at: string, shape: EntrypointShape): string[] => {
  const { tileset } = shape;
  const asRoute = isRecord(tileset) && tileset.role === "route";
  const problems: string[] = [];
  if (
    tileset !== undefined &&
    typeof tileset !== "boolean" &&
    tileset !== "route" &&
    !asRoute
  ) {
    problems.push(
      `${at} declares tileset: ${show(tileset)}; the field takes true, false, "route", or { role: "route", inherit?, history?, close?, maxRows?, minPanes?, rows?, reopen?, reveal?, join? }`
    );
  }
  if (asRoute) {
    problems.push(...routeConfigProblems(at, tileset));
  }
  if (tileset === "route" || asRoute) {
    if (shape.index === true) {
      problems.push(
        `${at} declares tileset: "route" beside index: true; the route holds a tileset id, and an index holds no params`
      );
    }
    if (shape.params === undefined) {
      problems.push(
        `${at} declares tileset: "route" without params; the route names its tileset through a tilesetId param`
      );
    }
  }
  return problems;
};

/** Everything wrong with one entrypoint declaration at its location. */
export const entrypointProblems = (
  shape: EntrypointShape,
  location: EntrypointLocation
): string[] => {
  const at = location.sourcePath;
  const problems: string[] = [];
  if (shape.id !== undefined && typeof shape.id !== "string") {
    problems.push(`${at} entrypoint id must be a string`);
  }
  if (
    shape.index === true &&
    (shape.params !== undefined ||
      shape.availability !== undefined ||
      location.segments.length > 0)
  ) {
    problems.push(
      `${at} declares index: true beside params, an availability policy, or a parent entrypoint; an index declares none of the three`
    );
  }
  if (shape.params !== undefined && !isObjectStandardSchema(shape.params)) {
    problems.push(
      `${at} entrypoint params must be a Standard Schema: an object whose "~standard" property has version 1 and a validate function`
    );
  }
  if (shape.loader !== undefined && typeof shape.loader !== "function") {
    problems.push(`${at} entrypoint loader must be a function`);
  }
  if (
    shape.viewBoundary !== undefined &&
    (typeof shape.viewBoundary !== "string" || !SLUG.test(shape.viewBoundary))
  ) {
    problems.push(
      `${at} declares viewBoundary: ${show(shape.viewBoundary)}; it takes a name matching ^[a-z0-9-]+$`
    );
  }
  if (shape.index === true && shape.loader !== undefined) {
    problems.push(
      `${at} declares index: true beside loader; the index commits at boot before any loader runs`
    );
  }
  problems.push(...tilesetProblems(at, shape));
  return problems;
};
