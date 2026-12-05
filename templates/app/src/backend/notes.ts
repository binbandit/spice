// The notes service. It runs in the backend worker (worker.ts) and, in tests, over the memory transport.
import { serveEdge } from "@usespice/rpc";
import type { EdgeServer, EventsOf, ServerTransport } from "@usespice/rpc";

import { NOTE_NOT_FOUND, notesEdge } from "@/edges/notes";
import type { Note, NoteSummary } from "@/edges/notes";

const welcome: Note = {
  id: "welcome",
  title: "Welcome to Spice",
  body: "This note lives in a web worker. The list on the left is a resource store, this editor reads a family member, and every change travels over the notes edge.\n\nOpen the devtools with Alt+Shift+D to watch the commits.",
  updatedAt: Date.UTC(2026, 11, 3, 9, 0),
};

const ideas: Note = {
  id: "ideas",
  title: "Ideas",
  body: "- A tags feature\n- Search across notes\n- Sync to a server",
  updatedAt: Date.UTC(2026, 11, 2, 16, 30),
};

export const seedNotes: readonly Note[] = [welcome, ideas];

const summaryOf = ({ id, title, updatedAt }: Note): NoteSummary => ({
  id,
  title,
  updatedAt,
});

const newestFirst = (a: NoteSummary, b: NoteSummary) =>
  b.updatedAt - a.updatedAt;

export const serveNotes = <Sender>(
  transport: ServerTransport<Sender>,
  initial: readonly Note[] = seedNotes
) => {
  const notes = new Map(initial.map((note) => [note.id, note]));

  const existing = (
    id: string,
    fail: (code: string, detail: string) => Error
  ) => {
    const note = notes.get(id);
    if (note === undefined) {
      throw fail(NOTE_NOT_FOUND, `there is no note ${id}`);
    }
    return note;
  };

  // Annotated because the handlers emit through it.
  const server: EdgeServer<EventsOf<typeof notesEdge>> = serveEdge(notesEdge, {
    transport,
    trust: {
      page: {
        kind: "open",
        why: "the worker only talks to the page that started it",
      },
    },
    handlers: {
      list: {
        trust: "page",
        run: () => [...notes.values()].map(summaryOf).toSorted(newestFirst),
      },
      get: { trust: "page", run: ({ id }) => notes.get(id) ?? null },
      create: {
        trust: "page",
        run: ({ title }) => {
          const note: Note = {
            id: crypto.randomUUID(),
            title,
            body: "",
            updatedAt: Date.now(),
          };
          notes.set(note.id, note);
          server.emit("changed", { note });
          return note;
        },
      },
      update: {
        trust: "page",
        run: ({ id, ...patch }, _sender, { fail }) => {
          const note: Note = {
            ...existing(id, fail),
            ...patch,
            updatedAt: Date.now(),
          };
          notes.set(id, note);
          server.emit("changed", { note });
          return note;
        },
      },
      remove: {
        trust: "page",
        run: ({ id }, _sender, { fail }) => {
          existing(id, fail);
          notes.delete(id);
          server.emit("removed", { id });
          return null;
        },
      },
    },
  });
  return server;
};
