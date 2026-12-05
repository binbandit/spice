import { useAppNavigation } from "@usespice/navigation";
import { useStoreHandle } from "@usespice/react";

import { notes } from "@/features/notes/store";
import noteEntry from "@/features/notes/workspace/entrypoint";

export const NewNoteButton = () => {
  const { create } = useStoreHandle(notes);
  const navigation = useAppNavigation();

  const createAndOpen = async () => {
    const note = await create("");
    await navigation.open(noteEntry.link({ id: note.id }));
  };

  return (
    <button
      aria-label="New note"
      className="text-muted hover:bg-hover hover:text-fg grid size-7 place-items-center rounded-md"
      onClick={createAndOpen}
      title="New note"
      type="button"
    >
      <svg
        aria-hidden="true"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.75"
        viewBox="0 0 16 16"
      >
        <path d="M8 3v10M3 8h10" />
      </svg>
    </button>
  );
};
