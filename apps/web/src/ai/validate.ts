import type { ProviderId } from "./types";
import { PROVIDERS } from "./types";

type ValidationFailure = "connector-key" | "invalid" | "no-credit" | "network" | "unknown";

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