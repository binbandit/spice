import { Link, useAppNavigation } from "@orni/navigation";
import type { Committed } from "@orni/navigation";
import { useStoreHandle, useStoreValue } from "@orni/react";

import { notes } from "@/features/notes/store";
import noteEntry from "@/features/notes/workspace/entrypoint";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
});

// The workspace slot holds one link; only declared stack slots hold several.
const isSingle = (
  committed: Committed
): committed is Exclude<Committed, readonly unknown[]> =>
  !Array.isArray(committed);

/** The sidebar list. Suspends on its first load, so render it inside a Suspense boundary. */
export const NoteList = () => {
  const { list } = useStoreHandle(notes);
  const snapshot = useStoreValue(list);
  const { workspace } = useAppNavigation();
  const shown = isSingle(workspace) ? workspace : null;
  const openId = noteEntry.is(shown) ? shown.params.id : null;

  if (snapshot.status !== "ready" || snapshot.value.length === 0) {
    return <p className="text-muted px-2 py-1.5 text-sm">No notes yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-px">
      {snapshot.value.map((note) => (
        <li key={note.id}>
          <Link
            aria-current={note.id === openId ? "page" : undefined}
            className="hover:bg-hover aria-[current=page]:bg-selected flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-sm"
            to={noteEntry.link({ id: note.id })}
          >
            <span className="truncate">{note.title || "Untitled"}</span>
            <time
              className="text-muted shrink-0 text-xs"
              dateTime={new Date(note.updatedAt).toISOString()}
            >
              {dateFormat.format(note.updatedAt)}
            </time>
          </Link>
        </li>
      ))}
    </ul>
  );
};
