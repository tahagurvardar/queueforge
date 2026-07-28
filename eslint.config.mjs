import eslint from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import globals from "globals";
import tseslint from "typescript-eslint";

const nextWebConfig = nextVitals
  .filter((configuration) => configuration.ignores === undefined)
  .map((configuration) => ({
    ...configuration,
    files:
      configuration.files === undefined
        ? ["apps/web/**/*.{js,jsx,mjs,ts,tsx,mts,cts}"]
        : configuration.files.map((pattern) => `apps/web/${pattern}`),
  }));

export default tseslint.config(
  {
    ignores: [
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/next-env.d.ts",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...nextWebConfig,
  {
    files: ["apps/web/**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    settings: {
      next: {
        rootDir: "apps/web",
      },
    },
  },
  {
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-confusing-void-expression": "off",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
);
