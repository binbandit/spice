import { useAppNavigation } from "@usespice/navigation";

import settingsEntry from "@/features/settings/overlay/entrypoint";

// A button, not a link: it opens a dialog, which has no URL of its own.
export const SettingsButton = () => {
  const navigation = useAppNavigation();
  return (
    <button
      className="text-muted hover:bg-hover hover:text-fg flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm"
      onClick={() => navigation.open(settingsEntry.link())}
      type="button"
    >
      <svg
        aria-hidden="true"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        viewBox="0 0 16 16"
      >
        <circle cx="8" cy="8" r="2.25" />
        <path
          d="M8 1.75v1.5M8 12.75v1.5M14.25 8h-1.5M3.25 8h-1.5M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06M12.42 12.42l-1.06-1.06M4.64 4.64 3.58 3.58"
          strokeLinecap="round"
        />
      </svg>
      Settings
    </button>
  );
};
