import { register } from "node:module";

register("./ts-shop-loader.mjs", import.meta.url);
const { commandTools } = await import("../packages/shop/src/commands.ts");
process.stdout.write(commandTools().map((tool) => tool.name).join("\n") + "\n");
