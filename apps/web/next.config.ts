import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The rules engine ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@degen/engine"],
  reactStrictMode: true,
  webpack(config) {
    // Webpack (not Turbopack) because the engine uses NodeNext-style ".js" import specifiers that point at ".ts" files.
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
