import type { NextConfig } from "next";

/**
 * A fully static site (out/): saves are read in the browser, nothing runs on a server.
 */
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  // Type checking is `tsc --noEmit` in the build script (TypeScript 7).
  typescript: { ignoreBuildErrors: true },
  // Don't write AGENTS.md into the project on `next dev`.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
