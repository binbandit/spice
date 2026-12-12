import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "react", "jsx-a11y", "promise"],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
  },
  rules: {
    curly: "error",
    eqeqeq: "error",
    "no-console": ["error", { allow: ["warn", "error"] }],
    "no-underscore-dangle": "off",
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        ignoreRestSiblings: true,
        varsIgnorePattern: "^_",
      },
    ],
    "no-var": "error",
    "oxc/no-map-spread": "off",
    "prefer-const": "error",
    "react/react-in-jsx-scope": "off",
    "typescript/no-explicit-any": "error",
  },
  ignorePatterns: ["**/node_modules", "**/dist"],
});
