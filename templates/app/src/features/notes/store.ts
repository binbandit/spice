// Everything the app knows about notes. Screens read it; only this file talks to the notes edge.
import {
  contentEquals,
  createResourceStore,
  createStore,
  declareStore,
  memberOf,
  storeFamily,
} from "@usespice/core";
import type { MemberContext } from "@usespice/core";
import { createTtlPolicy } from "@usespice/scheduling";

/** How long a note nobody shows stays cached. */
const UNSHOWN_NOTE_TTL_MS = 30_000;

export const notes = declareStore({
  name: "notes",
  dependencies: [],
  // `ports` is the app's AppPorts (src/app/ports.ts registers it).
  create: ({ name, ports }) => {
    const edge = ports.notes;
    const unshown = createTtlPolicy({
      name: "notes.unshown",
      ttlMs: UNSHOWN_NOTE_TTL_MS,
    });

    // The sidebar list. While something shows it, server pushes refresh it quietly (no loading flash).
    const list = createResourceStore({
      name: `${name}.list`,
      read: () => edge.list(),
      quietRevalidation: { isSameValue: contentEquals },
      onObserved: () =>
        edge.subscribe({
          changed: () => list.refresh(),
          removed: () => list.refresh(),
        }),
    });

    // One resource per open note, keyed by id. A member watches its own note while observed, and is
    // collected once nothing has held it for UNSHOWN_NOTE_TTL_MS.
    const items = createStore(
      storeFamily({
        create: ({ key }: MemberContext<string>) =>
          createResourceStore({
            name: `${name}.items:${key}`,
            read: () => edge.get({ id: key }),
          }),
        onObserved: ({ key, member }) =>
          edge.subscribe({
            changed: ({ note }) => {
              if (note.id === key) {
                member.ingest(note);
              }
            },
            removed: ({ id }) => {
              if (id === key) {
                member.ingest(null);
              }
            },
          }),
        keep: ({ key }, collect) => unshown.arm(key, collect).dispose,
      }),
      { name: `${name}.items` }
    );

    return {
      list,
      items,
      /** The resource for one note, created on first use. */
      note: (id: string) => memberOf(items, id),
      create: (title: string) => edge.create({ title }),
      save: (
        id: string,
        patch: { readonly title?: string; readonly body?: string }
      ) => edge.update({ id, ...patch }),
      remove: (id: string) => edge.remove({ id }),
    };
  },
});
