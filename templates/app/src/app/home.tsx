// The workspace when no note is open.
export const Home = () => (
  <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
    <img alt="" className="size-10 opacity-80" src="/favicon.svg" />
    <h1 className="text-fg text-lg font-semibold">No note open</h1>
    <p className="text-muted max-w-xs text-sm">
      Pick a note on the left, or create one.
    </p>
  </div>
);
