import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { cspPlugin } from "./csp";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss(), cspPlugin()],
  define: {
    "import.meta.env.AMPLIFY_BACKEND_URL": JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ""),
    "import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY": JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "",
    ),
    "import.meta.env.CABINET_SAMPLE_SEED": JSON.stringify(process.env.CABINET_SAMPLE_SEED ?? ""),
  },
  server: {
    fs: { allow: [root, path.resolve(root, "../..")] },
    // apps/server answers these in production. In development run it with: pnpm --filter @cabinet-studio/server dev
    proxy: Object.fromEntries(
      ["/api", "/mcp", "/oauth", "/.well-known"].map((prefix) => [
        prefix,
        { target: process.env.CABINET_SERVER_URL ?? "http://127.0.0.1:3010", xfwd: true },
      ]),
    ),
  },
  resolve: {
    alias: [
      { find: /^lucide-react$/, replacement: path.resolve(root, "src/lib/icons.ts") },
      { find: "@", replacement: path.resolve(root, "src") },
      {
        find: "@cabinet-studio/settings",
        replacement: path.resolve(root, "../../packages/settings/src/index.ts"),
      },
      {
        find: "@cabinet-studio/cutlist",
        replacement: path.resolve(root, "../../packages/cutlist/src/index.ts"),
      },
      {
        find: "@cabinet-studio/shop",
        replacement: path.resolve(root, "../../packages/shop/src/index.ts"),
      },
    ],
  },
});
