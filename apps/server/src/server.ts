import { createServer } from "node:http";
import { createBackend, type Backend } from "./backend";
import { addGatewayRoutes } from "./gateway";
import { Router, json, nodeHandler } from "./http";

/** Everything the routes need from the environment. Tests build their own. */
export interface ServerConfig {
  backendUrl: string;
  publishableKey: string;
  /** 32 random bytes, base64. Encrypts stored provider keys. */
  secret: string;
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): ServerConfig {
  return {
    backendUrl: env.AMPLIFY_BACKEND_URL ?? "",
    publishableKey: env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "",
    secret: env.AI_SECRET ?? "",
  };
}

export function createRouter(config: ServerConfig, backend: Backend = createBackend(config.backendUrl, config.publishableKey)): Router {
  const router = new Router();
  addGatewayRoutes(router, { backend, secret: config.secret });
  router.on("GET", "/api/health", () =>
    json({ ok: true, backend: Boolean(config.backendUrl), secret: Boolean(config.secret) }),
  );
  return router;
}

const isEntry = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isEntry || process.env.AWS_LAMBDA_HTTP_ENDPOINT || process.env.CABINET_SERVER === "1") {
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 3010);
  createServer(nodeHandler(createRouter(configFromEnv()))).listen(port, host, () => {
    console.log(`[server] listening on http://${host}:${port}`);
  });
}
