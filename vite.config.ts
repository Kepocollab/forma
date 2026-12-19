import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type HtmlTagDescriptor, type Plugin } from "vite";

const rustEngineTarget = process.env.FORMA_RUST_URL ?? "http://127.0.0.1:4319";
const chromeBridgeTarget = process.env.FORMA_CHROME_URL ?? "ws://127.0.0.1:4321";

const LATIN_FONT_PRELOAD_RE = /(?:^|\/)(?:geist|newsreader)-latin-wght-normal(?:-[^/]+)?\.woff2$/;

function preloadLatinFonts(): Plugin {
  return {
    name: "forma-preload-latin-fonts",
    transform(code, id) {
      const cleanId = id.replace(/\\/g, "/").split("?", 1)[0] ?? "";
      const isLocalFontCss =
        cleanId.includes("@fontsource-variable/geist") ||
        cleanId.includes("@fontsource-variable/newsreader") ||
        cleanId.endsWith("/src/styles/tokens.css");
      if (!isLocalFontCss) return null;
      const next = code.replace(/(?<![-\w])font-display\s*:\s*swap\b/g, "font-display:block");
      return next === code ? null : { code: next, map: null };
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        const tags: HtmlTagDescriptor[] = Object.keys(ctx.bundle)
          .filter((fileName) => LATIN_FONT_PRELOAD_RE.test(fileName))
          .sort()
          .map((fileName) => ({
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              crossorigin: true,
              href: `/${fileName}`,
            },
            injectTo: "head",
          }));
        return tags;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadLatinFonts()],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(import.meta.dirname, "src") },
    ],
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
      input: {
        main: path.resolve(import.meta.dirname, "index.html"),
        overlay: path.resolve(import.meta.dirname, "overlay.html"),
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vite-preload",
              test: /vite[\\/]preload-helper/,
              priority: 40,
            },
            {
              name: "vendor-react",
              test: /node_modules[\\/](react-dom|react|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-zod",
              test: /node_modules[\\/](?:zod|@zod)[\\/]/,
              priority: 25,
            },
            {
              name: "vendor-openui",
              test: /node_modules[\\/]@openuidev[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-icons",
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 20,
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
      "/ws-chrome": {
        target: chromeBridgeTarget,
        ws: true,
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
      "/ws-chrome": {
        target: chromeBridgeTarget,
        ws: true,
        changeOrigin: false,
      },
    },
  },
});
