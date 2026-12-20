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
  // The backend address and publishable key are public (the web bundle carries them too). The build has them; they
  // are the fallback in case the runtime doesn't. AI_SECRET is never baked in.
  define: {
    __BUILD_BACKEND_URL__: JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ""),
    __BUILD_PUBLISHABLE_KEY__: JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ""),
  },
  logLevel: "info",
};

if (process.argv.includes("--watch")) await (await context(options)).watch();
else await build(options);
