import { connectionKey, isValid, readConnection } from "./connections";
import type { Connection, ConnectionStores } from "./types";

/** The jobs the app does with an AI. Each one can use a different saved provider. */
export type TaskId = "ask" | "layout" | "quote";

export const TASKS: ReadonlyArray<{ id: TaskId; title: string; note: string }> = [
  { id: "ask", title: "Ask AI chat", note: "Questions about the shop and jobs, attached files and photos, changes you approve" },
  { id: "quote", title: "Review estimate", note: "Check costs and missing rates before quoting" },
  { id: "layout", title: "Suggest a layout", note: "Cabinet run layouts from your brief in the designer" },
];

export interface TestRecord {
  /** ISO time of the check. */
  at: string;
  ok: boolean;
  ms?: number;
  message?: string;
}

/** One saved connection. The key lives only in this browser. */
export interface SavedProvider {
  id: string;
  connection: Connection;
  /** Model ids the provider listed at the last check. Not secret. */
  models: string[];
  test?: TestRecord;
}

export interface ProviderState {
  providers: SavedProvider[];
  /** Task to the saved provider that handles it. A task with no entry uses the default connection. */
  routes: Partial<Record<TaskId, string>>;
}

export const EMPTY: ProviderState = Object.freeze({ providers: [], routes: {} }) as ProviderState;

export function providersKey(scope: string): string {
  return `cabinet-studio-ai-providers:${scope}`;
}

export function routesKey(scope: string): string {
  return `cabinet-studio-ai-routes:${scope}`;
}

function resolve(stores?: ConnectionStores): ConnectionStores {
  return stores ?? { session: window.sessionStorage, local: window.localStorage };
}

/** Two connections are the same saved provider when they reach the same account at the same place. */
export function identityOf(c: Connection): string {
  if (c.via) return `via|${c.via.shopId}|${c.provider}`;
  if (c.provider === "ollama") return `ollama|${c.baseUrl ?? ""}`;
  return `${c.provider}|${c.key}`;
}

/** The end of a key, to tell two keys for the same provider apart. Never more than four characters. */
export function keyHint(c: Connection): string {
  return c.key.length >= 12 ? c.key.slice(-4) : "";
}

function cleanTest(value: unknown): TestRecord | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const o = value as Record<string, unknown>;
  if (typeof o.at !== "string" || typeof o.ok !== "boolean") return undefined;
  return {
    at: o.at,
    ok: o.ok,
    ...(typeof o.ms === "number" ? { ms: o.ms } : {}),
    ...(typeof o.message === "string" ? { message: o.message.slice(0, 300) } : {}),
  };
}

function cleanList(raw: string | null): SavedProvider[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedProvider[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string" || !o.id || !isValid(o.connection)) continue;
      const models = Array.isArray(o.models) ? o.models.filter((m): m is string => typeof m === "string").slice(0, 400) : [];
      out.push({ id: o.id, connection: o.connection, models, test: cleanTest(o.test) });
    }
    return out;
  } catch {
    return [];
  }
}

function cleanRoutes(raw: string | null, providers: SavedProvider[]): ProviderState["routes"] {
  if (raw === null) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const routes: ProviderState["routes"] = {};
    for (const task of TASKS) {
      const id = parsed?.[task.id];
      if (typeof id === "string" && providers.some((p) => p.id === id)) routes[task.id] = id;
    }
    return routes;
  } catch {
    return {};
  }
}

function build(local: string | null, session: string | null, routes: string | null, sessionRoutes: string | null): ProviderState {
  const seen = new Set<string>();
  const providers = [...cleanList(local), ...cleanList(session)].filter((p) => !seen.has(p.id) && !!seen.add(p.id));
  return { providers, routes: { ...cleanRoutes(routes, providers), ...cleanRoutes(sessionRoutes, providers) } };
}

export function loadProviders(scope: string, stores?: ConnectionStores): ProviderState {
  const s = resolve(stores);
  return build(s.local.getItem(providersKey(scope)), s.session.getItem(providersKey(scope)), s.local.getItem(routesKey(scope)), s.session.getItem(routesKey(scope)));
}

/** Providers kept on this device go to localStorage, the rest to this tab's sessionStorage, like a single connection does. */
function write(scope: string, state: ProviderState, stores?: ConnectionStores): void {
  const s = resolve(stores);
  const put = (store: Storage, key: string, value: unknown, empty: boolean) => {
    if (empty) store.removeItem(key);
    else store.setItem(key, JSON.stringify(value));
  };
  const kept = state.providers.filter((p) => p.connection.remember);
  const tab = state.providers.filter((p) => !p.connection.remember);
  put(s.local, providersKey(scope), kept, kept.length === 0);
  put(s.session, providersKey(scope), tab, tab.length === 0);
  // A tab-only override must neither replace the shared choice nor disappear on a different tab's write.
  const shared = cleanRoutes(s.local.getItem(routesKey(scope)), kept);
  const overrides: ProviderState["routes"] = {};
  for (const { id } of TASKS) {
    const target = state.routes[id];
    if (!target) delete shared[id];
    else if (tab.some(p => p.id === target)) overrides[id] = target;
    else shared[id] = target;
  }
  put(s.local, routesKey(scope), shared, Object.keys(shared).length === 0);
  put(s.session, routesKey(scope), overrides, Object.keys(overrides).length === 0);
  notify();
}

function newId(): string {
  const c = globalThis.crypto;
  return typeof c?.randomUUID === "function" ? c.randomUUID() : `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Save a connection, or update the saved one that points at the same account. Returns its id. */
export function upsertProvider(
  scope: string,
  connection: Connection,
  extra: { models?: string[]; test?: TestRecord } = {},
  stores?: ConnectionStores,
): string {
  const state = loadProviders(scope, stores);
  const identity = identityOf(connection);
  const existing = state.providers.find((p) => identityOf(p.connection) === identity);
  if (!connection.remember) {
    // A session default can hide a remembered copy of the key being made tab-only.
    const { local } = resolve(stores);
    const key = connectionKey(scope);
    const saved = readConnection(local.getItem(key));
    if (saved && identityOf(saved) === identity) local.removeItem(key);
  }
  const id = existing?.id ?? newId();
  const next: SavedProvider = {
    id,
    connection,
    models: extra.models ?? existing?.models ?? [],
    test: extra.test ?? existing?.test,
  };
  write(
    scope,
    { ...state, providers: existing ? state.providers.map((p) => (p.id === id ? next : p)) : [...state.providers, next] },
    stores,
  );
  return id;
}

export function updateProvider(
  scope: string,
  id: string,
  change: { model?: string; models?: string[]; test?: TestRecord },
  stores?: ConnectionStores,
): void {
  const state = loadProviders(scope, stores);
  if (!state.providers.some((p) => p.id === id)) return;
  write(
    scope,
    {
      ...state,
      providers: state.providers.map((p) =>
        p.id !== id
          ? p
          : {
              ...p,
              connection: change.model ? { ...p.connection, model: change.model } : p.connection,
              models: change.models ?? p.models,
              test: change.test ?? p.test,
            },
      ),
    },
    stores,
  );
}

export function removeProvider(scope: string, id: string, stores?: ConnectionStores): void {
  const state = loadProviders(scope, stores);
  // The device default may be hidden by a different session default in this tab.
  const removed = state.providers.find(p => p.id === id);
  if (!removed) return;
  const { local, session } = resolve(stores);
  for (const storage of [local, session]) {
    const key = connectionKey(scope);
    const saved = readConnection(storage.getItem(key));
    if (saved && identityOf(saved) === identityOf(removed.connection)) storage.removeItem(key);
  }
  // Removing a tab override reveals any device-wide choice underneath it.
  const shared = cleanRoutes(resolve(stores).local.getItem(routesKey(scope)), state.providers.filter(p => p.connection.remember));
  const routes = { ...state.routes };
  for (const { id: task } of TASKS) {
    if (routes[task] !== id) continue;
    if (shared[task] && shared[task] !== id) routes[task] = shared[task];
    else delete routes[task];
  }
  write(scope, { providers: state.providers.filter((p) => p.id !== id), routes }, stores);
}

export function setRoute(scope: string, task: TaskId, id: string | null, stores?: ConnectionStores): void {
  const state = loadProviders(scope, stores);
  const routes = { ...state.routes };
  if (id && state.providers.some((p) => p.id === id)) routes[task] = id;
  else delete routes[task];
  write(scope, { ...state, routes }, stores);
}

/** Forget every saved provider and route for this scope. Sign-out calls this. */
export function clearProviders(scope: string, stores?: ConnectionStores): void {
  const s = resolve(stores);
  s.local.removeItem(providersKey(scope));
  s.session.removeItem(providersKey(scope));
  s.local.removeItem(routesKey(scope));
  s.session.removeItem(routesKey(scope));
  notify();
}

/**
 * The connection a task should use: its routed provider, or the default connection when the task has no route
 * or the route points at something that was removed. The default wins over its own saved copy, which can be older.
 */
export function routedConnection(state: ProviderState, task: TaskId, active: Connection | null): Connection | null {
  const id = state.routes[task];
  const saved = id ? state.providers.find((p) => p.id === id) : undefined;
  if (!saved) return active;
  if (active && identityOf(active) === identityOf(saved.connection)) return active;
  return saved.connection;
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeProviders(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith("cabinet-studio-ai-providers:") || event.key.startsWith("cabinet-studio-ai-routes:")) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

let cache: { scope: string; raw: string; state: ProviderState } | null = null;

/** The same object until something changes, so React can compare it. */
export function providerSnapshot(scope: string): ProviderState {
  if (typeof window === "undefined") return EMPTY;
  const s = resolve();
  const raw = [s.local.getItem(providersKey(scope)), s.session.getItem(providersKey(scope)), s.local.getItem(routesKey(scope)), s.session.getItem(routesKey(scope))];
  const joined = JSON.stringify(raw);
  if (cache && cache.scope === scope && cache.raw === joined) return cache.state;
  const state = build(raw[0], raw[1], raw[2], raw[3]);
  cache = { scope, raw: joined, state };
  return state;
}
