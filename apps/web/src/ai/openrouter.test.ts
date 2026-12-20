import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { createVerifier, challengeFor } from "./pkce";
import {
  PENDING_KEY,
  startOpenRouterConnect,
  finishOpenRouterConnect,
  isOpenRouterCallback,
} from "./openrouter";

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

describe("pkce", () => {
  it("verifier is 64 url-safe characters and differs between calls", () => {
    const a = createVerifier();
    const b = createVerifier();
    expect(a).toHaveLength(64);
    expect(b).toHaveLength(64);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("challenge matches node sha256", async () => {
    const v = createVerifier();
    const expected = createHash("sha256").update(v).digest("base64url");
    const actual = await challengeFor(v);
    expect(actual).toBe(expected);
  });
});

describe("openrouter", () => {
  it("start url carries every parameter", async () => {
    const store = new FakeStorage();
    const url = await startOpenRouterConnect({
      limitUsd: 20,
      expiration: "30-days",
      origin: "https://example.com",
      store,
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://openrouter.ai");
    expect(parsed.pathname).toBe("/auth");
    expect(parsed.searchParams.get("limit")).toBe("20");
    expect(parsed.searchParams.get("expiration")).toBe("30-days");
    expect(parsed.searchParams.get("callback_url")).toBe("https://example.com/?connect=openrouter");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("key_label")).toBe("Cabinet Studio");
    expect(parsed.searchParams.get("state")).toBeTruthy();
    expect(parsed.searchParams.get("code_challenge")).toBeTruthy();
  });

  it("finish refuses without a pending start", async () => {
    const store = new FakeStorage();
    const result = await finishOpenRouterConnect(new URL("https://example.com/?code=abc"), {
      store,
    });
    expect(result).toEqual({ ok: false, reason: "no-pending" });
  });

  it("finish refuses a wrong state", async () => {
    const store = new FakeStorage();
    await startOpenRouterConnect({ origin: "https://example.com", store });

    const result = await finishOpenRouterConnect(
      new URL("https://example.com/?code=some-code&state=wrong-state"),
      { store }
    );
    expect(result).toEqual({ ok: false, reason: "state-mismatch" });
  });

  it("finish exchanges once", async () => {
    const store = new FakeStorage();
    const url = await startOpenRouterConnect({ origin: "https://example.com", store });
    const parsed = new URL(url);
    const stored = JSON.parse(store.getItem(PENDING_KEY)!);
    const code = "test-code-123";

    let callCount = 0;
    const fetcher = (_input: RequestInfo | URL, init?: RequestInit) => {
      callCount++;
      const body = JSON.parse(init!.body as string);
      expect(body.code_verifier).toBe(stored.verifier);
      expect(body.code).toBe(code);
      expect(body.code_challenge_method).toBe("S256");
      return Promise.resolve(new Response(JSON.stringify({ key: "sk-or-test-key" }), { status: 200 }));
    };

    const result1 = await finishOpenRouterConnect(
      new URL(`https://example.com/?code=${code}&state=${stored.state}`),
      { store, fetcher: fetcher as unknown as typeof fetch }
    );
    expect(result1).toEqual({ ok: true, key: "sk-or-test-key" });
    expect(callCount).toBe(1);

    const result2 = await finishOpenRouterConnect(
      new URL(`https://example.com/?code=${code}&state=${stored.state}`),
      { store, fetcher: fetcher as unknown as typeof fetch }
    );
    expect(result2).toEqual({ ok: false, reason: "no-pending" });
    expect(callCount).toBe(1);
  });

  it("a 403 reports exchange-failed", async () => {
    const store = new FakeStorage();
    await startOpenRouterConnect({ origin: "https://example.com", store });
    const stored = JSON.parse(store.getItem(PENDING_KEY)!);

    const fetcher = () => Promise.resolve(new Response("Forbidden", { status: 403 }));

    const result = await finishOpenRouterConnect(
      new URL(`https://example.com/?code=abc&state=${stored.state}`),
      { store, fetcher: fetcher as unknown as typeof fetch }
    );
    expect(result).toEqual({ ok: false, reason: "exchange-failed" });
  });

  it("an error param reports denied", async () => {
    const store = new FakeStorage();
    await startOpenRouterConnect({ origin: "https://example.com", store });
    const stored = JSON.parse(store.getItem(PENDING_KEY)!);

    const result = await finishOpenRouterConnect(
      new URL(`https://example.com/?error=access_denied&state=${stored.state}`),
      { store }
    );
    expect(result).toEqual({ ok: false, reason: "denied" });
  });

  it("no code param reports denied", async () => {
    const store = new FakeStorage();
    await startOpenRouterConnect({ origin: "https://example.com", store });
    const stored = JSON.parse(store.getItem(PENDING_KEY)!);

    const result = await finishOpenRouterConnect(
      new URL(`https://example.com/?state=${stored.state}`),
      { store }
    );
    expect(result).toEqual({ ok: false, reason: "denied" });
  });

  it("isOpenRouterCallback detects callback URL", () => {
    expect(isOpenRouterCallback(new URL("https://example.com/?connect=openrouter"))).toBe(true);
    expect(isOpenRouterCallback(new URL("https://example.com/?connect=other"))).toBe(false);
    expect(isOpenRouterCallback(new URL("https://example.com/"))).toBe(false);
  });
});
