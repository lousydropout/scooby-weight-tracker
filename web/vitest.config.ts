import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid({ dev: false })],
  resolve: { conditions: ["browser"] },
  // Import the actual worker source into its isolated test environment.
  publicDir: false,
  test: {
    include: ["tests/**/*.test.{ts,tsx,mjs}"],
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    maxWorkers: 3,
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "public/service-worker.js"],
      reporter: ["text", "json-summary", "html", "lcov"],
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
  },
});
