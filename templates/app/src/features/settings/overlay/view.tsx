import { useAppNavigation } from "@usespice/navigation";
import { useStoreHandle, useStoreValue } from "@usespice/react";
import { useEffect, useRef } from "react";

import { settings, themes } from "@/features/settings/store";
import type { Theme } from "@/features/settings/store";

const labels: Record<Theme, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

const SettingsView = () => {
  const theme = useStoreValue(settings);
  const { setTheme } = useStoreHandle(settings);
  const navigation = useAppNavigation();
  const dialog = useRef<HTMLDialogElement>(null);

  // A modal <dialog> gives focus trapping, Escape and the top layer for free. It focuses its first
  // control; a radio group should start on the checked option instead.
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, []);

  return (
    // Centered above the devtools drawer while it is open (development only), like the shell.
    <dialog
      aria-labelledby="settings-title"
      className="border-line bg-raised text-fg backdrop:bg-scrim bottom-[var(--spice-devtools-inset-bottom,0px)] m-auto w-[22rem] rounded-xl border p-0 shadow-2xl"
      // Escape, a click on the backdrop and Done all close the dialog. Closing undoes the open (a step back),
      // so browser Back afterwards leaves the note instead of reopening the dialog. Steps add up, and onClose runs
      // once however often a button is pressed, so step back here and not in the buttons.
      closedby="any"
      onClose={() =>
        navigation.canGoBack ? navigation.back() : navigation.close("overlay")
      }
      ref={dialog}
    >
      <div className="flex flex-col gap-5 p-5">
        <h2 className="text-base font-semibold" id="settings-title">
          Settings
        </h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-muted mb-2 text-sm">Appearance</legend>
          <div className="bg-panel grid grid-cols-3 gap-1 rounded-lg p-1">
            {themes.map((option) => (
              <label
                className="has-checked:bg-segment has-focus-visible:outline-accent cursor-pointer rounded-md py-1.5 text-center text-sm has-checked:shadow-sm has-focus-visible:outline-2"
                key={option}
              >
                <input
                  checked={theme === option}
                  className="sr-only"
                  name="theme"
                  onChange={() => setTheme(option)}
                  type="radio"
                  value={option}
                />
                {labels[option]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end">
          <button
            className="bg-accent text-accent-fg rounded-md px-3 py-1.5 text-sm font-medium hover:opacity-90"
            onClick={() => dialog.current?.close()}
            type="button"
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
};

export default SettingsView;
