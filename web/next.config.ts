import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // The repository root also has a package-lock.json for the backend.
    // Keep Turbopack scoped to this standalone web project.
    root: process.cwd()
  }
};

export default nextConfig;
