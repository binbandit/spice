import type { TilesetRouteConfig } from "@/entrypoints/types";

/** A route config with every default applied. */
export interface ResolvedRouteConfig {
  readonly inherit: readonly string[];
  readonly history: "location" | "tab";
  /** Which tabs a `tab` history records: every focus change (`live`) or only shown ones. */
  readonly historyRows: "live" | "shown";
  readonly close: "neighbour" | "recent" | "row-recent";
  readonly maxRows: number | null;
  readonly minPanes: number;
  readonly rows: "per-key" | null;
  readonly reopen: {
    readonly max: number;
    readonly existing: "skip" | "activate";
  } | null;
  readonly reveal: "existing" | "none";
  readonly join: "focused" | "never";
}

export interface TilesetRole {
  readonly tileset?: boolean | "route";
  readonly tilesetRoute?: ResolvedRouteConfig;
}

const historyOf = (
  history: TilesetRouteConfig["history"]
): Pick<ResolvedRouteConfig, "history" | "historyRows"> => {
  if (history === undefined) {
    return { history: "location", historyRows: "live" };
  }
  return typeof history === "string"
    ? { history, historyRows: "live" }
    : { history: "tab", historyRows: history.tab };
};

/** What a declaration's `tileset` option makes the entrypoint: a tab (`true`), not one, or a route with its config. */
export const tilesetRoleOf = (
  tileset:
    | boolean
    | "route"
    | ({ readonly role: "route" } & TilesetRouteConfig)
    | undefined
): TilesetRole => {
  if (tileset === undefined) {
    return {};
  }
  if (typeof tileset === "boolean") {
    return { tileset };
  }
  const config: TilesetRouteConfig = tileset === "route" ? {} : tileset;
  return {
    tileset: "route",
    tilesetRoute: Object.freeze({
      close: config.close ?? "neighbour",
      inherit: Object.freeze([...(config.inherit ?? [])]),
      join: config.join ?? "focused",
      maxRows: config.maxRows ?? null,
      minPanes: config.minPanes ?? 1,
      reopen:
        config.reopen === undefined
          ? null
          : Object.freeze({
              existing: config.reopen.existing ?? "skip",
              max: config.reopen.max,
            }),
      reveal: config.reveal ?? "none",
      rows: config.rows ?? null,
      ...historyOf(config.history),
    }),
  };
};
