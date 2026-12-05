// The frame around every screen: the sidebar and the theme.
import { useExternalCoupling, useStoreValue } from "@usespice/react";
import type { ReactNode } from "react";

import { NewNoteButton } from "@/features/notes/new-note-button";
import { NoteList } from "@/features/notes/note-list";
import { SettingsButton } from "@/features/settings/settings-button";
import { settings } from "@/features/settings/store";
import { Suspended } from "@/ui/suspended";

export const Shell = ({ children }: { readonly children: ReactNode }) => {
  const theme = useStoreValue(settings);
  useExternalCoupling(() => {
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
  }, [theme]);

  return (
    <div className="bg-bg text-fg flex h-dvh">
      <aside className="border-line bg-panel flex w-64 shrink-0 flex-col border-r">
        <header className="flex h-12 items-center justify-between pr-2 pl-4">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <img alt="" className="size-5" src="/favicon.svg" />
            Notes
          </span>
          <NewNoteButton />
        </header>
        <nav
          aria-label="Notes"
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        >
          <Suspended>
            <NoteList />
          </Suspended>
        </nav>
        <footer className="border-line border-t p-2">
          <SettingsButton />
        </footer>
      </aside>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
};
