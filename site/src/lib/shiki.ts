// One code theme for both color schemes: every color is a CSS variable (global.css), so the page's theme
// picks the palette and the landing's code panels and the docs' code blocks always match.
import type { ThemeRegistrationRaw } from "shiki";

const text = "var(--code-text)";

export const spiceTheme: ThemeRegistrationRaw = {
  colors: { "editor.background": "#00000000", "editor.foreground": text },
  name: "spice",
  settings: [
    { settings: { foreground: text } },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { fontStyle: "italic", foreground: "var(--code-comment)" },
    },
    {
      scope: [
        "keyword",
        "storage",
        "storage.type",
        "storage.modifier",
        "keyword.operator.new",
        "keyword.control",
      ],
      settings: { foreground: "var(--code-kw)" },
    },
    {
      scope: [
        "string",
        "string.template",
        "punctuation.definition.string",
        "markup.inline.raw",
        "constant.numeric",
        "constant.language",
      ],
      settings: { foreground: "var(--code-str)" },
    },
    // The function's own name only: `meta.function-call` would also paint `ports.notes.` in `ports.notes.list()`.
    {
      scope: ["entity.name.function", "support.function"],
      settings: { foreground: "var(--code-fn)" },
    },
    {
      scope: [
        "entity.name.type",
        "support.type",
        "support.class",
        "entity.name.class",
        "entity.other.inherited-class",
      ],
      settings: { foreground: "var(--code-type)" },
    },
    // Operators, arrows, punctuation, keys (even keys that hold a function, like `create:`) and JSX tags stay in
    // the text color.
    {
      scope: [
        "punctuation",
        "meta.brace",
        "keyword.operator",
        "storage.type.function.arrow",
        "entity.name.tag",
        "entity.other.attribute-name",
        "meta.object-literal.key",
        "meta.object-literal.key entity.name.function",
        "variable.other.property",
      ],
      settings: { foreground: text },
    },
    {
      scope: ["markup.heading", "entity.name.section"],
      settings: { fontStyle: "bold", foreground: "var(--code-kw)" },
    },
  ],
  type: "dark",
};

/** fumadocs wants a pair; the variables already switch with the page. */
export const shikiThemes = { dark: spiceTheme, light: spiceTheme };
