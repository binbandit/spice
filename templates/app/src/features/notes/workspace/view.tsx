import type { ViewProps } from "@orni/navigation";

import { NoteEditor } from "@/features/notes/note-editor";

const NoteView = ({
  params,
}: ViewProps<{ readonly id: string }, undefined>) => (
  // Keyed so switching notes starts a fresh draft.
  <NoteEditor id={params.id} key={params.id} />
);

export default NoteView;
