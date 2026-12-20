// Bundles the server into one ESM file, so the Amplify adapter packages it with no install step.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, context } from "esbuild";

const root = path.dirname(fileURLToPath(import.meta.url));
const options = {
  entryPoints: [path.join(root, "src/server.ts")],
  outfile: path.join(root, "dist/server.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // Some AWS SDK dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  alias: {
    "@cabinet-studio/settings": path.join(root, "../../packages/settings/src/index.ts"),
    "@cabinet-studio/cutlist": path.join(root, "../../packages/cutlist/src/index.ts"),
    "@cabinet-studio/shop": path.join(root, "../../packages/shop/src/index.ts"),
  },
  logLevel: "info",
};

if (process.argv.includes("--watch")) await (await context(options)).watch();
else await build(options);
