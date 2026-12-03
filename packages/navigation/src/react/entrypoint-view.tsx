import { Suspense, use, useLayoutEffect } from "react";
import type { ComponentType, ReactNode } from "react";

import type { Catalog } from "@/catalog/catalog";
import type { LazyModule, SiblingProps } from "@/catalog/modules";
import { recordById } from "@/catalog/records";
import type { EntryRecord } from "@/catalog/records";
import type { EntrypointDeclaration } from "@/entrypoints/types";
import type { Link } from "@/links/link";
import { ScopeContext, useRoot } from "@/react/context";
import { EntrypointBoundary } from "@/react/entrypoint-boundary";
import type { ErrorViewProps } from "@/react/props";
import { entryOf } from "@/runtime/context";
import type { EntrypointError } from "@/runtime/errors";
import type { GuardScope } from "@/runtime/guards";
import type { Tracked } from "@/tracked";

type Phase = EntrypointError["phase"];

// What failed is known where the rejected thenable is read; the boundary that catches the error reports it.
const phases = new WeakMap<object, Phase>();

const phaseOf = (error: unknown): Phase =>
  (typeof error === "object" && error !== null
    ? phases.get(error)
    : undefined) ?? "render";

/** Reads a thenable with `use`, noting which phase a rejection belongs to. */
const useTracked = <T,>(tracked: Tracked<T>, phase: Phase): T => {
  const { reason } = tracked;
  if (
    tracked.status === "rejected" &&
    typeof reason === "object" &&
    reason !== null
  ) {
    phases.set(reason, phase);
  }
  // React reads `status`/`value`/`reason` off the object itself; its types only take a plain thenable here.
  const thenable: PromiseLike<T> = tracked;
  return use(thenable);
};

export const DefaultErrorView = ({ retry }: ErrorViewProps) => (
  <div role="alert">
    <p>This view failed to load.</p>
    <button onClick={retry} type="button">
      Retry
    </button>
  </div>
);

/** The nearest `loading.tsx`: the entry's own, else its closest ancestor's. */
const loadingOf = (
  catalog: Catalog,
  entry: EntryRecord
): ComponentType | null => {
  for (const id of entry.path.toReversed()) {
    const loading = recordById(catalog, id)?.loading;
    if (loading !== undefined) {
      return loading.Component;
    }
  }
  return null;
};

const ViewContent = ({
  entry,
  link,
  revision,
}: {
  readonly entry: EntryRecord;
  readonly link: Link;
  readonly revision: number;
}) => {
  const { internals } = useRoot("EntrypointView");
  const View = useTracked(entry.view.load(), "chunk_load");
  const preloaded = useTracked(
    internals.loaders.read(link, revision),
    "preload"
  );
  const { loaders } = internals;
  useLayoutEffect(() => loaders.view(link), [loaders, link]);
  // oxlint-disable-next-line react/static-components -- a module's component, loaded once and stable; not created here
  return <View params={link.params} preloaded={preloaded} />;
};

const LayoutContent = ({
  activeChild,
  children,
  layout,
}: {
  readonly layout: LazyModule<SiblingProps["layout.tsx"]>;
  readonly activeChild: EntrypointDeclaration<unknown, unknown> | null;
  readonly children: ReactNode;
}) => {
  const Layout = useTracked(layout.load(), "chunk_load");
  // oxlint-disable-next-line react/static-components -- a module's component, loaded once and stable; not created here
  return <Layout activeChild={activeChild}>{children}</Layout>;
};

/**
 * One link's entrypoint: its view under every ancestor `layout.tsx`, each behind an error boundary (the entry's
 * `error.tsx`, or the default) and a Suspense boundary showing the nearest `loading.tsx`. The view reads its
 * chunk and its loader value with `use`, per slot revision.
 */
export const EntrypointView = ({
  link,
  revision,
  scope,
}: {
  readonly link: Link;
  readonly revision: number;
  readonly scope: GuardScope;
}) => {
  const { app, internals } = useRoot("EntrypointView");
  const { catalog } = app;
  const entry = entryOf(catalog, link);
  if (entry === null) {
    return null;
  }
  const report = (error: unknown) => {
    const phase = phaseOf(error);
    internals.report({
      entrypointId: entry.id,
      error,
      phase,
      surface: link.surface,
      ...(phase === "preload" ? { source: "loader" as const } : {}),
    });
  };
  const Loading = loadingOf(catalog, entry);
  // oxlint-disable-next-line react/static-components -- a module's component, loaded once and stable; not created here
  const fallback = Loading === null ? null : <Loading />;
  const Fallback = entry.errorView?.Component ?? DefaultErrorView;
  let content: ReactNode = (
    <EntrypointBoundary
      Fallback={Fallback}
      failed="view"
      onCaught={report}
      onRetry={() => {
        internals.loaders.retry(link);
        entry.view.retry();
      }}
      resetKey={link}
    >
      <Suspense fallback={fallback}>
        <ViewContent entry={entry} link={link} revision={revision} />
      </Suspense>
    </EntrypointBoundary>
  );
  // Layouts wrap from the entry outwards, so the outermost ancestor's layout ends up outside.
  for (const [depth, id] of [...entry.path.entries()].toReversed()) {
    const layout = recordById(catalog, id)?.layout;
    if (layout === undefined) {
      continue;
    }
    const childId = entry.path[depth + 1];
    const child =
      childId === undefined
        ? null
        : (recordById(catalog, childId)?.handle ?? null);
    content = (
      <EntrypointBoundary
        Fallback={Fallback}
        failed="layout"
        onCaught={report}
        onRetry={() => layout.retry()}
        resetKey={link}
      >
        <Suspense fallback={fallback}>
          <LayoutContent activeChild={child} layout={layout}>
            {content}
          </LayoutContent>
        </Suspense>
      </EntrypointBoundary>
    );
  }
  return <ScopeContext value={scope}>{content}</ScopeContext>;
};
