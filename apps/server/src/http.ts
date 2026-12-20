import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";

export type Params = Record<string, string>;
export type Handler = (request: Request, params: Params) => Promise<Response> | Response;

/** A failure the person or client can act on. The message is shown as is. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export async function readJson<T = Record<string, unknown>>(request: Request, limit = 64_000): Promise<T> {
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, "That request is too large.");
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "That request isn't valid JSON.");
  }
}

/** Reads an application/x-www-form-urlencoded or JSON body into a flat record. */
export async function readForm(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await readJson<Record<string, unknown>>(request);
    return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, String(value ?? "")]));
  }
  const text = await request.text();
  if (text.length > 64_000) throw new HttpError(413, "That request is too large.");
  return Object.fromEntries(new URLSearchParams(text));
}

/** The public origin: the platform proxies terminate HTTPS and pass the host on. */
export function originOf(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  return `${proto}://${host}`;
}

export function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
}

/** Path patterns: literal segments, `:name` for one segment, and a trailing `*` for the rest (as params["*"]). */
export class Router {
  private routes: Route[] = [];

  on(method: string, pattern: string, handler: Handler): this {
    this.routes.push({ method, parts: pattern.split("/").filter(Boolean), handler });
    return this;
  }

  private match(method: string, pathname: string): { route: Route; params: Params } | "method" | null {
    const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
    let wrongMethod = false;
    for (const route of this.routes) {
      const params: Params = {};
      let ok = true;
      for (let i = 0; i < route.parts.length; i += 1) {
        const part = route.parts[i];
        if (part === "*") {
          params["*"] = segments.slice(i).join("/");
          break;
        }
        const segment = segments[i];
        if (segment === undefined) {
          ok = false;
          break;
        }
        if (part.startsWith(":")) params[part.slice(1)] = segment;
        else if (part !== segment) {
          ok = false;
          break;
        }
        if (i === route.parts.length - 1 && segments.length !== route.parts.length) ok = false;
      }
      if (route.parts.length === 0 && segments.length !== 0) ok = false;
      if (!ok) continue;
      if (route.method !== method && !(route.method === "GET" && method === "HEAD")) {
        wrongMethod = true;
        continue;
      }
      return { route, params };
    }
    return wrongMethod ? "method" : null;
  }

  async handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }), request);
      const found = this.match(request.method, pathname);
      if (found === "method") return json({ error: "That method isn't allowed here." }, 405);
      if (!found) return json({ error: "Not found." }, 404);
      return cors(await found.route.handler(request, found.params), request);
    } catch (error) {
      if (error instanceof HttpError) return cors(json({ error: error.message }, error.status, error.headers), request);
      console.error("[server] unexpected error", error instanceof Error ? error.message : "unknown");
      return cors(json({ error: "Something went wrong on our side. Try again." }, 500), request);
    }
  }
}

/**
 * Claude's connector calls /mcp and /oauth from claude.ai, so those answer any origin. They take no cookies: every call
 * carries a bearer token. The /api routes are for this app only and stay same-origin.
 */
function cors(response: Response, request: Request): Response {
  const { pathname } = new URL(request.url);
  if (!/^\/(mcp|oauth|\.well-known)(\/|$)/.test(pathname)) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-headers", "authorization, content-type, mcp-protocol-version, mcp-session-id");
  headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  headers.set("access-control-expose-headers", "www-authenticate, mcp-session-id");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Bridges node:http to the web Request/Response handlers, streaming both ways. */
export function nodeHandler(router: Router) {
  return async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const origin = `http://${incoming.headers.host ?? "localhost"}`;
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) headers.append(key, item);
    }
    const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
    const request = new Request(new URL(incoming.url ?? "/", origin), {
      method: incoming.method,
      headers,
      body: hasBody ? (Readable.toWeb(incoming) as ReadableStream) : undefined,
      duplex: hasBody ? "half" : undefined,
    } as RequestInit);
    const response = await router.handle(request);
    outgoing.statusCode = response.status;
    response.headers.forEach((value, key) => outgoing.setHeader(key, value));
    if (!response.body) {
      outgoing.end();
      return;
    }
    const reader = response.body.getReader();
    incoming.on("close", () => void reader.cancel().catch(() => {}));
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        outgoing.write(value);
      }
    } finally {
      outgoing.end();
    }
  };
}
