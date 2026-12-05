import type { ViewPropsOf } from "@usespice/navigation";

import { NoteEditor } from "@/features/notes/note-editor";
import type noteEntry from "@/features/notes/workspace/entrypoint";

// Props typed from the entrypoint: params and preloaded follow its declaration.
const NoteView = ({ params }: ViewPropsOf<typeof noteEntry>) => (
  // Keyed so switching notes starts a fresh draft.
  <NoteEditor id={params.id} key={params.id} />
);

export default NoteView;
