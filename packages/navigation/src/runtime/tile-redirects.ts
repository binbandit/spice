import { locationText, sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import type { Redirect } from "@/links/outcomes";
import type { Attempt } from "@/runtime/attempt";
import { entryOf } from "@/runtime/context";
import { openLink } from "@/runtime/open";
import {
  MAX_REDIRECT_HOPS,
  RedirectLimitError,
} from "@/runtime/redirect-limit-error";
import { RedirectTargetFailedError } from "@/runtime/redirect-target-failed-error";
import { RedirectTargetUnavailableError } from "@/runtime/redirect-target-unavailable-error";
import { RetargetDeclinedError } from "@/runtime/retarget-declined-error";
import type { TilesCore } from "@/tiles/core";
import { planTabChange, rowsWith } from "@/tiles/tab-changes";

interface Operation {
  readonly participants: Map<string, (error: Error) => void>;
  attempt: Attempt | null;
}

/** Mounted tiles redirect after commit. All copies of the same handoff share one confirmation and one result. */
export class TileRedirects {
  readonly #core: TilesCore;
  readonly #operations = new Map<string, Operation>();
  readonly #hops = new Map<
    string,
    { readonly link: Link; readonly count: number }
  >();

  constructor(core: TilesCore) {
    this.#core = core;
  }

  settle(link: Link): void {
    if (this.#hops.size > 0) {
      this.#hops.delete(locationText(link) ?? "");
    }
  }

  prune(): void {
    for (const [text, { link }] of this.#hops) {
      if (rowsWith(this.#core, link).length === 0) {
        this.#hops.delete(text);
      }
    }
  }

  join(
    source: Link,
    redirect: Redirect,
    id: string,
    fail: (error: Error) => void
  ): () => void {
    const key = JSON.stringify([
      locationText(source),
      locationText(redirect.link),
    ]);
    const existing = this.#operations.get(key);
    const operation: Operation = existing ?? {
      attempt: null,
      participants: new Map(),
    };
    operation.participants.set(id, fail);
    if (existing === undefined) {
      this.#operations.set(key, operation);
      // Wait for sibling effects and StrictMode's detach/reattach before starting any work.
      queueMicrotask(() => {
        if (operation.participants.size === 0) {
          if (this.#operations.get(key) === operation) {
            this.#operations.delete(key);
          }
          return;
        }
        void this.#run(operation, source, redirect)
          .catch((error: unknown) => {
            this.settle(source);
            const failure =
              error instanceof Error
                ? error
                : new RedirectTargetFailedError(redirect.link);
            for (const notify of operation.participants.values()) {
              notify(failure);
            }
          })
          .finally(() => {
            if (this.#operations.get(key) === operation) {
              this.#operations.delete(key);
            }
          });
      });
    }
    return () => {
      operation.participants.delete(id);
      if (operation.participants.size === 0) {
        queueMicrotask(() => {
          if (
            operation.participants.size === 0 &&
            this.#operations.get(key) === operation
          ) {
            this.#operations.delete(key);
            operation.attempt?.supersede();
          }
        });
      }
    };
  }

  async #run(
    operation: Operation,
    source: Link,
    redirect: Redirect
  ): Promise<void> {
    const core = this.#core;
    const { context } = core;
    const target = context.resolveLink(redirect.link);
    const text = locationText(target);
    const hops = (this.#hops.get(locationText(source) ?? "")?.count ?? 0) + 1;
    if (sameLink(source, target) || hops > MAX_REDIRECT_HOPS) {
      throw new RedirectLimitError(hops);
    }
    const entry = entryOf(context.catalog, target);
    if (text === null || entry === null) {
      throw new RedirectTargetUnavailableError(target);
    }
    const rows = rowsWith(core, source);
    if (rows.length === 0) {
      return;
    }
    const route = entry.tileset === true ? core.routeEntryFor(entry) : null;
    const inPlace =
      route !== null &&
      rows.every((row) => row.layout.route?.entrypointId === route.id);
    // A page outside the row may be available only in the host. Confirm departure before offering it.
    if (
      (inPlace || context.openInHost === undefined) &&
      !core.canOpen(target)
    ) {
      throw new RedirectTargetUnavailableError(target);
    }
    const plan = planTabChange(
      core,
      rows,
      source,
      inPlace ? target : null,
      inPlace ? undefined : target
    );
    const valid = () => operation.participants.size > 0 && plan.current();
    if (plan.needsConfirmation) {
      const attempt = plan.begin(inPlace ? [] : [target.surface]);
      operation.attempt = attempt;
      try {
        const allowed = await plan.confirm(attempt.signal);
        if (!attempt.current || !valid()) {
          return;
        }
        if (!allowed) {
          throw new RetargetDeclinedError(target);
        }
      } finally {
        attempt.end();
        operation.attempt = null;
      }
    }
    if (inPlace && !core.canOpen(target)) {
      throw new RedirectTargetUnavailableError(target);
    }
    if (!inPlace) {
      const outcome = await openLink(context, target, {
        cause: "open",
        command: "open",
        disposition: "here",
        history: redirect.history,
        hops,
        handoff: {
          asked: plan.asked,
          attach: (attempt) => {
            operation.attempt = attempt;
          },
          valid,
        },
      });
      if (outcome !== "presented") {
        if (valid() && operation.attempt?.current !== false) {
          if (!core.canOpen(target)) {
            throw new RedirectTargetUnavailableError(target);
          }
          throw new RedirectTargetFailedError(target);
        }
        return;
      }
    }
    if (plan.commit()) {
      context.loaders.invalidate(source);
      this.settle(source);
      if (inPlace) {
        this.#hops.set(text, { count: hops, link: target });
      }
    }
  }
}
