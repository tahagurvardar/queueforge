import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { buildSecurityHeaders } from "./security-headers";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  // `next dev` would otherwise write AGENTS.md into the working tree.
  agentRules: false,
  poweredByHeader: false,
  env: {
    // Matches the content security policy in security-headers.ts.
    NEXT_PUBLIC_LOCAL_SERVICE:
      process.env.VERCEL_ENV === undefined ? "allowed" : "blocked",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...buildSecurityHeaders()],
      },
    ];
  },
  transpilePackages: ["@queueforge/sim-core"],
  turbopack: {
    root: workspaceRoot,
  },
};

export default nextConfig;
