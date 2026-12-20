import { describe, expect, it } from "vitest";
import { HttpError, Router, json } from "./http";

const at = (path: string, init?: RequestInit) => new Request(`http://localhost${path}`, init);

describe("router", () => {
  const router = new Router()
    .on("GET", "/api/health", () => json({ ok: true }))
    .on("GET", "/api/ai/shops/:shop/connection", (_r, p) => json({ shop: p.shop }))
    .on("POST", "/api/ai/shops/:shop/proxy/:provider/*", (_r, p) => json(p))
    .on("GET", "/api/fail", () => {
      throw new HttpError(403, "Only the owner can do that.");
    })
    .on("GET", "/api/crash", () => {
      throw new Error("secret detail");
    });

  it("matches literal and parameter routes", async () => {
    expect(await (await router.handle(at("/api/health"))).json()).toEqual({ ok: true });
    expect(await (await router.handle(at("/api/ai/shops/7/connection"))).json()).toEqual({ shop: "7" });
  });

  it("captures the rest of the path", async () => {
    const response = await router.handle(at("/api/ai/shops/7/proxy/anthropic/v1/messages", { method: "POST" }));
    expect(await response.json()).toEqual({ shop: "7", provider: "anthropic", "*": "v1/messages" });
  });

  it("does not match a longer path on a fixed route", async () => {
    expect((await router.handle(at("/api/health/extra"))).status).toBe(404);
  });

  it("answers 405 for a known path with the wrong method", async () => {
    expect((await router.handle(at("/api/health", { method: "POST" }))).status).toBe(405);
  });

  it("turns an HttpError into its status and message", async () => {
    const response = await router.handle(at("/api/fail"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Only the owner can do that." });
  });

  it("hides unexpected error details", async () => {
    const response = await router.handle(at("/api/crash"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("secret detail");
  });

  it("allows cross-origin calls only on connector paths", async () => {
    const api = await router.handle(at("/api/health", { method: "OPTIONS" }));
    expect(api.headers.get("access-control-allow-origin")).toBeNull();
    const mcp = await router.handle(at("/mcp", { method: "OPTIONS" }));
    expect(mcp.headers.get("access-control-allow-origin")).toBe("*");
  });
});
