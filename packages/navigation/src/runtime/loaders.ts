import type { Catalog } from "@/catalog/catalog";
import type { PreloadCause } from "@/entrypoints/types";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { entryOf } from "@/runtime/context";
import type { ViewLoad } from "@/runtime/loader-run";
import { LoaderRun } from "@/runtime/loader-run";
import { Tracked } from "@/tracked";

interface Shown {
  readonly revision: number;
  readonly run: LoaderRun;
}

const nothingToLoad = Tracked.fulfilled<ViewLoad>({
  kind: "value",
  value: undefined,
});

/**
 * Loader runs per link text. An open or prepare reuses a run only while it is in flight; a settled run stays for
 * the views reading it. Views read per slot revision, so a newer run (a prepare) never replaces what a committed
 * view shows until the slot commits again.
 */
export class LoaderCache {
  readonly #catalog: Catalog;
  readonly #deps: unknown;
  readonly #latest = new Map<string, LoaderRun>();
  readonly #shown = new Map<string, Shown>();
  readonly #viewers = new Map<string, number>();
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
    this.#latest.set(key, run);
    return run;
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
    return run.value;
  }

  /**
   * Counts a mounted view of `link`. Once none is left (a microtask later, so StrictMode's remount and a keyed
   * remount keep it), its settled value is dropped and a later view runs the loader again.
   */
  view(link: Link): () => void {
    const key = this.#keyOf(link);
    this.#viewers.set(key, (this.#viewers.get(key) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const left = (this.#viewers.get(key) ?? 1) - 1;
      this.#viewers.set(key, left);
      if (left === 0) {
        queueMicrotask(() => this.#evictUnviewed(key));
      }
    };
  }

  #evictUnviewed(key: string): void {
    if ((this.#viewers.get(key) ?? 0) > 0) {
      return;
    }
    this.#viewers.delete(key);
    this.#shown.delete(key);
    if (this.#latest.get(key)?.outcome !== null) {
      this.#latest.delete(key);
    }
  }

  /** Forgets a run of `link` that ended without a value (an error view's retry); a value stays cached. */
  retry(link: Link): void {
    const outcome = this.#latest.get(this.#keyOf(link))?.outcome;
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
