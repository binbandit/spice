import type { ReactNode } from "react";

import type {
  AnyEntrypoint,
  EntrypointDeclaration,
  ParamsOf,
  PreloadedOf,
} from "@/entrypoints/types";

/** Props of a `view.tsx` default export: its link's params and what its loader resolved. */
export interface ViewProps<P, Value> {
  readonly params: P;
  readonly preloaded: Value;
}

/** The props of a declaration's `view.tsx`: `ViewPropsOf<typeof chat>`. */
export type ViewPropsOf<D extends AnyEntrypoint> = ViewProps<
  ParamsOf<D>,
  PreloadedOf<D>
>;

/** Props of a `layout.tsx` default export: it wraps the views (and layouts) below it. */
export interface LayoutProps {
  /** The declaration of the child entrypoint shown inside, or null when the layout's own view is. */
  readonly activeChild: EntrypointDeclaration<unknown, unknown> | null;
  readonly children: ReactNode;
}

/** Props of an `error.tsx` default export. */
export interface ErrorViewProps {
  readonly error: unknown;
  /** Whether the view itself or a layout around it failed. */
  readonly failed: "view" | "layout";
  readonly retry: () => void;
}

/**
 * Props of a transcript card's `view.tsx`: the transcript entry it renders, as the app's transcript passes it.
 * Entries are the app's data, so a card checks the shape it expects.
 */
export interface TranscriptCardProps {
  readonly entry: unknown;
}
