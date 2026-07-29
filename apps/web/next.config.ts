import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { buildSecurityHeaders } from "./security-headers";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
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
