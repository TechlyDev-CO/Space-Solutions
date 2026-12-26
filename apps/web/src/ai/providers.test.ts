import { loadConnection, saveConnection } from "./connections";
import { describe, it, expect } from "vitest";
import {
  clearProviders, identityOf, keyHint, loadProviders, providersKey, removeProvider, routedConnection, routesKey, setRoute,
  updateProvider, upsertProvider,
} from "./providers";
import type { Connection, ConnectionStores } from "./types";

class FakeStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}
const stores = (): ConnectionStores => ({ session: new FakeStorage(), local: new FakeStorage() });

const claude: Connection = { provider: "anthropic", key: "sk-ant-aaaaaaaa1111", model: "claude-opus-5-5", label: "Claude", remember: true };
const gpt: Connection = { provider: "openai", key: "sk-oai-bbbbbbbb2222", model: "gpt-5", label: "OpenAI", remember: false };
const ollama: Connection = { provider: "ollama", key: "", baseUrl: "http://localhost:11434", model: "llama3.2", label: "Ollama", remember: true };

describe("saved providers", () => {
  it("keeps several providers, split by where each key may live", () => {
    const s = stores();
    upsertProvider("shop:1", claude, { models: ["claude-opus-5-5"] }, s);
    upsertProvider("shop:1", gpt, {}, s);
    upsertProvider("shop:1", ollama, {}, s);
    const state = loadProviders("shop:1", s);
    expect(state.providers.map((p) => p.connection.provider).sort()).toEqual(["anthropic", "ollama", "openai"]);
    // The tab-only key is not in localStorage.
    expect(s.local.getItem(providersKey("shop:1"))).not.toContain("sk-oai-bbbbbbbb2222");
    expect(s.session.getItem(providersKey("shop:1"))).toContain("sk-oai-bbbbbbbb2222");
  });

  it("updates the same account instead of adding a copy", () => {
    const s = stores();
    const id = upsertProvider("a", claude, {}, s);
    expect(upsertProvider("a", { ...claude, model: "claude-sonnet-5-5" }, {}, s)).toBe(id);
    const state = loadProviders("a", s);
    expect(state.providers).toHaveLength(1);
    expect(state.providers[0].connection.model).toBe("claude-sonnet-5-5");
    // A second key for the same provider is a second provider.
    upsertProvider("a", { ...claude, key: "sk-ant-cccccccc3333" }, {}, s);
    expect(loadProviders("a", s).providers).toHaveLength(2);
  });

  it("keeps each scope apart", () => {
    const s = stores();
    upsertProvider("shop:1", claude, {}, s);
    expect(loadProviders("shop:2", s).providers).toEqual([]);
  });

  it("drops stored entries that are not valid connections", () => {
    const s = stores();
    s.local.setItem(providersKey("x"), JSON.stringify([{ id: "1", connection: { provider: "openai", key: "" }, models: [] }, { id: "2", connection: { ...ollama, baseUrl: "http://10.0.0.1:11434" }, models: [] }, "junk"]));
    s.local.setItem(routesKey("x"), "not json");
    expect(loadProviders("x", s)).toEqual({ providers: [], routes: {} });
  });

  it("removing a provider blocks its tasks across tabs until a fresh choice", () => {
    const s = stores();
    const id = upsertProvider("a", claude, {}, s);
    setRoute("a", "ask", id, s);
    expect(loadProviders("a", s).routes.ask).toBe(id);
    const other = { ...stores(), local: s.local };
    removeProvider("a", id, s);
    expect(loadProviders("a", other)).toEqual({ providers: [], routes: { ask: id } });
    expect(routedConnection(loadProviders("a", other), "ask", gpt)).toBeNull();
    setRoute("a", "ask", null, other);
    expect(routedConnection(loadProviders("a", s), "ask", gpt)).toBe(gpt);
  });

  it("ignores a route to something that is not saved", () => {
    const s = stores();
    setRoute("a", "ask", "ghost", s);
    expect(loadProviders("a", s).routes).toEqual({});
  });

  it("records a model change and a test result", () => {
    const s = stores();
    const id = upsertProvider("a", claude, {}, s);
    updateProvider("a", id, { model: "claude-haiku-5-5", models: ["claude-haiku-5-5"], test: { at: "2026-01-01T00:00:00Z", ok: true, ms: 185 } }, s);
    const [p] = loadProviders("a", s).providers;
    expect(p.connection.model).toBe("claude-haiku-5-5");
    expect(p.test).toEqual({ at: "2026-01-01T00:00:00Z", ok: true, ms: 185 });
  });

  it("clears everything for a scope", () => {
    const s = stores();
    const id = upsertProvider("a", claude, {}, s);
    upsertProvider("a", gpt, {}, s);
    setRoute("a", "layout", id, s);
    clearProviders("a", s);
    expect(loadProviders("a", s)).toEqual({ providers: [], routes: {} });
    expect(s.local.getItem(routesKey("a"))).toBeNull();
  });

  it("never stores more than four key characters in a hint", () => {
    expect(keyHint(claude)).toBe("1111");
    expect(keyHint(ollama)).toBe("");
    expect(identityOf(ollama)).toBe("ollama|http://localhost:11434");
  });
});

describe("routedConnection", () => {
  it("uses the default connection when a task has no route", () => {
    expect(routedConnection({ providers: [], routes: {} }, "ask", claude)).toBe(claude);
    expect(routedConnection({ providers: [], routes: {} }, "ask", null)).toBeNull();
  });

  it("uses the routed provider and blocks missing assignments", () => {
    const s = stores();
    const id = upsertProvider("a", ollama, {}, s);
    setRoute("a", "layout", id, s);
    const state = loadProviders("a", s);
    expect(routedConnection(state, "layout", claude)).toEqual(ollama);
    expect(routedConnection(state, "ask", claude)).toBe(claude);
    expect(routedConnection({ ...state, routes: { layout: "gone" } }, "layout", claude)).toBeNull();
  });

  it("prefers the live default over its older saved copy", () => {
    const s = stores();
    const id = upsertProvider("a", claude, {}, s);
    setRoute("a", "ask", id, s);
    const live = { ...claude, model: "claude-haiku-5-5" };
    expect(routedConnection(loadProviders("a", s), "ask", live)).toBe(live);
  });
});

it("keeps a tab-only route when another tab edits shared providers", () => {
  const first = stores();
  const second = { ...stores(), local: first.local };
  const shared = upsertProvider("shop", claude, {}, first);
  const privateId = upsertProvider("shop", gpt, {}, first);
  setRoute("shop", "quote", privateId, first);
  setRoute("shop", "ask", shared, second);
  updateProvider("shop", shared, {model:"different"}, second);
  expect(loadProviders("shop", first).routes).toEqual({quote:privateId, ask:shared});
  expect(loadProviders("shop", second).routes).toEqual({ask:shared});
  removeProvider("shop", privateId, first);
  expect(routedConnection(loadProviders("shop", first), "quote", claude)).toBeNull();
  expect(loadProviders("shop", second).routes.quote).toBeUndefined();
});

it("blocks removed overrides and forgets keys made tab-only", () => {
  const s = stores();
  const saved = upsertProvider("shop", claude, {}, s);
  const tab = upsertProvider("shop", gpt, {}, s);
  setRoute("shop", "ask", saved, s);
  setRoute("shop", "ask", tab, s);
  removeProvider("shop", tab, s);
  expect(routedConnection(loadProviders("shop", s), "ask", claude)).toBeNull();
  setRoute("shop", "ask", saved, s);
  const other = { ...stores(), local: s.local };
  saveConnection("shop", claude, other);
  upsertProvider("shop", {...claude, remember:false}, {}, s);
  expect(loadConnection("shop", other)).toBeNull();
  expect(s.local.getItem(providersKey("shop"))).toBeNull();
  expect(routedConnection(loadProviders("shop", other), "ask", gpt)).toBeNull();
  expect(loadProviders("shop", s).routes.ask).toBe(saved);
});

it("removes a hidden device default without clearing this tab's different default", () => {
  const first = stores();
  const second = { ...stores(), local: first.local };
  saveConnection("shop", gpt, first);
  upsertProvider("shop", gpt, {}, first);
  saveConnection("shop", claude, second);
  const sharedId = upsertProvider("shop", claude, {}, second);
  expect(loadConnection("shop", first)).toEqual(gpt);
  removeProvider("shop", sharedId, first);
  expect(loadConnection("shop", first)).toEqual(gpt);
  expect(loadConnection("shop", second)).toBeNull();
  expect(loadProviders("shop", second).providers).toEqual([]);
});

it("clears a stale model check only when the selected model changes", () => {
  const s = stores();
  const test = { at: "2026-01-01", ok: false, message: "Missing model" };
  const id = upsertProvider("shop", ollama, { test }, s);
  updateProvider("shop", id, { model: ollama.model }, s);
  expect(loadProviders("shop", s).providers[0].test).toEqual(test);
  updateProvider("shop", id, { model: "another" }, s);
  expect(loadProviders("shop", s).providers[0].test).toBeUndefined();
});
