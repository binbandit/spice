import type { Commit, HoldableStore } from "@/impl/types";

/** Subscribes to commits (as an observer) and records each `{ kind, version }` with the value read at publish time. */
export const recordCommits = <T>(store: HoldableStore<T>) => {
  const commits: (Commit & { readonly value: T })[] = [];
  const stop = store.subscribeCommits((commit) => {
    commits.push({
      kind: commit.kind,
      value: store.get(),
      version: commit.version,
    });
  });
  return { commits, stop };
};
