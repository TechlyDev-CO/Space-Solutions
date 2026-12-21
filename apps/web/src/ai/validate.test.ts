import { describe, it, expect } from "vitest";
import { validateKey, reasonMessage } from "./validate";
import type { ProviderId } from "./types";

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(status: number, body: unknown, reject = false): typeof fetch {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    if (reject) throw new Error("network failure");
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as Response;
  };
}

function recordingFetch(calls: Call[]): typeof fetch {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ id: "model-a" }, { id: "model-b" }] }),
    } as Response;
  };
}

function recordingFetchAnthropic(calls: Call[]): typeof fetch {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ id: "claude-opus-5-5" }, { id: "claude-sonnet-4" }] }),
    } as Response;
  };
}

function recordingFetchGoogle(calls: Call[]): typeof fetch {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      status: 200,
      json: async () => ({ models: [{ name: "models/gemini-pro" }, { name: "models/gemini-ultra" }] }),
    } as Response;
  };
}

function recordingFetchOpenRouter(calls: Call[], body: unknown): typeof fetch {
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      status: 200,
      json: async () => body,
    } as Response;
  };
}

function headers(init: RequestInit): Record<string, string> {
  return (init.headers as Record<string, string>) ?? {};
}

describe("validateKey", () => {
  describe("anthropic 200", () => {
    it("calls the right URL with the right headers and returns model ids", async () => {
      const calls: Call[] = [];
      const result = await validateKey("anthropic", "sk-ant-test123", recordingFetchAnthropic(calls));
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe("https://api.anthropic.com/v1/models");
      expect(headers(calls[0].init)["x-api-key"]).toBe("sk-ant-test123");
      expect(headers(calls[0].init)["anthropic-version"]).toBe("2023-06-01");
      expect(headers(calls[0].init)["anthropic-dangerous-direct-browser-access"]).toBe("true");
      expect(result).toEqual({ ok: true, models: ["claude-opus-5-5", "claude-sonnet-4"] });
    });
  });

  describe("openai 200", () => {
    it("calls the right URL with Bearer auth and returns model ids", async () => {
      const calls: Call[] = [];
      const result = await validateKey("openai", "sk-openai-test", recordingFetch(calls));
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe("https://api.openai.com/v1/models");
      expect(headers(calls[0].init)["Authorization"]).toBe("Bearer sk-openai-test");
      expect(result).toEqual({ ok: true, models: ["model-a", "model-b"] });
    });
  });

  describe("google 200", () => {
    it("calls the right URL with x-goog-api-key and strips models/ prefix", async () => {
      const calls: Call[] = [];
      const result = await validateKey("google", "google-key-abc", recordingFetchGoogle(calls));
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models");
      expect(headers(calls[0].init)["x-goog-api-key"]).toBe("google-key-abc");
      expect(result).toEqual({ ok: true, models: ["gemini-pro", "gemini-ultra"] });
    });
  });

  describe("openrouter 200 with credit", () => {
    it("calls the right URL with Bearer auth and returns empty models", async () => {
      const calls: Call[] = [];
      const result = await validateKey(
        "openrouter",
        "sk-or-test",
        recordingFetchOpenRouter(calls, { data: { limit_remaining: 50 } }),
      );
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe("https://openrouter.ai/api/v1/key");
      expect(headers(calls[0].init)["Authorization"]).toBe("Bearer sk-or-test");
      expect(result).toEqual({ ok: true, models: [] });
    });
  });

  describe("openrouter 200 with no credit", () => {
    it("returns no-credit when limit_remaining is 0", async () => {
      const result = await validateKey(
        "openrouter",
        "sk-or-empty",
        recordingFetchOpenRouter([], { data: { limit_remaining: 0 } }),
      );
      expect(result).toEqual({ ok: false, reason: "no-credit", status: 200 });
    });

    it("returns no-credit when limit_remaining is negative", async () => {
      const result = await validateKey(
        "openrouter",
        "sk-or-empty",
        recordingFetchOpenRouter([], { data: { limit_remaining: -1 } }),
      );
      expect(result).toEqual({ ok: false, reason: "no-credit", status: 200 });
    });

    it("returns ok when limit_remaining is null", async () => {
      const result = await validateKey(
        "openrouter",
        "sk-or-free",
        recordingFetchOpenRouter([], { data: { limit_remaining: null } }),
      );
      expect(result).toEqual({ ok: true, models: [] });
    });
  });

  describe("status code mapping", () => {
    it("401 -> invalid", async () => {
      const result = await validateKey("anthropic", "bad", fakeFetch(401, {}));
      expect(result).toEqual({ ok: false, reason: "invalid", status: 401 });
    });

    it("403 -> invalid", async () => {
      const result = await validateKey("openai", "bad", fakeFetch(403, {}));
      expect(result).toEqual({ ok: false, reason: "invalid", status: 403 });
    });

    it("402 -> no-credit", async () => {
      const result = await validateKey("google", "nope", fakeFetch(402, {}));
      expect(result).toEqual({ ok: false, reason: "no-credit", status: 402 });
    });

    it("thrown fetch -> network", async () => {
      const result = await validateKey("openai", "x", fakeFetch(0, {}, true));
      expect(result).toEqual({ ok: false, reason: "network" });
    });

    it("500 -> unknown", async () => {
      const result = await validateKey("anthropic", "x", fakeFetch(500, {}));
      expect(result).toEqual({ ok: false, reason: "unknown", status: 500 });
    });

    it("2xx with bad JSON -> unknown", async () => {
      const fetcher: typeof fetch = async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new Error("not json");
          },
        }) as Response;
      const result = await validateKey("openai", "x", fetcher);
      expect(result).toEqual({ ok: false, reason: "unknown", status: 200 });
    });
  });

  it("keeps Cabinet Studio connector keys out of provider requests", async () => {
    const calls: Call[] = [];
    for (const provider of ["anthropic", "openai", "google", "openrouter"] as const) {
      expect(await validateKey(provider, " csk_test_key ", recordingFetch(calls))).toEqual({
        ok: false, reason: "connector-key",
      });
    }
    expect(calls).toHaveLength(0);
  });

  describe("key never appears in URL", () => {
    it("does not put the key in the query string for any provider", async () => {
      for (const provider of ["anthropic", "openai", "google", "openrouter"] as ProviderId[]) {
        const calls: Call[] = [];
        const fetcher = provider === "anthropic"
          ? recordingFetchAnthropic(calls)
          : provider === "google"
            ? recordingFetchGoogle(calls)
            : provider === "openrouter"
              ? recordingFetchOpenRouter(calls, { data: { limit_remaining: 5 } })
              : recordingFetch(calls);
        await validateKey(provider, "sk-secret-very-secret", fetcher);
        expect(calls).toHaveLength(1);
        expect(calls[0].url).not.toContain("sk-secret-very-secret");
      }
    });
  });
});

describe("reasonMessage", () => {
  const tests: Array<{
    provider: ProviderId;
    reason: "invalid" | "no-credit" | "network" | "unknown";
    expected: string;
  }> = [
    { provider: "anthropic", reason: "invalid", expected: "That key was refused. Check that you copied all of it." },
    {
      provider: "openai",
      reason: "no-credit",
      expected: "That account has no credit left. Add credit with the provider, then try again.",
    },
    { provider: "openrouter", reason: "network", expected: "Couldn't reach OpenRouter. Check your connection." },
    {
      provider: "google",
      reason: "unknown",
      expected: "Google (Gemini) didn't accept the check. Try again in a minute.",
    },
    { provider: "anthropic", reason: "network", expected: "Couldn't reach Anthropic (Claude). Check your connection." },
  ];

  for (const { provider, reason, expected } of tests) {
    it(`returns "${expected}" for ${provider} ${reason}`, () => {
      expect(reasonMessage(provider, reason)).toBe(expected);
    });
  }
});