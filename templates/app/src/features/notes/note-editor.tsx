import { useAppNavigation } from "@usespice/navigation";
import { useMemberValue, useStoreHandle } from "@usespice/react";
import { createDebouncePolicy } from "@usespice/scheduling";
import { useId, useMemo, useState } from "react";

import { notes } from "@/features/notes/store";

const SAVE_DELAY_MS = 400;
const saving = createDebouncePolicy({
  name: "notes.save",
  delayMs: SAVE_DELAY_MS,
});

/**
 * Edits one note. The draft is local state seeded from the store; edits are saved after a pause, and the
 * worker's push brings the saved note back into the store (and the list).
 */
export const NoteEditor = ({ id }: { readonly id: string }) => {
  const handle = useStoreHandle(notes);
  // Suspends on the first read; the screen's loading.tsx shows meanwhile.
  const snapshot = useMemberValue(handle.items, id);
  const navigation = useAppNavigation();
  const note = snapshot?.status === "ready" ? snapshot.value : null;
  const [draft, setDraft] = useState(() => ({
    title: note?.title ?? "",
    body: note?.body ?? "",
  }));
  const fieldId = useId();

  // A save still pending when the editor unmounts (switching notes) runs anyway; only deleting drops it.
  const save = useMemo(
    () =>
      saving.wrap((patch: { title: string; body: string }) => {
        handle.save(id, patch);
      }),
    [handle, id]
  );

  // Deleted, or never there: the backend keeps notes in memory, so a reload leaves old links pointing nowhere.
  if (note === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-muted text-sm">Note not found.</p>
        <button
          className="border-line hover:bg-hover rounded-md border px-3 py-1.5 text-sm"
          onClick={() => navigation.close("workspace")}
          type="button"
        >
          Back to notes
        </button>
      </div>
    );
  }

  const edit = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    save(next);
  };

  const remove = async () => {
    save.dispose();
    await handle.remove(id);
    await navigation.close("workspace");
  };

  return (
    <article className="mx-auto flex h-full max-w-2xl flex-col px-10 pt-14 pb-10">
      <div className="flex items-start gap-3">
        <label className="sr-only" htmlFor={`${fieldId}-title`}>
          Title
        </label>
        <input
          // A new note opens blank: start typing its title. Only on mount, so it never steals focus later.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={draft.title === "" && draft.body === ""}
          className="placeholder:text-muted min-w-0 flex-1 bg-transparent text-2xl font-semibold outline-none"
          id={`${fieldId}-title`}
          name="title"
          onChange={(event) => edit({ title: event.target.value })}
          placeholder="Untitled"
          value={draft.title}
        />
        <button
          className="text-muted hover:bg-hover hover:text-danger mt-1 rounded-md px-2 py-1 text-sm"
          onClick={remove}
          type="button"
        >
          Delete
        </button>
      </div>
      <label className="sr-only" htmlFor={`${fieldId}-body`}>
        Body
      </label>
      <textarea
        className="placeholder:text-muted mt-4 min-h-0 flex-1 resize-none bg-transparent text-[15px] leading-relaxed outline-none"
        id={`${fieldId}-body`}
        name="body"
        onChange={(event) => edit({ body: event.target.value })}
        placeholder="Write something…"
        value={draft.body}
      />
    </article>
  );
};
