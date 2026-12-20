import { generateText } from "ai";
import { describe, expect, it } from "vitest";
import { createModel, gatewayBase, gatewayFetch } from "./model";
import type { Connection } from "./types";

const shop = (provider: Connection["provider"]): Connection => ({
  provider,
  key: "",
  model: provider === "anthropic" ? "claude-sonnet-5-5" : "gpt-5",
  label: "Shop AI",
  remember: false,
  via: { shopId: "7" },
});

function recorder(body: unknown) {
  const seen: Array<{ url: string; headers: Headers }> = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    seen.push({ url: String(input), headers: new Headers(init.headers) });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { seen, fetcher };
}

describe("the shop's AI", () => {
  it("builds the gateway address per shop and provider", () => {
    expect(gatewayBase("7", "anthropic", "https://studio.test")).toBe("https://studio.test/api/ai/shops/7/proxy/anthropic");
    expect(gatewayBase("a/b", "openai", "https://studio.test")).toBe("https://studio.test/api/ai/shops/a%2Fb/proxy/openai");
  });

  it("sends the person's session, never a provider key", async () => {
    const { seen, fetcher } = recorder({});
    const send = gatewayFetch(async () => "jwt-1", fetcher);
    await send("https://studio.test/x", { headers: { "x-api-key": "sk-ant", "x-goog-api-key": "g", "anthropic-dangerous-direct-browser-access": "true" } });
    expect(seen[0].headers.get("authorization")).toBe("Bearer jwt-1");
    expect(seen[0].headers.has("x-api-key")).toBe(false);
    expect(seen[0].headers.has("x-goog-api-key")).toBe(false);
    expect(seen[0].headers.has("anthropic-dangerous-direct-browser-access")).toBe(false);
  });

  it("routes an Anthropic chat through the gateway", async () => {
    const { seen, fetcher } = recorder({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-5",
      content: [{ type: "text", text: "Hi" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 3, output_tokens: 1 },
    });
    const result = await generateText({ model: createModel(shop("anthropic"), fetcher, async () => "jwt-1"), prompt: "Hello" });
    expect(result.text).toBe("Hi");
    expect(seen[0].url).toBe(`${globalThis.location?.origin ?? ""}/api/ai/shops/7/proxy/anthropic/messages`);
    expect(seen[0].headers.get("authorization")).toBe("Bearer jwt-1");
    expect(seen[0].headers.has("x-api-key")).toBe(false);
  });

  it("refuses the shop's AI without a sign-in", () => {
    expect(() => createModel(shop("openai"))).toThrow("Sign in");
  });
});
