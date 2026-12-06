import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The rules engine ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@degen/engine", "@degen/api"],
  // The API (served at /api/*) runs as-is on Node; don't bundle its server deps.
  serverExternalPackages: ["fastify", "@fastify/cors", "@fastify/rate-limit", "pg"],
  reactStrictMode: true,
  webpack(config) {
    // Webpack (not Turbopack) because the engine uses NodeNext-style ".js" import specifiers that point at ".ts" files.
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
