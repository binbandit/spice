// Code colors from the brand: copper (sand on dark) for keywords, the patina green of weathered copper for
// strings, steel for functions and bronze for types. Backgrounds come from the page, not the theme.
import type { ThemeRegistrationRaw } from "shiki";

interface Palette {
  readonly name: string;
  readonly type: "light" | "dark";
  readonly fg: string;
  readonly comment: string;
  readonly keyword: string;
  readonly string: string;
  readonly fn: string;
  readonly type_: string;
  readonly number: string;
  readonly property: string;
  readonly punctuation: string;
}

const theme = (palette: Palette): ThemeRegistrationRaw => ({
  colors: { "editor.background": "#00000000", "editor.foreground": palette.fg },
  name: palette.name,
  settings: [
    { settings: { foreground: palette.fg } },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { fontStyle: "italic", foreground: palette.comment },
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
      settings: { foreground: palette.keyword },
    },
    {
      scope: [
        "string",
        "string.template",
        "punctuation.definition.string",
        "markup.inline.raw",
      ],
      settings: { foreground: palette.string },
    },
    {
      scope: ["entity.name.function", "support.function", "meta.function-call"],
      settings: { foreground: palette.fn },
    },
    {
      scope: [
        "entity.name.type",
        "support.type",
        "support.class",
        "entity.name.class",
        "entity.other.inherited-class",
        "entity.name.tag",
      ],
      settings: { foreground: palette.type_ },
    },
    {
      scope: ["constant.numeric", "constant.language", "support.constant"],
      settings: { foreground: palette.number },
    },
    {
      scope: [
        "variable.other.property",
        "meta.object-literal.key",
        "support.variable.property",
        "entity.other.attribute-name",
      ],
      settings: { foreground: palette.property },
    },
    {
      scope: ["punctuation", "meta.brace", "keyword.operator"],
      settings: { foreground: palette.punctuation },
    },
    {
      scope: ["markup.heading", "entity.name.section"],
      settings: { fontStyle: "bold", foreground: palette.keyword },
    },
  ],
  type: palette.type,
});

export const orniLight = theme({
  comment: "#7b8088",
  fg: "#22262c",
  fn: "#2a5d84",
  keyword: "#a8471f",
  name: "orni-light",
  number: "#9a3b17",
  property: "#3a434e",
  punctuation: "#6b717a",
  string: "#2a6a61",
  type: "light",
  type_: "#835317",
});

export const orniDark = theme({
  comment: "#7d8590",
  fg: "#e6e1da",
  fn: "#9cc3e6",
  keyword: "#e8a775",
  name: "orni-dark",
  number: "#f0a47a",
  property: "#c9d1d9",
  punctuation: "#8b949e",
  string: "#8cc7bd",
  type: "dark",
  type_: "#e3c58f",
});

export const shikiThemes = { dark: orniDark, light: orniLight };
