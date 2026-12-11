import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The promo film is its own Remotion package (video/package.json).
    "video/**",
    "src/bench/fetch-puzzles.ts",
    "src/bench/run-benchmark.ts",
  ]),
]);

export default eslintConfig;
