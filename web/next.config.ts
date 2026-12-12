import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep small SSE control frames visible immediately.
  compress: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: path.resolve(__dirname, "..") }
};

export default nextConfig;
