// The app's real URLs. The browser's address names the workspace screen; add a case here when a screen
// should have one. Screens without a URL (the settings overlay) still open, they just leave the URL alone.
import type { Link } from "@usespice/navigation";

import noteEntry from "@/features/notes/workspace/entrypoint";

const NOTE_URL = /^\/notes\/(?<id>[^/?#]+)$/u;

export const toUrl = (link: Link): string | null =>
  noteEntry.is(link) ? `/notes/${encodeURIComponent(link.params.id)}` : null;

export const fromUrl = (url: string): Link | null => {
  const id = NOTE_URL.exec(url)?.groups?.id;
  return id === undefined
    ? null
    : noteEntry.link({ id: decodeURIComponent(id) });
};
