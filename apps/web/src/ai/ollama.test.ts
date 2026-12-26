import { describe, it, expect } from "vitest";
import { isOllamaUrl, listOllamaModels, normalizeOllamaUrl } from "./ollama";
import { chatModels, createModel } from "./model";
import { isValid } from "./connections";
import { testConnection } from "./validate";
import type { Connection } from "./types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("normalizeOllamaUrl", () => {
  it("accepts only the two local addresses", () => {
    expect(normalizeOllamaUrl("localhost:11434")).toBe("http://localhost:11434");
    expect(normalizeOllamaUrl("http://127.0.0.1:11434/")).toBe("http://127.0.0.1:11434");
  });
  it.each([
    "http://192.168.1.5:11434",
    "http://localhost:8080",
    "https://localhost:11434",
    "http://localhost.evil.test:11434",
    "http://localhost:11434@evil.test",
    "http://user:pw@localhost:11434",
    "http://localhost:11434/v1",
    "http://localhost:11434/?x=1",
    "http://[::1]:11434",
    "",
    "not a url",
  ])("refuses %s", (input) => {
    expect(normalizeOllamaUrl(input)).toBeNull();
  });
  it("isOllamaUrl wants the exact origin", () => {
    expect(isOllamaUrl("http://localhost:11434")).toBe(true);
    expect(isOllamaUrl("localhost:11434")).toBe(false);
    expect(isOllamaUrl(5)).toBe(false);
  });
});

describe("listOllamaModels", () => {
  it("lists installed models from the local address only", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      urls.push(url);
      return json({ models: [{ name: "qwen2.5-coder:32b" }, { name: "llama3.2" }, {}] });
    }) as unknown as typeof fetch;
    const result = await listOllamaModels("http://localhost:11434", fetcher);
    expect(result).toEqual({ ok: true, models: ["qwen2.5-coder:32b", "llama3.2"] });
    expect(urls).toEqual(["http://localhost:11434/api/tags"]);
  });
  it("never calls a remote address", async () => {
    let called = false;
    const fetcher = (async () => ((called = true), json({}))) as unknown as typeof fetch;
    expect(await listOllamaModels("http://10.0.0.8:11434", fetcher)).toEqual({ ok: false, reason: "offline" });
    expect(called).toBe(false);
  });
  it("reports offline and refusals", async () => {
    const down = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await listOllamaModels("http://localhost:11434", down)).toEqual({ ok: false, reason: "offline" });
    const forbidden = (async () => json({}, 403)) as unknown as typeof fetch;
    expect(await listOllamaModels("http://localhost:11434", forbidden)).toEqual({ ok: false, reason: "unknown", status: 403 });
  });
});

const local: Connection = { provider: "ollama", key: "", baseUrl: "http://localhost:11434", model: "llama3.2", label: "Ollama", remember: true };

describe("an Ollama connection", () => {
  it("is valid without a key, but only at a local address", () => {
    expect(isValid(local)).toBe(true);
    expect(isValid({ ...local, baseUrl: "http://192.168.1.5:11434" })).toBe(false);
    expect(isValid({ ...local, baseUrl: undefined })).toBe(false);
    expect(isValid({ ...local, provider: "openai" })).toBe(false);
  });
  it("sends chat to the local address with no real key", async () => {
    const seen: Array<{ url: string; auth: string | null }> = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/tags")) return json({models: [{name: local.model}]});
      seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
      return json({ choices: [{ index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" }], usage: {} });
    }) as unknown as typeof fetch;
    const model = createModel(local, fetcher);
    await (model as { doGenerate: (o: unknown) => Promise<unknown> }).doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "x" }] }] });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("http://localhost:11434/v1/chat/completions");
    expect(seen[0].auth).toBe("Bearer ollama");
  });
  it("refuses a remote address when building the model", () => {
    expect(() => createModel({ ...local, baseUrl: "http://evil.test:11434" })).toThrow(/this computer/);
  });
});

describe("testConnection", () => {
  it("tests Ollama through its tags and measures the time", async () => {
    const fetcher = (async () => json({ models: [{ name: "llama3.2" }] })) as unknown as typeof fetch;
    const result = await testConnection(local, fetcher);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.models).toEqual(["llama3.2"]);
  });
  it("tests a hosted provider only at its own host", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => (urls.push(url), json({ data: [{ id: "gpt-5" }] }))) as unknown as typeof fetch;
    const result = await testConnection({ provider: "openai", key: "sk-test-key-1234", model: "gpt-5", label: "OpenAI", remember: false }, fetcher);
    expect(result.ok).toBe(true);
    expect(urls).toEqual(["https://api.openai.com/v1/models"]);
  });
  it("explains a refused key and a network failure", async () => {
    const hosted: Connection = { provider: "anthropic", key: "sk-ant-bad-key-1234", model: "claude-opus-5-5", label: "Claude", remember: false };
    const refused = await testConnection(hosted, (async () => json({}, 401)) as unknown as typeof fetch);
    expect(refused).toMatchObject({ ok: false, message: expect.stringContaining("refused") });
    const down = await testConnection(hosted, (async () => {
      throw new TypeError("x");
    }) as unknown as typeof fetch);
    expect(down).toMatchObject({ ok: false, message: expect.stringContaining("Couldn't reach") });
  });
  it("does not call the gateway for the shop's shared AI", async () => {
    let called = false;
    const fetcher = (async () => ((called = true), json({}))) as unknown as typeof fetch;
    const result = await testConnection({ provider: "anthropic", key: "", via: { shopId: "s1" }, model: "m", label: "Shop AI", remember: false }, fetcher);
    expect(result.ok).toBe(false);
    expect(called).toBe(false);
  });
});

it("excludes remote aliases and embedding-only models from local chat", async () => {
  const result = await listOllamaModels("http://localhost:11434", async () => json({ models: [
    {name: "alias", remote_host: "remote"}, {name: "alias2", remote_model: "remote"},
    {name: "huge:cloud"}, {name: "small-cloud"}, {name: "vector", capabilities:["embedding"]},
    {name: "all-minilm:latest"}, {name: "llama3.2:latest"},
  ] }));
  expect(result.ok && chatModels("ollama", result.models)).toEqual(["llama3.2:latest"]);
  expect(isValid({...local, model: "remote:cloud"})).toBe(false);
});

it("cancels model discovery before sending any job data", async () => {
  const controller = new AbortController();
  const seen: string[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    seen.push(String(url));
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBe(controller.signal);
    controller.abort();
    init?.signal?.throwIfAborted();
    return json({models: [{name:local.model}]});
  };
  const model = createModel(local, fetcher);
  await expect((model as { doGenerate: (o: unknown) => Promise<unknown> }).doGenerate({
    abortSignal:controller.signal, prompt:[{role:"user", content:[{type:"text",text:"test"}]}],
  })).rejects.toMatchObject({name:"AbortError"});
  expect(seen).toEqual(["http://localhost:11434/api/tags"]);
});
