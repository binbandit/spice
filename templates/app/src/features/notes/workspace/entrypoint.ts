// The note screen: workspace:view:notes?{"id":"…"}.
import { defineEntrypoint } from "@usespice/navigation";
import type { NavContext } from "@usespice/navigation";
import { rpcObject, rpcString } from "@usespice/rpc";

import type { AppDeps } from "@/app/deps";
import { notes } from "@/features/notes/store";

export default defineEntrypoint({
  params: rpcObject({ id: rpcString() }),
  // Start reading the note while the view's code loads (and on hover, for links).
  preload: ({ params }, { deps }: NavContext<AppDeps>) => {
    void deps.stores.get(notes).note(params.id).load();
  },
});
