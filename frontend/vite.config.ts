import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const host = process.env.HOST || "localhost";

export default defineConfig({
  plugins: [react()],
  server: {
    host,
    port: 5173,
    strictPort: true,
    // Live board rooms run in the Cloudflare worker; locally that is `wrangler dev`
    // on 8787 (see docs/operations.md). In production they share the app's origin.
    proxy: {
      "/presence": { target: "ws://localhost:8787", ws: true },
    },
  },
  preview: {
    host,
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    clearMocks: true,
  },
});
