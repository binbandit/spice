// Resource stores: single-flight reads, supersession, classified failures, freshness, writes.
import { describe, expect, test } from "bun:test";

import type { ResourceSpec, ResourceStore } from "@/impl/types";
import { deferred, flushMicrotasks } from "@/support/async";
import type { Deferred } from "@/support/async";
import { manualClock } from "@/support/clock";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";

const { ClassifiedFailure, createResourceStore, valueOf } = impl.core;

/** A resource whose reads are answered by hand, in call order. */
const manualResource = <T>(options: Omit<ResourceSpec<T>, "read"> = {}) => {
  const reads: (Deferred<T | null | undefined> & {
    readonly signal: AbortSignal;
  })[] = [];
  const resource = createResourceStore<T>({
    ...options,
    read: (signal) => {
      const read = { ...deferred<T | null | undefined>(), signal };
      reads.push(read);
      return read.promise;
    },
  });
  const answer = async (index: number, value: T | null | undefined) => {
    reads[index]?.resolve(value);
    await flushMicrotasks();
  };
  const fail = async (index: number, error: unknown) => {
    reads[index]?.reject(error);
    await flushMicrotasks();
  };
  return { answer, fail, reads, resource };
};

const statuses = <T>(resource: ResourceStore<T>) => {
  const seen: string[] = [];
  resource.snapshots.holdCommits(() =>
    seen.push(resource.snapshots.get().status)
  );
  return seen;
};

describe("reads", () => {
  test("a new resource starts loading", () => {
    const { resource } = manualResource<number>();
    expect(resource.snapshots.get()).toEqual({ status: "loading" });
  });

  test("15. two concurrent loads share one read", async () => {
    const { answer, reads, resource } = manualResource<number>();
    const first = resource.load();
    const second = resource.load();
    expect(reads).toHaveLength(1);
    await answer(0, 7);
    await Promise.all([first, second]);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 7 });
  });

  test("after the first install, load without freshMs does not read again", async () => {
    const { answer, reads, resource } = manualResource<number>();
    resource.load();
    await answer(0, 1);
    await resource.load();
    expect(reads).toHaveLength(1);
  });

  test("16. refresh aborts the in-flight read and drops its late result", async () => {
    const { answer, reads, resource } = manualResource<string>();
    resource.load();
    resource.refresh();
    expect(reads).toHaveLength(2);
    expect(reads[0]?.signal.aborted).toBe(true);
    expect(reads[1]?.signal.aborted).toBe(false);
    await answer(1, "fresh");
    await answer(0, "late");
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "fresh",
    });
  });

  test("refresh after a value shows loading with the previous value", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, "one");
    resource.refresh();
    expect(resource.snapshots.get()).toEqual({
      previous: "one",
      status: "loading",
    });
    await answer(1, "two");
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: "two" });
  });

  test("18. a read resolving null or undefined installs empty", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, null);
    expect(resource.snapshots.get()).toEqual({ status: "empty" });
    resource.refresh();
    await answer(1, undefined);
    expect(resource.snapshots.get()).toEqual({ status: "empty" });
  });
});

describe("invalidation and quiet refresh", () => {
  test("invalidating three times lets the original load settle and schedules just one quiet read", async () => {
    const { answer, reads, resource } = manualResource<number>();
    const seen = statuses(resource);
    const first = resource.load();
    resource.invalidate();
    resource.invalidate();
    resource.invalidate();
    expect(reads).toHaveLength(1);
    expect(reads[0]?.signal.aborted).toBe(false);
    await answer(0, 1);
    await first;
    expect(reads).toHaveLength(2);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 1 });
    await answer(1, 2);
    expect(seen).toEqual(["ready", "ready"]);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 2 });
    expect(reads).toHaveLength(2);
  });

  test("an invalidation inside read belongs to the read being started", async () => {
    let calls = 0;
    const second = deferred<number>();
    const resource = createResourceStore<number>({
      read: () => {
        calls += 1;
        if (calls === 1) {
          resource.invalidate();
          return Promise.resolve(1);
        }
        return second.promise;
      },
    });
    await resource.refresh();
    expect(calls).toBe(2);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 1 });
    second.resolve(2);
    await flushMicrotasks();
    expect(calls).toBe(2);
  });

  test("quiet refresh supersedes an active read without publishing loading", async () => {
    const { answer, reads, resource } = manualResource<number>();
    resource.ingest(1);
    await flushMicrotasks();
    const seen = statuses(resource);
    const first = resource.refresh({ quiet: true });
    const second = resource.refresh({ quiet: true });
    expect(reads[0]?.signal.aborted).toBe(true);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 1 });
    await answer(0, 2);
    await answer(1, 3);
    await Promise.all([first, second]);
    expect(seen).toEqual(["ready"]);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 3 });
  });

  test("an equal follow-up renews freshness without changing the ready snapshot", async () => {
    const clock = manualClock();
    const { answer, reads, resource } = manualResource<{ id: number }>({
      clock,
      freshMs: 100,
      quietRevalidation: { isSameValue: (a, b) => a.id === b.id },
    });
    const seen = statuses(resource);
    const first = resource.load();
    resource.invalidate();
    await answer(0, { id: 1 });
    await first;
    const ready = resource.snapshots.get();
    clock.advance(80);
    await answer(1, { id: 1 });
    clock.advance(30);
    const load = resource.load();
    expect(reads).toHaveLength(2);
    await load;
    expect(resource.snapshots.get()).toBe(ready);
    expect(seen).toEqual(["ready"]);
  });

  test("a classified failure stays visible during the follow-up even without a previous value", async () => {
    const { answer, reads, resource } = manualResource<number>();
    const seen = statuses(resource);
    const first = resource.load();
    resource.invalidate();
    reads[0]?.reject(new ClassifiedFailure({ code: "offline" }));
    await first;
    expect(reads).toHaveLength(2);
    expect(resource.snapshots.get().status).toBe("failed");
    await answer(1, 1);
    expect(seen).toEqual(["failed", "ready"]);
  });

  test("an unclassified exception rejects the original load without retrying", async () => {
    const { answer, reads, resource } = manualResource<number>();
    const first = resource.load();
    resource.invalidate();
    const bug = new TypeError("bug");
    reads[0]?.reject(bug);
    await expect(first).rejects.toBe(bug);
    expect(reads).toHaveLength(1);
    const retry = resource.load();
    await answer(1, 2);
    await retry;
    expect(reads).toHaveLength(2);
  });

  test("idle invalidation follows heal and does nothing when untouched or disposed", async () => {
    const { answer, fail, reads, resource } = manualResource<number>();
    resource.invalidate();
    expect(reads).toHaveLength(0);
    resource.ingest(1);
    resource.invalidate();
    expect(resource.snapshots.get()).toEqual({
      previous: 1,
      status: "loading",
    });
    await answer(0, null);
    resource.invalidate();
    await fail(1, new ClassifiedFailure({ code: "offline" }));
    resource.invalidate();
    await answer(2, 2);
    resource.dispose();
    resource.invalidate();
    expect(reads).toHaveLength(3);
  });

  for (const operation of [
    "reset",
    "expire",
    "dispose",
    "ingest",
    "write",
    "settleWrite",
    "refresh",
  ] as const) {
    test(`${operation} discards the superseded read's invalidation`, async () => {
      const { answer, reads, resource } = manualResource<number>();
      const first = resource.load();
      resource.invalidate();
      if (operation === "write" || operation === "settleWrite") {
        await resource[operation](() => 2);
      } else if (operation === "ingest") {
        resource.ingest(2);
      } else {
        void resource[operation]();
      }
      expect(reads[0]?.signal.aborted).toBe(true);
      if (operation === "refresh") {
        await answer(1, 2);
      }
      await answer(0, 1);
      await first;
      expect(reads).toHaveLength(operation === "refresh" ? 2 : 1);
    });
  }

  for (const operation of ["write", "refresh", "expire"] as const) {
    test(`a settle listener calling ${operation} supersedes the queued follow-up`, async () => {
      const { answer, reads, resource } = manualResource<number>();
      const off = resource.onSettle(() => {
        off();
        if (operation === "write") {
          void resource.write(() => 2);
        } else {
          void resource[operation]();
        }
      });
      const first = resource.load();
      resource.invalidate();
      await answer(0, 1);
      await first;
      if (operation === "refresh") {
        expect(reads[1]?.signal.aborted).toBe(false);
        await answer(1, 2);
      }
      expect(reads).toHaveLength(operation === "refresh" ? 2 : 1);
      expect(resource.snapshots.get()).toEqual({
        status: "ready",
        value: operation === "expire" ? 1 : 2,
      });
    });
  }
});

describe("failures", () => {
  test("17. a plain Error rejects load and installs no failed snapshot", async () => {
    const { reads, resource } = manualResource<number>();
    const loading = resource.load();
    const bug = new TypeError("bug");
    reads[0]?.reject(bug);
    await expect(loading).rejects.toBe(bug);
    expect(resource.snapshots.get().status).toBe("loading");
  });

  test("17. a ClassifiedFailure installs failed and keeps the previous value by default", async () => {
    const { answer, fail, resource } = manualResource<number>();
    resource.load();
    await answer(0, 1);
    resource.refresh();
    await fail(1, new ClassifiedFailure({ code: "offline" }));
    expect(resource.snapshots.get()).toEqual({
      failure: { code: "offline" },
      previous: 1,
      status: "failed",
    });
  });

  test("a ClassifiedFailure before any value installs failed without previous", async () => {
    const { fail, resource } = manualResource<number>();
    resource.load();
    await fail(0, new ClassifiedFailure({ code: "offline", retryInMs: 5 }));
    expect(resource.snapshots.get()).toEqual({
      failure: { code: "offline", retryInMs: 5 },
      status: "failed",
    });
  });

  test("a failurePolicy that retains nothing drops the previous value", async () => {
    const { answer, fail, resource } = manualResource<number>({
      failurePolicy: { retain: () => null },
    });
    resource.load();
    await answer(0, 1);
    resource.refresh();
    await fail(1, new ClassifiedFailure({ code: "gone" }));
    expect(resource.snapshots.get()).toEqual({
      failure: { code: "gone" },
      status: "failed",
    });
  });

  test("17. a code listed in unavailableCodes installs unavailable with that code as reason", async () => {
    const { fail, resource } = manualResource<number>({
      unavailableCodes: ["not-signed-in"],
    });
    resource.load();
    await fail(0, new ClassifiedFailure({ code: "not-signed-in" }));
    expect(resource.snapshots.get()).toEqual({
      reason: "not-signed-in",
      status: "unavailable",
    });
  });

  test("ClassifiedFailure carries its failure, and its message defaults to the code", () => {
    const failure = new ClassifiedFailure({ code: "quota", limit: 3 });
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe("ClassifiedFailure");
    expect(failure.message).toBe("quota");
    expect(failure.failure).toEqual({ code: "quota", limit: 3 });
    expect(new ClassifiedFailure({ code: "quota" }, "Over quota").message).toBe(
      "Over quota"
    );
  });

  test("readObserver hears successes and classified failures, not unavailable codes", async () => {
    const log: string[] = [];
    const { answer, fail, resource } = manualResource<number>({
      readObserver: {
        noteFailure: (failure) => log.push(`failure:${failure.code}`),
        noteSuccess: () => log.push("success"),
      },
      unavailableCodes: ["signed-out"],
    });
    resource.load();
    await answer(0, 1);
    resource.refresh();
    await fail(1, new ClassifiedFailure({ code: "offline" }));
    resource.refresh();
    await fail(2, new ClassifiedFailure({ code: "signed-out" }));
    expect(log).toEqual(["success", "failure:offline"]);
  });
});

describe("freshness", () => {
  test("18. within freshMs a second load does not read; after it, load revalidates quietly", async () => {
    const clock = manualClock();
    const { answer, reads, resource } = manualResource<number>({
      clock,
      freshMs: 1000,
    });
    resource.load();
    await answer(0, 1);
    clock.advance(999);
    await resource.load();
    expect(reads).toHaveLength(1);
    clock.advance(1);
    const seen = statuses(resource);
    resource.load();
    expect(reads).toHaveLength(2);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 1 });
    await answer(1, 2);
    expect(seen).toEqual(["ready"]);
    expect(resource.snapshots.get()).toEqual({ status: "ready", value: 2 });
  });

  test("expire makes a fresh value stale so the next load reads", async () => {
    const clock = manualClock();
    const { answer, reads, resource } = manualResource<number>({
      clock,
      freshMs: 1000,
    });
    resource.load();
    await answer(0, 1);
    resource.expire();
    resource.load();
    expect(reads).toHaveLength(2);
  });

  test("19. quietRevalidation: refresh shows no loading snapshot and an equal value keeps the same snapshot", async () => {
    const { answer, resource } = manualResource<{ id: number }>({
      quietRevalidation: {
        isSameValue: (previous, next) => previous.id === next.id,
      },
    });
    resource.load();
    await answer(0, { id: 1 });
    const ready = resource.snapshots.get();
    const version = resource.snapshots.version();
    resource.refresh();
    expect(resource.snapshots.get()).toBe(ready);
    await answer(1, { id: 1 });
    expect(resource.snapshots.get()).toBe(ready);
    expect(resource.snapshots.version()).toBe(version);
    resource.refresh();
    await answer(2, { id: 2 });
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: { id: 2 },
    });
  });
});

describe("heal", () => {
  test("heal on a resource that never loaded does not read", async () => {
    const { reads, resource } = manualResource<number>();
    resource.heal();
    await flushMicrotasks();
    expect(reads).toHaveLength(0);
  });

  test("heal re-reads a failed or empty resource", async () => {
    const { answer, fail, reads, resource } = manualResource<number>();
    resource.load();
    await fail(0, new ClassifiedFailure({ code: "offline" }));
    resource.heal();
    expect(reads).toHaveLength(2);
    await answer(1, null);
    resource.heal();
    expect(reads).toHaveLength(3);
  });

  test("heal re-reads a resource that holds a value, loudly", async () => {
    const { answer, reads, resource } = manualResource<number>();
    resource.load();
    await answer(0, 1);
    resource.heal();
    expect(reads).toHaveLength(2);
    expect(resource.snapshots.get()).toEqual({
      previous: 1,
      status: "loading",
    });
  });

  test("heal does nothing while nothing is installed and the resource is unavailable", async () => {
    const { fail, reads, resource } = manualResource<number>({
      unavailableCodes: ["signed-out"],
    });
    resource.load();
    await fail(0, new ClassifiedFailure({ code: "signed-out" }));
    resource.heal();
    await flushMicrotasks();
    expect(reads).toHaveLength(1);
  });

  test("heal re-reads an unavailable resource that installed a value before", async () => {
    const { answer, fail, reads, resource } = manualResource<number>({
      unavailableCodes: ["signed-out"],
    });
    resource.load();
    await answer(0, 1);
    resource.refresh();
    await fail(1, new ClassifiedFailure({ code: "signed-out" }));
    resource.heal();
    expect(reads).toHaveLength(3);
  });

  test("heal joins an in-flight read instead of superseding it", async () => {
    const { answer, reads, resource } = manualResource<number>();
    resource.load();
    await answer(0, 1);
    resource.refresh();
    resource.heal();
    expect(reads).toHaveLength(2);
    expect(reads[1]?.signal.aborted).toBe(false);
  });
});

describe("writes and pushes", () => {
  test("20. write installs its result and resolves with it", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, "server");
    const written = resource.write(() => "local");
    await expect(written).resolves.toBe("local");
    await flushMicrotasks();
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "local",
    });
  });

  test("20. a failed write re-reads and rethrows", async () => {
    const { answer, reads, resource } = manualResource<string>();
    resource.load();
    await answer(0, "server");
    const failure = new Error("write failed");
    await expect(
      resource.write(() => {
        throw failure;
      })
    ).rejects.toBe(failure);
    expect(reads).toHaveLength(2);
    await answer(1, "reread");
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "reread",
    });
  });

  test("write supersedes an in-flight read", async () => {
    const { answer, reads, resource } = manualResource<string>();
    resource.load();
    await resource.write(() => "written");
    expect(reads[0]?.signal.aborted).toBe(true);
    await answer(0, "late read");
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "written",
    });
  });

  test("settleWrite turns a ClassifiedFailure into a failed snapshot instead of throwing", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, "server");
    await resource.settleWrite(() =>
      Promise.reject(new ClassifiedFailure({ code: "conflict" }))
    );
    expect(resource.snapshots.get()).toEqual({
      failure: { code: "conflict" },
      previous: "server",
      status: "failed",
    });
  });

  test("settleWrite rethrows a plain Error", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, "server");
    const bug = new Error("bug");
    await expect(resource.settleWrite(() => Promise.reject(bug))).rejects.toBe(
      bug
    );
  });

  test("ingest installs a pushed value and drops the in-flight read", async () => {
    const { answer, reads, resource } = manualResource<string>();
    resource.load();
    resource.ingest("pushed");
    expect(reads[0]?.signal.aborted).toBe(true);
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "pushed",
    });
    await answer(0, "late");
    expect(resource.snapshots.get()).toEqual({
      status: "ready",
      value: "pushed",
    });
    resource.ingest(null);
    expect(resource.snapshots.get()).toEqual({ status: "empty" });
  });

  test("reset returns to loading", async () => {
    const { answer, resource } = manualResource<string>();
    resource.load();
    await answer(0, "one");
    resource.reset();
    expect(resource.snapshots.get()).toEqual({ status: "loading" });
  });
});

describe("commit kinds", () => {
  test("loading snapshots publish as default; settled snapshots publish as transitions by default", async () => {
    const { answer, resource } = manualResource<number>();
    resource.load();
    await answer(0, 1);
    const { commits } = recordCommits(resource.snapshots);
    resource.refresh();
    await answer(1, 2);
    resource.ingest(3);
    await flushMicrotasks();
    expect(commits.map((commit) => [commit.kind, commit.value.status])).toEqual(
      [
        ["default", "loading"],
        ["transition", "ready"],
        ["transition", "ready"],
      ]
    );
  });

  test("commit.settle and commit.ingest can make settles and pushes default commits", async () => {
    const { answer, resource } = manualResource<number>({
      commit: { ingest: "default", settle: "default" },
    });
    const { commits } = recordCommits(resource.snapshots);
    resource.load();
    await answer(0, 1);
    resource.ingest(2);
    expect(commits.map((commit) => commit.kind)).toEqual([
      "default",
      "default",
    ]);
  });
});

describe("settling", () => {
  test("onSettle hears settled snapshots only", async () => {
    const { answer, resource } = manualResource<number>();
    const settled: string[] = [];
    resource.onSettle((snapshot) => settled.push(snapshot.status));
    resource.load();
    await answer(0, 1);
    resource.refresh();
    await answer(1, null);
    expect(settled).toEqual(["ready", "empty"]);
  });

  test("promise() loads and resolves with the settled snapshot", async () => {
    const { answer, reads, resource } = manualResource<number>();
    const pending = resource.promise();
    expect(pending.status).toBe("pending");
    expect(reads).toHaveLength(1);
    await answer(0, 4);
    await expect(Promise.resolve(pending)).resolves.toEqual({
      status: "ready",
      value: 4,
    });
    expect(resource.promise().status).toBe("fulfilled");
  });

  test("dispose drops late results and calls onDispose once", async () => {
    let disposed = 0;
    const { answer, reads, resource } = manualResource<number>({
      onDispose: () => {
        disposed += 1;
      },
    });
    resource.load();
    resource.dispose();
    resource.dispose();
    expect(reads[0]?.signal.aborted).toBe(true);
    await answer(0, 1);
    expect(resource.snapshots.get().status).toBe("loading");
    expect(disposed).toBe(1);
  });
});

describe("valueOf", () => {
  test("valueOf reads ready values and previous values, else null", () => {
    expect(valueOf({ status: "ready", value: 1 })).toBe(1);
    expect(valueOf({ previous: 2, status: "loading" })).toBe(2);
    expect(
      valueOf({ failure: { code: "x" }, previous: 3, status: "failed" })
    ).toBe(3);
    expect(valueOf({ status: "loading" })).toBeNull();
    expect(valueOf({ status: "empty" })).toBeNull();
    expect(valueOf({ reason: "x", status: "unavailable" })).toBeNull();
  });
});
