// The rules that the review of the community directory runs. Run from the root: they also look at manifest.json
// and LICENSE.
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  // e2e: scripts that drive the app from Node.js, and are not in the tsconfig. The review leaves them out too.
  globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "e2e"]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.mjs"] },
      },
    },
  },
  {
    // The review may run an earlier version of its rules than the newest one, and those up to 0.5.0 take each of
    // these for a fixed style, a computed value too. `el.style.width = computed` passes in all of them.
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^setCss(Props|Styles)$/] > ObjectExpression > Property:not([key.value=/^--/])",
          message: "Fails the review of the community directory: set `el.style.<property>`, or a custom property (`--name`).",
        },
      ],
    },
  },
  {
    // `describe` and `it` of node:test return promises that the test runner takes care of
    files: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-floating-promises": "off" },
  },
]);
