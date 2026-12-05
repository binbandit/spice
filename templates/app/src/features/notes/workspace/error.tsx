import type { ErrorViewProps } from "@usespice/navigation";

const NoteError = ({ retry }: ErrorViewProps) => (
  <div className="flex h-full flex-col items-center justify-center gap-3">
    <p className="text-muted text-sm">This note could not be shown.</p>
    <button
      className="border-line hover:bg-hover rounded-md border px-3 py-1.5 text-sm"
      onClick={retry}
      type="button"
    >
      Try again
    </button>
  </div>
);

export default NoteError;
