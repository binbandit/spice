import type { Catalog } from "@/catalog/catalog";
import type { PreloadCause } from "@/entrypoints/types";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { entryOf } from "@/runtime/context";
import type { ViewLoad } from "@/runtime/loader-run";
import { LoaderRun } from "@/runtime/loader-run";
import { Tracked } from "@/tracked";

interface Viewers {
  count: number;
  revision: number;
  release: (() => void) | undefined;
}

interface Shown {
  readonly revision: number;
  readonly run: LoaderRun;
}

const nothingToLoad = Tracked.fulfilled<ViewLoad>({
  kind: "value",
  value: undefined,
});

/** Settled runs that no view reads (prepared links nobody opened) are kept up to this many, the newest ones. */
const MAX_UNREAD_RUNS = 50;

/**
 * Loader runs per link text. An open reuses a run only while it is in flight, so it always shows fresh data; a prepare
 * also reuses one that has a value. Views read per slot revision, so a newer run never replaces what a committed view
 * shows until the slot commits again.
 */
export class LoaderCache {
  readonly #catalog: Catalog;
  readonly #deps: unknown;
  readonly #latest = new Map<string, LoaderRun>();
  readonly #shown = new Map<string, Shown>();
  readonly #tabs = new Map<
    LoaderRun,
    { readonly link: Link; readonly release: () => void }
  >();
  readonly #viewers = new Map<string, Viewers>();
  // Links without a text (params that are not plain data) still need a stable key while they live.
  readonly #anonymous = new WeakMap<Link, string>();
  #anonymousCount = 0;

  constructor(catalog: Catalog, deps: unknown) {
    this.#catalog = catalog;
    this.#deps = deps;
  }

  /** A run for `link` (the in-flight one, or a new one); null when its entrypoint has no loader. */
  start(link: Link, cause: PreloadCause): LoaderRun | null {
    const shape = entryOf(this.#catalog, link)?.shape;
    if (shape?.loader === undefined) {
      return null;
    }
    const key = this.#keyOf(link);
    const latest = this.#latest.get(key);
    if (latest !== undefined && latest.outcome === null) {
      return latest;
    }
    const run = new LoaderRun(
      (signal) => shape.loader?.(link, { cause, deps: this.#deps, signal }),
      (abandoned) => {
        if (this.#latest.get(key) === abandoned) {
          this.#latest.delete(key);
        }
      }
    );
    this.#latest.delete(key);
    this.#latest.set(key, run);
    if (run.outcome === null) {
      void run.settled.then(() => this.#dropUnread());
    } else {
      this.#dropUnread();
    }
    return run;
  }

  /** A run for a hover or `prepare` of `link`: the one there is when it has a value or is in flight, or a new one. */
  prepare(link: Link, cause: PreloadCause): LoaderRun | null {
    const latest = this.#latest.get(this.#keyOf(link));
    return latest?.outcome?.kind === "value" ? latest : this.start(link, cause);
  }

  #dropUnread(): void {
    const unread = [...this.#latest].filter(
      ([key, { outcome }]) =>
        outcome !== null && !this.#shown.has(key) && !this.#viewers.has(key)
    );
    for (const [key] of unread.slice(0, -MAX_UNREAD_RUNS)) {
      this.#latest.delete(key);
    }
  }

  /** A tab owns its request only once the row accepts it. A kept view must also read the new result. */
  openTab(link: Link): void {
    const run = this.start(link, "open");
    if (run === null) {
      return;
    }
    // Invalidating the cached value must not reset a mounted tile's revision.
    const viewers = this.#viewers.get(this.#keyOf(link));
    if (viewers !== undefined) {
      viewers.revision += 1;
    }
    if (run.outcome === null && !this.#tabs.has(run)) {
      this.#tabs.set(run, { link, release: run.own() });
      void run.settled.then(() => this.#tabs.delete(run));
    }
  }

  pruneTabs(present: (link: Link) => boolean): void {
    for (const [run, { link, release }] of this.#tabs) {
      if (!present(link)) {
        this.#tabs.delete(run);
        const key = this.#keyOf(link);
        if (this.#shown.get(key)?.run === run) {
          this.#shown.delete(key);
        }
        release();
      }
    }
  }

  tileRevision(link: Link): number {
    return this.#viewers.get(this.#keyOf(link))?.revision ?? 0;
  }

  /** What a view at `revision` of its slot reads: the same thenable until the revision moves. */
  read(link: Link, revision: number): Tracked<ViewLoad> {
    const key = this.#keyOf(link);
    const shown = this.#shown.get(key);
    if (shown !== undefined && shown.revision === revision) {
      return shown.run.value;
    }
    const run = this.#latest.get(key) ?? this.start(link, "open");
    if (run === null) {
      return nothingToLoad;
    }
    this.#shown.set(key, { revision, run });
    const viewers = this.#viewers.get(key);
    if (viewers !== undefined) {
      this.#hold(viewers, run);
    }
    return run.value;
  }

  /** The view may mount before its chunk loads, or read a new run after a retry. */
  #hold(viewers: Viewers, run: LoaderRun | undefined): void {
    const previous = viewers.release;
    viewers.release = run?.outcome === null ? run.own() : undefined;
    previous?.();
  }

  /**
   * Counts a mounted view of `link`. Once none is left (a microtask later, so StrictMode's remount and a keyed
   * remount keep it), its settled value is dropped and a later view runs the loader again.
   */
  view(link: Link): () => void {
    const key = this.#keyOf(link);
    const viewers = this.#viewers.get(key) ?? {
      count: 0,
      release: undefined,
      revision: 0,
    };
    this.#viewers.set(key, viewers);
    viewers.count += 1;
    if (viewers.count === 1) {
      this.#hold(viewers, this.#latest.get(key));
    }
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      viewers.count -= 1;
      if (viewers.count === 0) {
        queueMicrotask(() => this.#evictUnviewed(key));
      }
    };
  }

  #evictUnviewed(key: string): void {
    const viewers = this.#viewers.get(key);
    if (viewers?.count !== 0) {
      return;
    }
    this.#viewers.delete(key);
    this.#shown.delete(key);
    viewers.release?.();
    if (this.#latest.get(key)?.outcome !== null) {
      this.#latest.delete(key);
    }
  }

  /** Forgets a run of `link` that ended without a value (an error view's retry); a value stays cached. */
  retry(link: Link): void {
    const key = this.#keyOf(link);
    // A later prepare may have a value already, while the view still shows the failure.
    const outcome = (this.#shown.get(key)?.run ?? this.#latest.get(key))
      ?.outcome;
    if (outcome !== undefined && outcome !== null && outcome.kind !== "value") {
      this.invalidate(link);
    }
  }

  /** Forgets the cached result of `target` (a link or its text): the next read runs the loader again. */
  invalidate(target: Link | string): void {
    const key = typeof target === "string" ? target : this.#keyOf(target);
    const latest = this.#latest.get(key);
    this.#latest.delete(key);
    this.#shown.delete(key);
    if (latest !== undefined && latest.outcome === null) {
      latest.controller.abort();
    }
  }

  #keyOf(link: Link): string {
    const text = locationText(link);
    if (text !== null) {
      return text;
    }
    let key = this.#anonymous.get(link);
    if (key === undefined) {
      this.#anonymousCount += 1;
      key = `\u0000anonymous-${this.#anonymousCount}`;
      this.#anonymous.set(link, key);
    }
    return key;
  }
}
