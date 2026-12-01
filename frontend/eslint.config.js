// ESLint, deliberately lenient to start: only rules that catch real bugs are errors; a few
// that are usually right but noisy in existing code are warnings. No style rules (Prettier
// formats). Tighten a rule by moving it from "warn" to "error" once its warnings are gone.

import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  { ignores: ["dist/", "public/"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: globals.browser,
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
  {
    // Tests and tooling run in Node.
    files: ["**/*.test.{js,jsx}", "test-setup.js", "*.config.js"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
];
