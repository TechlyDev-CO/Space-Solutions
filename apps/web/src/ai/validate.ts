import { listOllamaModels } from "./ollama";
import type { Connection, ProviderId } from "./types";
import { PROVIDERS } from "./types";

export type ValidationFailure = "connector-key" | "invalid" | "no-credit" | "network" | "unknown";

export type ValidateResult =
  | { ok: true; models: string[] }
  | { ok: false; reason: ValidationFailure; status?: number };

const PROVIDER_CONFIG: Record<
  ProviderId,
  { url: string; headers(key: string): Record<string, string>; parseModels(json: unknown): string[] }
> = {
  anthropic: {
    url: "https://api.anthropic.com/v1/models",
    headers(key) {
      return {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      };
    },
    parseModels(json: unknown): string[] {
      const body = json as { data?: Array<{ id: string }> };
      if (!Array.isArray(body?.data)) return [];
      return body.data.map((m) => m.id);
    },
  },
  openai: {
    url: "https://api.openai.com/v1/models",
    headers(key) {
      return { Authorization: `Bearer ${key}` };
    },
    parseModels(json: unknown): string[] {
      const body = json as { data?: Array<{ id: string }> };
      if (!Array.isArray(body?.data)) return [];
      return body.data.map((m) => m.id);
    },
  },
  google: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    headers(key) {
      return { "x-goog-api-key": key };
    },
    parseModels(json: unknown): string[] {
      const body = json as { models?: Array<{ name: string }> };
      if (!Array.isArray(body?.models)) return [];
      return body.models.map((m) => m.name.replace(/^models\//, ""));
    },
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/key",
    headers(key) {
      return { Authorization: `Bearer ${key}` };
    },
    parseModels(json: unknown): string[] {
      const body = json as { data?: { limit_remaining: number | null } };
      if (!body?.data || typeof body.data !== "object") return [];
      if (typeof body.data.limit_remaining === "number" && body.data.limit_remaining <= 0) {
        return [];
      }
      return [];
    },
  },
};

export async function validateKey(
  provider: ProviderId,
  key: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<ValidateResult> {
  // A Cabinet Studio key grants shop access. Never send it to a model provider.
  if (key.trim().startsWith("csk_")) return { ok: false, reason: "connector-key" };
  const cfg = PROVIDER_CONFIG[provider];
  try {
    const res = await fetcher(cfg.url, {
      method: "GET",
      headers: cfg.headers(key),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, reason: "invalid", status: res.status };
    }
    if (res.status === 402) {
      return { ok: false, reason: "no-credit", status: res.status };
    }
    if (!res.ok) {
      return { ok: false, reason: "unknown", status: res.status };
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return { ok: false, reason: "unknown", status: res.status };
    }

    if (provider === "openrouter") {
      const body = json as { data?: { limit_remaining: number | null } };
      if (
        body?.data &&
        typeof body.data.limit_remaining === "number" &&
        body.data.limit_remaining <= 0
      ) {
        return { ok: false, reason: "no-credit", status: 200 };
      }
    }

    const models = cfg.parseModels(json);
    return { ok: true, models };
  } catch {
    return { ok: false, reason: "network" };
  }
}

export function reasonMessage(provider: ProviderId, reason: ValidationFailure): string {
  const name = PROVIDERS[provider].name;
  switch (reason) {
    case "connector-key":
      return `That key connects Claude to Cabinet Studio. Enter a key from ${name} to chat here.`;
    case "invalid":
      return "That key was refused. Check that you copied all of it.";
    case "no-credit":
      return "That account has no credit left. Add credit with the provider, then try again.";
    case "network":
      return `Couldn't reach ${name}. Check your connection.`;
    case "unknown":
      return `${name} didn't accept the check. Try again in a minute.`;
  }
}

/** What a connection test found. `ms` is how long the provider took to answer. */
export type TestResult =
  | { ok: true; models: string[]; ms: number }
  | { ok: false; message: string; ms?: number };

const TEST_LIMIT_MS = 10_000;

/**
 * Check a saved connection the same way it was first checked: list models with its own key, at its own provider.
 * Nothing is sent anywhere new. The shop's shared AI is managed in Team and is not tested here.
 */
export async function testConnection(connection: Connection, fetcher: typeof fetch = globalThis.fetch): Promise<TestResult> {
  const limited: typeof fetch = (input, init) => fetcher(input, { ...init, signal: AbortSignal.timeout(TEST_LIMIT_MS) });
  const started = Date.now();
  const took = () => Date.now() - started;
  if (connection.via) return { ok: false, message: "The shop's shared AI is managed in Team." };
  if (connection.provider === "ollama") {
    const result = await listOllamaModels(connection.baseUrl ?? "", limited);
    if (result.ok) return { ok: true, models: result.models, ms: took() };
    return {
      ok: false,
      message:
        result.reason === "offline"
          ? "Couldn't reach Ollama on this computer. Start it, and allow this site with OLLAMA_ORIGINS."
          : "Ollama didn't accept the check. Allow this site with OLLAMA_ORIGINS, then try again.",
    };
  }
  const result = await validateKey(connection.provider, connection.key, limited);
  if (result.ok) return { ok: true, models: result.models, ms: took() };
  return { ok: false, message: reasonMessage(connection.provider, result.reason), ms: took() };
}
