import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const rustEngineTarget = process.env.FORMA_RUST_URL ?? "http://127.0.0.1:4319";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    port: 5178,
    strictPort: false,
    proxy: {
      "/api": {
        target: rustEngineTarget,
        changeOrigin: false,
      },
    },
  },
});
