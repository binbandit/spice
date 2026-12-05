// App preferences, kept in local storage. A plain store: no backend involved.
import { createStore, declareStore } from "@usespice/core";

export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];

const THEME_KEY = "spice-app.theme";

const isTheme = (value: unknown): value is Theme =>
  themes.some((theme) => theme === value);

export const settings = declareStore({
  name: "settings",
  dependencies: [],
  create: ({ name, ports }) => {
    const saved = ports.storage.getItem(THEME_KEY);
    // `value` is the store `useStoreValue(settings)` reads; it carries the declaration's name.
    const value = createStore<Theme>(isTheme(saved) ? saved : "system", {
      name,
    });
    return {
      value,
      setTheme: (theme: Theme) => {
        value.set(theme);
        ports.storage.setItem(THEME_KEY, theme);
      },
    };
  },
});
