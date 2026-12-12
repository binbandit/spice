import { defineConfig } from "oxfmt";

export default defineConfig({
  printWidth: 80,
  proseWrap: "never",
  trailingComma: "es5",
  sortImports: {
    ignoreCase: true,
    newlinesBetween: true,
    order: "asc",
  },
  sortTailwindcss: {
    functions: ["clsx", "cva", "tw", "twMerge", "cn", "twJoin", "tv"],
  },
  ignorePatterns: ["**/node_modules", "**/dist", "**/bun.lock"],
});
