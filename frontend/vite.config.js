import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The dashboard (index.html) and the backend-free demo (demo.html) are two entries of one
// build. In dev, /api goes to the backend (`uv run cat-dash`, port 8000).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: true } },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        demo: resolve(import.meta.dirname, "demo.html"),
      },
    },
  },
  test: {
    environment: "node",
    // Read-outs word times in local time: pin it so tests don't depend on the machine.
    env: { TZ: "America/Los_Angeles" },
    include: ["**/*.test.{js,jsx}"],
    // Tests that render React opt in per file with `// @vitest-environment jsdom`.
    exclude: ["node_modules/**", "dist/**"],
    setupFiles: ["./test-setup.js"],
    passWithNoTests: true,
  },
});
