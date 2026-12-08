// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Simulation boundary: src/sim must stay pure and deterministic so it can run headless,
 * in a worker and in tests. No rendering/UI imports, no DOM, no wall clock, no unseeded randomness.
 */
const simBoundary = {
  files: ["src/sim/**/*.ts"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["three", "three/*", "react", "react-dom"],
            message: "src/sim must not depend on rendering or UI.",
          },
          { group: ["**/render/**", "**/ui/**"], message: "src/sim must not import render or ui code." },
        ],
      },
    ],
    "no-restricted-properties": [
      "error",
      { object: "Math", property: "random", message: "Use the seeded Rng from sim/rng." },
      { object: "Date", property: "now", message: "No wall-clock time in src/sim." },
    ],
    "no-restricted-globals": [
      "error",
      { name: "window", message: "No DOM access in src/sim." },
      { name: "document", message: "No DOM access in src/sim." },
      { name: "performance", message: "No wall-clock time in src/sim." },
    ],
  },
};

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "coverage/", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["src/**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
  { files: ["tools/**/*.mjs"], languageOptions: { globals: { console: "readonly", process: "readonly" } } },
  simBoundary,
  prettier,
);
