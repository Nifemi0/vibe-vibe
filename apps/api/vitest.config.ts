import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests share one Postgres database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
