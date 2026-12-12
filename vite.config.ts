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
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "@openuidev/react-lang",
      "@openuidev/lang-core",
      "zod",
      "lucide-react",
    ],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /node_modules[\\/](react-dom|react|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-openui",
              test: /node_modules[\\/]@openuidev[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-zod",
              test: /node_modules[\\/]zod[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-icons",
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 20,
            },
            {
              name: "forma-calendar",
              test: /src[\\/]plan[\\/](planDates|planTypes|planSchedule|taskFloat|releaseSeek)\.ts$/,
              priority: 17,
            },
            {
              name: "forma-context",
              test: /src[\\/]context[\\/]/,
              priority: 15,
            },
          ],
        },
      },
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
  preview: {
    port: 4178,
    strictPort: false,
    proxy: {
      "/api": {
        target: rustEngineTarget,
        changeOrigin: false,
      },
    },
  },
});
