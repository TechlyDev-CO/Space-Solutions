import { createServer } from "node:http";
import { createBackend, type Backend } from "./backend";
import { addGatewayRoutes } from "./gateway";
import { Router, json, nodeHandler } from "./http";
import { addMcpRoutes } from "./mcp";
import { addOAuthRoutes } from "./oauth";

/** Everything the routes need from the environment. Tests build their own. */
export interface ServerConfig {
  backendUrl: string;
  publishableKey: string;
  /** 32 random bytes, base64. Encrypts stored provider keys. */
  secret: string;
}

declare const __BUILD_BACKEND_URL__: string | undefined;
declare const __BUILD_PUBLISHABLE_KEY__: string | undefined;
const builtUrl = typeof __BUILD_BACKEND_URL__ === "string" ? __BUILD_BACKEND_URL__ : "";
const builtKey = typeof __BUILD_PUBLISHABLE_KEY__ === "string" ? __BUILD_PUBLISHABLE_KEY__ : "";

export function configFromEnv(env: Record<string, string | undefined> = process.env): ServerConfig {
  return {
    backendUrl: env.AMPLIFY_BACKEND_URL || builtUrl,
    publishableKey: env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || builtKey,
    secret: env.AI_SECRET ?? "",
  };
}

export function createRouter(config: ServerConfig, backend: Backend = createBackend(config.backendUrl, config.publishableKey)): Router {
  const router = new Router();
  addGatewayRoutes(router, { backend, secret: config.secret });
  addOAuthRoutes(router, backend);
  addMcpRoutes(router, backend);
  router.on("GET", "/api/health", () =>
    json({ ok: true, backend: Boolean(config.backendUrl), secret: Boolean(config.secret) }),
  );
  return router;
}

const isEntry = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
// The Amplify launcher imports this file (so it isn't argv[1]) after setting HOST, PORT and NODE_ENV=production.
const hosted = Boolean(process.env.AWS_LAMBDA_HTTP_ENDPOINT) || process.env.NODE_ENV === "production";
if (isEntry || hosted || process.env.CABINET_SERVER === "1") {
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 3010);
  createServer(nodeHandler(createRouter(configFromEnv()))).listen(port, host, () => {
    console.log(`[server] listening on http://${host}:${port}`);
  });
}
