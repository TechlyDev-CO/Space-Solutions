/** Shared types for AI connections. Every file in src/ai builds on these. */

export type ProviderId = "openrouter" | "anthropic" | "openai" | "google";

export const PROVIDERS: Record<ProviderId, { name: string; keysUrl: string }> = {
  openrouter: { name: "OpenRouter", keysUrl: "https://openrouter.ai/settings/keys" },
  anthropic: { name: "Anthropic (Claude)", keysUrl: "https://platform.claude.com/settings/keys" },
  openai: { name: "OpenAI", keysUrl: "https://platform.openai.com/api-keys" },
  google: { name: "Google (Gemini)", keysUrl: "https://aistudio.google.com/apikey" },
};

/** The person's link to an AI provider. The key never leaves the browser. */
export interface Connection {
  provider: ProviderId;
  key: string;
  /** Model id in the provider's own naming, for example claude-opus-5-5. */
  model: string;
  /** Shown to the person, for example "OpenRouter (one click)". */
  label: string;
  /** true: kept in localStorage on this device. false: this tab only (sessionStorage). */
  remember: boolean;
  /** ISO time the key stops working, when the provider told us. */
  expiresAt?: string;
  /** The shop's own AI: calls go through Cabinet Studio's gateway with the shop's key, and `key` is empty. */
  via?: { shopId: string };
}

/** The two browser stores, injectable so tests can use fakes. */
export interface ConnectionStores {
  session: Storage;
  local: Storage;
}
