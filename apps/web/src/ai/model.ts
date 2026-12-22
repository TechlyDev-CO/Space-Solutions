import type { LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { listOllamaModels, localModelName, normalizeOllamaUrl } from "./ollama";
import type { Connection, ConnectionProvider, ProviderId } from "./types";

/** Used when the person hasn't picked a model, or the provider gave no list. */
export const DEFAULT_MODEL: Record<ProviderId, string> = {
  anthropic: "claude-opus-5-5",
  openrouter: "anthropic/claude-opus-5.5",
  openai: "gpt-5",
  google: "gemini-2.5-pro",
};

/** Most capable first. The first id in the provider's list that matches wins. */
export const PREFERRED: Record<ProviderId, RegExp[]> = {
  anthropic: [/^claude-opus-5-5$/, /^claude-sonnet-5-5$/, /^claude-opus/, /^claude-sonnet/],
  openrouter: [/^anthropic\/claude-opus-5\.5$/, /^anthropic\/claude-sonnet-5\.5$/, /^anthropic\/claude/],
  openai: [/^gpt-6(\.\d+)?$/, /^gpt-6/, /^gpt-5(\.\d+)?$/, /^gpt-5/],
  google: [/^gemini-3(\.\d+)?-pro$/, /^gemini-3.*pro/, /^gemini-2\.5-pro$/, /^gemini/],
};

/** Pick the model to use from the ids a provider listed. */
export function pickModel(provider: ProviderId, models: readonly string[]): string {
  for (const pattern of PREFERRED[provider]) {
    const match = models.find((id) => pattern.test(id));
    if (match) return match;
  }
  return DEFAULT_MODEL[provider];
}

/** Keep the ids that can chat. Providers also list embedding, speech and image models. */
export function chatModels(provider: ConnectionProvider, models: readonly string[]): string[] {
  const not = /all-minilm|embed|whisper|tts|audio|transcribe|moderation|dall-e|image|realtime|rerank/i;
  const keep = (id: string) => {
    if (not.test(id)) return false;
    if (provider === "ollama") return localModelName(id);
    if (provider === "openai") return /^(gpt|o\d|chatgpt)/.test(id);
    if (provider === "google") return id.startsWith("gemini");
    return true;
  };
  return [...new Set(models)].filter(keep).sort();
}

/** The AI SDK model for a connection. Calls go straight from the browser to the provider. */
/**
 * Calls for the shop's own AI go to our gateway, which adds the shop's key. The provider SDK still builds the request;
 * this swaps its key header for the person's sign-in token.
 */
export function gatewayFetch(token: () => Promise<string>, fetcher: typeof fetch = globalThis.fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.delete("x-api-key");
    headers.delete("x-goog-api-key");
    headers.delete("anthropic-dangerous-direct-browser-access");
    headers.set("authorization", `Bearer ${await token()}`);
    return fetcher(input, { ...init, headers });
  }) as typeof fetch;
}

/** Where the gateway takes a provider's calls for one shop. */
export function gatewayBase(shopId: string, provider: ProviderId, origin = globalThis.location?.origin ?? ""): string {
  return `${origin}/api/ai/shops/${encodeURIComponent(shopId)}/proxy/${provider}`;
}

export function createModel(
  connection: Connection,
  fetcher?: typeof fetch,
  shopToken?: () => Promise<string>,
): LanguageModel {
  if (connection.provider === "ollama") {
    const base = connection.baseUrl ? normalizeOllamaUrl(connection.baseUrl) : null;
    if (!base) throw new Error("Ollama must run on this computer (localhost:11434).");
    const model = connection.model;
    if (!chatModels("ollama", [model]).length) throw new Error("Choose an installed local chat model.");
    const localFetch: typeof fetch = async (input, init) => {
      // A saved name may later be replaced with a cloud alias. Recheck before sending job data.
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const current = await listOllamaModels(base, fetcher, signal);
      signal?.throwIfAborted();
      if (!current.ok || !current.models.includes(model)) throw new Error("Check your local Ollama model in AI providers.");
      return (fetcher ?? globalThis.fetch)(input, { ...init, redirect: "error" });
    };
    return createOpenAI({ apiKey: "ollama", baseURL: `${base}/v1`, fetch: localFetch }).chat(model);
  }
  const model = connection.model || DEFAULT_MODEL[connection.provider];
  if (connection.via) {
    if (!shopToken) throw new Error("Sign in to use the shop's AI.");
    const through = { apiKey: "shop", baseURL: gatewayBase(connection.via.shopId, connection.provider), fetch: gatewayFetch(shopToken, fetcher) };
    switch (connection.provider) {
      case "anthropic":
        return createAnthropic(through)(model);
      case "openai":
        return createOpenAI(through)(model);
      case "google":
        return createGoogleGenerativeAI(through)(model);
      case "openrouter":
        return createOpenRouter({ ...through, headers: { "X-Title": "Cabinet Studio" } }).chat(model);
    }
  }
  const custom = fetcher ? { fetch: fetcher } : {};
  switch (connection.provider) {
    case "anthropic":
      return createAnthropic({
        apiKey: connection.key,
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
        ...custom,
      })(model);
    case "openai":
      return createOpenAI({ apiKey: connection.key, ...custom })(model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: connection.key, ...custom })(model);
    case "openrouter":
      return createOpenRouter({
        apiKey: connection.key,
        headers: { "X-Title": "Cabinet Studio" },
        ...custom,
      }).chat(model);
  }
}
