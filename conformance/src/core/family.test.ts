// Store families: membership snapshots, lazy members, keep/collect, member observation.
import { describe, expect, test } from "bun:test";

import type { DisposableStore, Store, StoreFamily } from "@/impl/types";
import { flushMicrotasks } from "@/support/async";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";

const {
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  familyText,
  memberOf,
  storeFamily,
} = impl.core;

type Notes = Store<StoreFamily<string, Store<string>>>;

const notesFamily = (): Notes =>
  createStore(
    storeFamily({
      create: ({ text }) => createStore("", { name: `notes:${text}` }),
    }),
    { name: "notes" }
  );

describe("membership", () => {
  test("21. memberOf twice returns the same member and the parent publishes once", () => {
    const notes = notesFamily();
    const { commits } = recordCommits(notes);
    const first = memberOf(notes, "a", { commit: "default" });
    const second = memberOf(notes, "a", { commit: "default" });
    expect(second).toBe(first);
    expect(notes.version()).toBe(1);
    expect(commits.map((commit) => commit.kind)).toEqual(["default"]);
    expect(notes.get().has("a")).toBe(true);
  });

  test("memberOf without a commit option publishes the parent as a default commit", () => {
    const notes = notesFamily();
    const { commits } = recordCommits(notes);
    memberOf(notes, "a");
    expect(commits.map((commit) => commit.kind)).toEqual(["default"]);
  });

  test("memberOf with a transition commit publishes the parent on a microtask", async () => {
    const notes = notesFamily();
    const { commits } = recordCommits(notes);
    memberOf(notes, "a", { commit: "transition" });
    expect(notes.get().has("a")).toBe(true);
    expect(commits).toEqual([]);
    await flushMicrotasks();
    expect(commits.map((commit) => commit.kind)).toEqual(["transition"]);
  });

  test("22. an older membership snapshot does not see members created after it", () => {
    const notes = notesFamily();
    memberOf(notes, "a");
    const before = notes.get();
    memberOf(notes, "b");
    const after = notes.get();
    expect(before).not.toBe(after);
    expect([before.has("b"), before.peek("b"), before.size]).toEqual([
      false,
      null,
      1,
    ]);
    expect([after.has("b"), after.size, after.keys()]).toEqual([
      true,
      2,
      ["a", "b"],
    ]);
    expect(after.peek("b")).toBe(memberOf(notes, "b"));
  });

  test("members are created lazily with their key, text and seed", () => {
    const created: unknown[] = [];
    const family = createStore(
      storeFamily<{ id: number }, Store<string>>({
        create: (context) => {
          created.push(context);
          return createStore(String(context.seed), {
            name: `rows:${context.text}`,
          });
        },
        key: (key) => `row-${key.id}`,
      }),
      { name: "rows" }
    );
    expect(created).toEqual([]);
    const member = memberOf(family, { id: 7 }, { seed: "seeded" });
    expect(created).toEqual([
      { key: { id: 7 }, seed: "seeded", text: "row-7" },
    ]);
    expect(member.get()).toBe("seeded");
    expect(member.name).toBe("rows:row-7");
    expect(family.get().inspect()).toEqual([
      { key: "row-7", name: "rows:row-7", state: "live" },
    ]);
    expect(familyText(family.get(), { id: 7 })).toBe("row-7");
  });

  test("a key that is not a string or number needs a key function", () => {
    const family = createStore(
      storeFamily<object, Store<number>>({ create: () => createStore(0) }),
      { name: "f" }
    );
    expect(() => memberOf(family, {})).toThrow(
      "storeFamily needs a key function"
    );
  });

  test("numeric keys use their decimal text", () => {
    const family = createStore(
      storeFamily<number, Store<number>>({ create: () => createStore(0) }),
      { name: "f" }
    );
    memberOf(family, 42);
    expect(family.get().keys()).toEqual([42]);
    expect(family.get().text(42)).toBe("42");
  });

  test("memberOf throws while the parent holds a snapshot that is not the latest", () => {
    const notes = notesFamily();
    const stale = notes.get();
    memberOf(notes, "a");
    notes.set(stale);
    expect(() => memberOf(notes, "b")).toThrow(
      "membership snapshot that is not the family's latest"
    );
  });

  test("familyText throws for a value that storeFamily did not build", () => {
    const fake = { kind: "store-family" } as unknown as StoreFamily<
      string,
      unknown
    >;
    expect(() => familyText(fake, "a")).toThrow(
      "familyText reads a family that storeFamily built"
    );
  });

  test("a resource member is reached through its snapshots", async () => {
    const family = createStore(
      storeFamily({
        create: ({ text }) =>
          createResourceStore({
            name: `res:${text}`,
            read: () => Promise.resolve(text.toUpperCase()),
          }),
      }),
      { name: "res" }
    );
    const member = memberOf(family, "abc");
    await member.load();
    await flushMicrotasks();
    expect(member.snapshots.get()).toEqual({ status: "ready", value: "ABC" });
  });
});

describe("collection", () => {
  test("23. without keep an unheld member is never collected", async () => {
    const notes = notesFamily();
    const member = memberOf(notes, "a");
    member.subscribe(() => {})();
    await flushMicrotasks();
    expect(notes.get().has("a")).toBe(true);
    member.set("still live");
    expect(member.get()).toBe("still live");
  });

  test("keep is asked as soon as a member is created unheld, and again each time it becomes unheld", () => {
    const asked: string[] = [];
    const family = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        keep: ({ text }) => {
          asked.push(text);
          return () => asked.push(`cancel:${text}`);
        },
      }),
      { name: "kept" }
    );
    const member = memberOf(family, "a");
    expect(asked).toEqual(["a"]);
    const stop = member.subscribe(() => {});
    expect(asked).toEqual(["a", "cancel:a"]);
    stop();
    expect(asked).toEqual(["a", "cancel:a", "a"]);
  });

  test("23. collect freezes the member, disposes it and republishes the parent as a transition", async () => {
    const kept: { collect?: () => void } = {};
    let disposed = 0;
    const family = createStore(
      storeFamily<string, DisposableStore<string>>({
        create: ({ text }) =>
          createStore("first", {
            name: `kept:${text}`,
            onDispose: () => {
              disposed += 1;
            },
          }),
        keep: (_context, collectMember) => {
          kept.collect = collectMember;
        },
      }),
      { name: "kept" }
    );
    const member = memberOf(family, "a");
    member.set("last");
    const { commits } = recordCommits(family);
    kept.collect?.();
    expect(disposed).toBe(1);
    expect(family.get().has("a")).toBe(false);
    expect(commits).toEqual([]);
    await flushMicrotasks();
    expect(commits.map((commit) => commit.kind)).toEqual(["transition"]);
    member.set("ignored");
    expect([member.get(), member.version()]).toEqual(["last", 1]);
    expect(memberOf(family, "a")).not.toBe(member);
  });

  test("collect does nothing once the member is held again", async () => {
    const kept: { collect?: () => void } = {};
    const family = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        keep: (_context, collectMember) => {
          kept.collect = collectMember;
        },
      }),
      { name: "kept" }
    );
    const member = memberOf(family, "a");
    const staleCollect = kept.collect;
    member.holdCommits(() => {});
    staleCollect?.();
    await flushMicrotasks();
    expect(family.get().has("a")).toBe(true);
  });

  test("a listener that briefly holds a member as it is added leaves one keep waiting", () => {
    const log: string[] = [];
    const kept = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        keep: () => {
          log.push("ask");
          return () => log.push("cancel");
        },
      }),
      { name: "kept" }
    );
    kept.subscribe(() => memberOf(kept, "a").subscribe(() => {})());
    memberOf(kept, "a");
    expect(log).toEqual(["ask", "cancel", "ask"]);
  });

  test("each time keep is asked it is cancelled once: when the member is held again, collected or disposed", () => {
    const log: string[] = [];
    const collects: (() => void)[] = [];
    const kept = declareStore({
      create: () => ({
        value: createStore(
          storeFamily<string, Store<number>>({
            create: () => createStore(0),
            keep: ({ text }, collectMember) => {
              collects.push(collectMember);
              const ask = `${text}${collects.length}`;
              return () => log.push(ask);
            },
          }),
          { name: "kept" }
        ),
      }),
      dependencies: [],
      name: "kept",
    });
    const stores = createStores([kept], {});
    const family = stores.get(kept).value;
    const release = memberOf(family, "a").subscribe(() => {});
    expect(log).toEqual(["a1"]);
    release();
    // The first ask is over, so its collect must not take the member from the second one.
    collects[0]?.();
    expect(family.get().has("a")).toBe(true);
    collects[1]?.();
    expect(family.get().has("a")).toBe(false);
    expect(log).toEqual(["a1", "a2"]);
    memberOf(family, "b");
    stores.dispose();
    collects[2]?.();
    expect(log).toEqual(["a1", "a2", "b3"]);
  });
});

describe("member observation", () => {
  test("24. family onObserved runs on the first observer of each member; its cleanup waits a microtask", async () => {
    const log: string[] = [];
    const family = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        onObserved: ({ text }) => {
          log.push(`observed:${text}`);
          return () => log.push(`cleanup:${text}`);
        },
      }),
      { name: "watched" }
    );
    const a = memberOf(family, "a");
    const b = memberOf(family, "b");
    const stopA = a.observeWork();
    const stopA2 = a.subscribe(() => {});
    b.observeWork();
    expect(log).toEqual(["observed:a", "observed:b"]);
    stopA();
    stopA2();
    expect(log).toEqual(["observed:a", "observed:b"]);
    await flushMicrotasks();
    expect(log).toEqual(["observed:a", "observed:b", "cleanup:a"]);
  });

  test("24. re-observing a member before the microtask keeps it observed", async () => {
    const log: string[] = [];
    const family = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        onObserved: ({ text }) => {
          log.push(`observed:${text}`);
          return () => log.push(`cleanup:${text}`);
        },
      }),
      { name: "watched" }
    );
    const member = memberOf(family, "a");
    member.observeWork()();
    member.observeWork();
    await flushMicrotasks();
    expect(log).toEqual(["observed:a"]);
  });

  test("holding a member's commits does not observe it", () => {
    const log: string[] = [];
    const family = createStore(
      storeFamily<string, Store<number>>({
        create: () => createStore(0),
        onObserved: () => {
          log.push("observed");
        },
      }),
      { name: "watched" }
    );
    memberOf(family, "a").holdCommits(() => {});
    expect(log).toEqual([]);
  });
});
