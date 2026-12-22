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
    // The Next.js configuration knows only .ts and .tsx.
    files: ["apps/web/**/*.mts"],
    languageOptions: { parser: tseslint.parser },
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
  {
    // ECMAScript leaves the precision of these to each engine, so results
    // could differ between browsers. The frozen version 1 workload keeps its
    // Math.log.
    files: ["packages/sim-core/src/**/*.ts"],
    ignores: ["packages/sim-core/src/workload.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.name='Math'][property.name=/^(a?(sin|cos|tan)h?|atan2|cbrt|exp|expm1|hypot|log|log10|log1p|log2|pow)$/]",
          message: "Not reproducible across engines. Use portable arithmetic.",
        },
        {
          selector:
            ":matches(BinaryExpression[operator='**'], AssignmentExpression[operator='**='])",
          message: "Not reproducible across engines. Multiply instead.",
        },
      ],
    },
  },
);
