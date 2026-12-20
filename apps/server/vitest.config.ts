import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@cabinet-studio/settings": path.resolve(root, "../../packages/settings/src/index.ts"),
      "@cabinet-studio/cutlist": path.resolve(root, "../../packages/cutlist/src/index.ts"),
      "@cabinet-studio/shop": path.resolve(root, "../../packages/shop/src/index.ts"),
    },
  },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
