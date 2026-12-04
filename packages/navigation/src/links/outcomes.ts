import type { Link } from "@/links/link";

export type HistoryMode = "push" | "replace";

// Outcomes are values a loader or `resolve` returns (or throws, for redirects); brand sets tell them apart from
// a loader's ordinary value, which may be any object.
const redirects = new WeakSet<object>();
const externals = new WeakSet<object>();

export interface Redirect {
  readonly link: Link;
  readonly history: HistoryMode;
}

export interface External {
  readonly url: string;
}

/** A `resolve` outcome: the open was handled elsewhere, nothing commits. */
export type Handled = object;

const handledOutcome: Handled = Object.freeze({});

/** Sends the open to `link` instead; the history mode defaults to `replace`. */
export const redirect = (
  link: Link,
  options: { readonly history?: HistoryMode } = {}
): Redirect => {
  const outcome = Object.freeze({
    history: options.history ?? "replace",
    link,
  });
  redirects.add(outcome);
  return outcome;
};

/** Hands the open to the link policy's `openExternal` instead of committing. */
export const external = (url: string): External => {
  const outcome = Object.freeze({ url });
  externals.add(outcome);
  return outcome;
};

export const handled = (): Handled => handledOutcome;

export const isRedirect = (value: unknown): value is Redirect =>
  typeof value === "object" && value !== null && redirects.has(value);

export const isExternal = (value: unknown): value is External =>
  typeof value === "object" && value !== null && externals.has(value);

export const isHandled = (value: unknown): boolean => value === handledOutcome;
