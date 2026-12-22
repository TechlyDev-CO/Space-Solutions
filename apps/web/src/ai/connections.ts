import { isOllamaUrl, localModelName } from "./ollama";
import { PROVIDERS, type Connection, type ConnectionStores } from "./types";

export function connectionKey(scope: string): string {
  return `cabinet-studio-ai:${scope}`;
}

function resolve(stores?: ConnectionStores): Required<ConnectionStores> {
  return stores ?? { session: window.sessionStorage, local: window.localStorage };
}

function isVia(via: unknown): boolean {
  return typeof via === "object" && via !== null && typeof (via as { shopId?: unknown }).shopId === "string";
}

export function isValid(c: unknown): c is Connection {
  if (typeof c !== "object" || c === null) return false;
  const o = c as Record<string, unknown>;
  return (
    typeof o.provider === "string" &&
    typeof o.key === "string" &&
    (o.provider === "ollama"
      ? o.key === "" && o.via == null && isOllamaUrl(o.baseUrl) && typeof o.model === "string" && localModelName(o.model)
      : Object.hasOwn(PROVIDERS, o.provider) && (o.via == null ? o.key.length > 0 : isVia(o.via) && o.key === "")) &&
    typeof o.model === "string" &&
    o.model.length > 0 &&
    typeof o.label === "string" &&
    typeof o.remember === "boolean"
  );
}

function read(stores: Required<ConnectionStores>, key: string): Connection | null {
  const raw = stores.session.getItem(key) ?? stores.local.getItem(key);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function remove(stores: Required<ConnectionStores>, key: string): void {
  stores.session.removeItem(key);
  stores.local.removeItem(key);
}

export function loadConnection(scope: string, stores?: ConnectionStores): Connection | null {
  const s = resolve(stores);
  return read(s, connectionKey(scope));
}

export function saveConnection(scope: string, c: Connection, stores?: ConnectionStores): void {
  const s = resolve(stores);
  const key = connectionKey(scope);
  remove(s, key);

  if (c.remember) {
    s.local.setItem(key, JSON.stringify(c));
  } else {
    s.session.setItem(key, JSON.stringify(c));
  }
}

export function clearConnection(scope: string, stores?: ConnectionStores): void {
  remove(resolve(stores), connectionKey(scope));
}

export function migrateLegacyKey(scope: string, stores?: ConnectionStores): Connection | null {
  const s = resolve(stores);
  const legacyKey = "cabinet-studio-claude-key";
  const raw = s.local.getItem(legacyKey);
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  const conn: Connection = {
    provider: "anthropic",
    key: trimmed,
    model: "claude-opus-5-5",
    label: "Claude API key",
    remember: true,
  };

  s.local.removeItem(legacyKey);
  saveConnection(scope, conn, stores);
  return conn;
}