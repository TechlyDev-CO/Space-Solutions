import { pickModel } from "../../web/src/ai/model";
import { PROVIDERS, type ProviderId } from "../../web/src/ai/types";
import { reasonMessage, validateKey } from "../../web/src/ai/validate";
import { BackendError, type Backend } from "./backend";
import { last4, open, seal, type SealedSecret } from "./crypto";
import { HttpError, bearer, json, readJson, type Router } from "./http";
import { usageFromBody } from "./usage";

export interface GatewayOptions {
  backend: Backend;
  /** AI_SECRET. Empty when the server isn't set up to store keys. */
  secret: string;
  /** Tests pass a fake provider. */
  fetcher?: typeof fetch;
}

const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];
const MAX_BODY = 25 * 1024 * 1024;
const KEEP = 64 * 1024;

/** Where each provider's calls go, and which paths a chat may use. Nothing else is forwarded. */
const UPSTREAM: Record<ProviderId, { base: string; allow: RegExp; auth(key: string): Record<string, string> }> = {
  anthropic: {
    base: "https://api.anthropic.com/v1/",
    allow: /^messages$/,
    auth: (key) => ({ "x-api-key": key }),
  },
  openai: {
    base: "https://api.openai.com/v1/",
    allow: /^(chat\/completions|responses)$/,
    auth: (key) => ({ authorization: `Bearer ${key}` }),
  },
  openrouter: {
    base: "https://openrouter.ai/api/v1/",
    allow: /^(chat\/completions|responses)$/,
    auth: (key) => ({ authorization: `Bearer ${key}` }),
  },
  google: {
    base: "https://generativelanguage.googleapis.com/v1beta/",
    allow: /^models\/[A-Za-z0-9._-]+:(generateContent|streamGenerateContent)$/,
    auth: (key) => ({ "x-goog-api-key": key }),
  },
};

/** Request headers a provider SDK sends that are safe to pass on. Keys and cookies never are. */
const PASS_HEADERS = ["content-type", "accept", "anthropic-version", "anthropic-beta", "x-title", "http-referer"];

function shopId(value: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, "That shop wasn't found.");
  return id;
}

function refused(error: unknown): never {
  if (error instanceof BackendError && /not allowed/.test(error.message))
    throw new HttpError(403, "Only a shop owner or admin can change the shop's AI.");
  throw error;
}

export async function requireUser(backend: Backend, request: Request): Promise<{ user: string; jwt: string }> {
  const jwt = bearer(request);
  if (!jwt) throw new HttpError(401, "Sign in again to use the shop's AI.");
  const user = await backend.whoami(jwt);
  if (!user) throw new HttpError(401, "Sign in again to use the shop's AI.");
  return { user, jwt };
}

interface ShopSecret {
  provider: ProviderId;
  model: string;
  secret: SealedSecret;
  monthlyLimit: number;
  requests: number;
}

export function addGatewayRoutes(router: Router, options: GatewayOptions): void {
  const { backend } = options;
  const fetcher = options.fetcher ?? globalThis.fetch;

  router.on("GET", "/api/ai/shops/:shop/connection", async (request, params) => {
    const { user } = await requireUser(backend, request);
    return json(await backend.rpc("ai_context", { p_user: user, p_shop: shopId(params.shop) }));
  });

  router.on("PUT", "/api/ai/shops/:shop/connection", async (request, params) => {
    const { user } = await requireUser(backend, request);
    const shop = shopId(params.shop);
    const body = await readJson<{ provider?: string; key?: string; model?: string; monthlyLimit?: number }>(request);
    const provider = body.provider as ProviderId;
    if (!PROVIDER_IDS.includes(provider)) throw new HttpError(400, "Pick a provider.");
    const key = String(body.key ?? "").trim();
    if (!key || key.length > 500) throw new HttpError(400, "Paste the API key.");
    const limit = Math.trunc(Number(body.monthlyLimit ?? 500));
    if (!Number.isFinite(limit) || limit < 1 || limit > 1_000_000)
      throw new HttpError(400, "The monthly limit must be between 1 and 1,000,000 requests.");
    if (!options.secret) throw new HttpError(503, "This server can't store keys yet. Ask the app's admin to set AI_SECRET.");

    // Check rights before spending a call on the provider.
    const context = (await backend.rpc("ai_context", { p_user: user, p_shop: shop })) as { manager?: boolean };
    if (!context?.manager) throw new HttpError(403, "Only a shop owner or admin can change the shop's AI.");

    const checked = await validateKey(provider, key, fetcher);
    if (!checked.ok) throw new HttpError(400, reasonMessage(provider, checked.reason));
    const requested = String(body.model ?? "").trim();
    const model =
      requested && (checked.models.length === 0 || checked.models.includes(requested))
        ? requested
        : pickModel(provider, checked.models);
    await backend
      .rpc("ai_set_connection", {
        p_user: user,
        p_shop: shop,
        p_provider: provider,
        p_model: model.slice(0, 200),
        p_label: PROVIDERS[provider].name,
        p_last4: last4(key),
        p_secret: seal(key, options.secret),
        p_limit: limit,
      })
      .catch(refused);
    return json(await backend.rpc("ai_context", { p_user: user, p_shop: shop }));
  });

  router.on("DELETE", "/api/ai/shops/:shop/connection", async (request, params) => {
    const { user } = await requireUser(backend, request);
    const shop = shopId(params.shop);
    await backend.rpc("ai_clear_connection", { p_user: user, p_shop: shop }).catch(refused);
    return json(await backend.rpc("ai_context", { p_user: user, p_shop: shop }));
  });

  router.on("GET", "/api/ai/shops/:shop/audit", async (request, params) => {
    const { user } = await requireUser(backend, request);
    const rows = await backend
      .rpc("ai_audit_list", { p_user: user, p_shop: shopId(params.shop), p_limit: 100 })
      .catch((error) => {
        if (error instanceof BackendError && /not allowed/.test(error.message))
          throw new HttpError(403, "Only a shop owner or admin can see the AI history.");
        throw error;
      });
    return json(rows);
  });

  router.on("POST", "/api/ai/shops/:shop/proxy/:provider/*", async (request, params) => {
    const { user } = await requireUser(backend, request);
    const shop = shopId(params.shop);
    const provider = params.provider as ProviderId;
    const upstream = UPSTREAM[provider];
    if (!upstream) throw new HttpError(404, "That provider isn't supported.");
    const path = params["*"] ?? "";
    if (!upstream.allow.test(path)) throw new HttpError(404, "That call isn't allowed through the shop's AI.");
    const size = Number(request.headers.get("content-length") ?? 0);
    if (size > MAX_BODY) throw new HttpError(413, "That message is too large. Attach smaller files.");

    const found = (await backend.rpc("ai_secret", { p_user: user, p_shop: shop })) as ShopSecret | null;
    if (!found) throw new HttpError(403, "This shop has no AI connected, or you're not a member.");
    if (found.provider !== provider) throw new HttpError(409, "The shop's AI changed. Reload the page.");
    if (found.requests >= found.monthlyLimit)
      throw new HttpError(
        429,
        `This shop used its ${found.monthlyLimit} AI requests for this month. An owner or admin can raise the limit.`,
      );
    if (!options.secret) throw new HttpError(503, "This server can't read stored keys. Ask the app's admin to set AI_SECRET.");
    let key: string;
    try {
      key = open(found.secret, options.secret);
    } catch {
      throw new HttpError(503, "The shop's AI key can't be read. An owner or admin should connect it again.");
    }

    const headers: Record<string, string> = {};
    for (const name of PASS_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers[name] = value;
    }
    if (provider === "anthropic") headers["anthropic-version"] ??= "2023-06-01";
    const target = new URL(path, upstream.base);
    target.search = new URL(request.url).search;
    const answer = await fetcher(target, {
      method: "POST",
      headers: { ...headers, ...upstream.auth(key) },
      body: request.body,
      duplex: "half",
      signal: request.signal,
    } as RequestInit);

    const out = new Headers({ "cache-control": "no-store" });
    const type = answer.headers.get("content-type");
    if (type) out.set("content-type", type);
    if (!answer.body) return new Response(null, { status: answer.status, headers: out });

    // Pass the answer through as it streams, keeping its start and end to read the usage numbers.
    let head = "";
    let tail = "";
    let total = 0;
    const decoder = new TextDecoder();
    const count = async () => {
      if (!answer.ok) return;
      // A short answer is whole in `head`; joining it to `tail` would repeat it and break a JSON body.
      const usage = usageFromBody(provider, total <= KEEP ? head : `${head}\n${tail}`);
      await backend
        .rpc("ai_count", {
          p_user: user,
          p_shop: shop,
          p_input: usage.input,
          p_output: usage.output,
          p_detail: { provider },
        })
        .catch(() => console.error("[gateway] usage was not recorded"));
    };
    const body = answer.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          const text = decoder.decode(chunk, { stream: true });
          total += text.length;
          if (head.length < KEEP) head += text.slice(0, KEEP - head.length);
          tail = (tail + text).slice(-KEEP);
          controller.enqueue(chunk);
        },
        async flush() {
          await count();
        },
      }),
    );
    return new Response(body, { status: answer.status, headers: out });
  });
}
