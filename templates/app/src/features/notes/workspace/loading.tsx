// Shown while the note's code or its first read is in flight.
const NoteLoading = () => (
  <div
    className="mx-auto flex max-w-2xl flex-col gap-4 px-10 pt-14"
    aria-busy="true"
  >
    <div className="bg-hover h-8 w-1/2 animate-pulse rounded-md" />
    <div className="bg-hover h-4 w-3/4 animate-pulse rounded" />
    <div className="bg-hover h-4 w-2/3 animate-pulse rounded" />
  </div>
);

export default NoteLoading;
