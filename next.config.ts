import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Avoid picking a parent lockfile (e.g. ~/package-lock.json) as the workspace root. */
const turbopackRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  turbopack: {
    root: turbopackRoot,
  },
  async redirects() {
    return [
      { source: "/dataset", destination: "/methodology", permanent: true },
      // Leaderboard and puzzles used to be tabs on the home page.
      { source: "/benchmark", destination: "/leaderboard", permanent: true },
      { source: "/puzzle", destination: "/puzzles", permanent: true },
      // This model was first published here under the wrong name.
      { source: "/models/mistral-large-4.1", destination: "/models/mistral-large-4", permanent: true },
      {
        source: "/",
        has: [{ type: "query", key: "tab", value: "(?:leaderboard|benchmark)" }],
        destination: "/leaderboard",
        permanent: true,
      },
      {
        source: "/",
        has: [{ type: "query", key: "tab", value: "(?:puzzles|puzzle)" }],
        destination: "/puzzles",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
