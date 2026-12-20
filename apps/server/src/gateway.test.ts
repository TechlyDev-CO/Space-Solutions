import { describe, expect, it, vi } from "vitest";
import { BackendError, type Backend, type Row } from "./backend";
import { open, seal } from "./crypto";
import { Router } from "./http";
import { addGatewayRoutes } from "./gateway";

const SECRET = Buffer.alloc(32, 7).toString("base64");

/** An in-memory shop: user "m" is a member, "o" the owner, anything else a stranger. */
function fakeBackend() {
  const state = {
    connection: null as null | { provider: string; model: string; secret: unknown; limit: number; last4: string },
    requests: 0,
    counted: [] as Row[],
  };
  const member = (user: unknown) => user === "m" || user === "o";
  const backend: Backend = {
    async whoami(jwt) {
      return { "jwt-m": "m", "jwt-o": "o", "jwt-x": "x" }[jwt] ?? null;
    },
    async userRpc() {
      return null;
    },
    async rpc(name, args = {}) {
      const user = args.p_user;
      if (name === "ai_context")
        return member(user)
          ? {
              member: true,
              manager: user === "o",
              connection: state.connection && {
                provider: state.connection.provider,
                model: state.connection.model,
                last4: state.connection.last4,
                monthlyLimit: state.connection.limit,
              },
              usage: { requests: state.requests },
            }
          : { member: false, manager: false, connection: null };
      if (name === "ai_set_connection") {
        if (user !== "o") throw new BackendError("not allowed");
        state.connection = {
          provider: String(args.p_provider),
          model: String(args.p_model),
          secret: args.p_secret,
          limit: Number(args.p_limit),
          last4: String(args.p_last4),
        };
        return null;
      }
      if (name === "ai_clear_connection") {
        if (user !== "o") throw new BackendError("not allowed");
        state.connection = null;
        return null;
      }
      if (name === "ai_secret")
        return member(user) && state.connection
          ? {
              provider: state.connection.provider,
              model: state.connection.model,
              secret: state.connection.secret,
              monthlyLimit: state.connection.limit,
              requests: state.requests,
            }
          : null;
      if (name === "ai_count") {
        state.requests += 1;
        state.counted.push(args);
        return { requests: state.requests };
      }
      if (name === "ai_audit_list") {
        if (user !== "o") throw new BackendError("not allowed");
        return [{ kind: "chat" }];
      }
      throw new Error(`unexpected ${name}`);
    },
    insert: async () => {},
    select: async () => [],
    claim: async () => [],
  };
  return { backend, state };
}

function setup(fetcher: typeof fetch) {
  const fake = fakeBackend();
  const router = new Router();
  addGatewayRoutes(router, { backend: fake.backend, secret: SECRET, fetcher });
  const call = (method: string, path: string, jwt?: string, body?: unknown, headers: Record<string, string> = {}) =>
    router.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  return { ...fake, call };
}

const modelsOk = () => new Response(JSON.stringify({ data: [{ id: "claude-opus-5-5" }] }), { status: 200 });

describe("shop connection", () => {
  it("needs a signed-in person", async () => {
    const { call } = setup(vi.fn());
    expect((await call("GET", "/api/ai/shops/1/connection")).status).toBe(401);
    expect((await call("GET", "/api/ai/shops/1/connection", "bad")).status).toBe(401);
  });

  it("lets only a manager save a key, checks it first, and never returns it", async () => {
    const fetcher = vi.fn(async () => modelsOk());
    const { call, state } = setup(fetcher as unknown as typeof fetch);
    const body = { provider: "anthropic", key: "sk-ant-secret-1234", monthlyLimit: 50 };
    expect((await call("PUT", "/api/ai/shops/1/connection", "jwt-m", body)).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
    const saved = await call("PUT", "/api/ai/shops/1/connection", "jwt-o", body);
    expect(saved.status).toBe(200);
    const text = await saved.text();
    expect(text).not.toContain("sk-ant-secret");
    expect(JSON.parse(text).connection).toMatchObject({ provider: "anthropic", model: "claude-opus-5-5", last4: "1234" });
    expect(open(state.connection!.secret as never, SECRET)).toBe("sk-ant-secret-1234");
  });

  it("refuses a key the provider rejects, with the reason", async () => {
    const { call, state } = setup((async () => new Response("", { status: 401 })) as unknown as typeof fetch);
    const response = await call("PUT", "/api/ai/shops/1/connection", "jwt-o", { provider: "anthropic", key: "bad-key-0000" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/refused/);
    expect(state.connection).toBeNull();
  });

  it("checks the input", async () => {
    const { call } = setup(vi.fn());
    expect((await call("PUT", "/api/ai/shops/1/connection", "jwt-o", { provider: "nope", key: "k" })).status).toBe(400);
    expect((await call("PUT", "/api/ai/shops/1/connection", "jwt-o", { provider: "openai", key: "" })).status).toBe(400);
    expect(
      (await call("PUT", "/api/ai/shops/1/connection", "jwt-o", { provider: "openai", key: "k", monthlyLimit: 0 })).status,
    ).toBe(400);
    expect((await call("GET", "/api/ai/shops/abc/connection", "jwt-o")).status).toBe(404);
  });

  it("lets only a manager clear it or read the history", async () => {
    const { call } = setup(vi.fn());
    expect((await call("DELETE", "/api/ai/shops/1/connection", "jwt-m")).status).toBe(403);
    expect((await call("DELETE", "/api/ai/shops/1/connection", "jwt-o")).status).toBe(200);
    expect((await call("GET", "/api/ai/shops/1/audit", "jwt-m")).status).toBe(403);
    expect((await call("GET", "/api/ai/shops/1/audit", "jwt-o")).status).toBe(200);
  });
});

describe("proxy", () => {
  function connected(answer: () => Response) {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = (async (url: URL | string, init: RequestInit) => {
      seen.push({ url: String(url), init });
      return answer();
    }) as unknown as typeof fetch;
    const test = setup(fetcher);
    test.state.connection = {
      provider: "anthropic",
      model: "claude-opus-5-5",
      secret: seal("sk-ant-real", SECRET),
      limit: 3,
      last4: "real",
    };
    return { ...test, seen };
  }

  const sse = [
    'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":1}}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":7}}\n\n',
  ].join("");

  it("forwards a member's call with the shop key, streams it back and counts it", async () => {
    const { call, seen, state } = connected(
      () => new Response(sse, { status: 200, headers: { "content-type": "text/event-stream", "set-cookie": "x=1" } }),
    );
    const response = await call("POST", "/api/ai/shops/1/proxy/anthropic/messages", "jwt-m", { model: "m" }, {
      "x-api-key": "browser-should-not-pass",
      cookie: "session=abc",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.text()).toBe(sse);
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages");
    const headers = seen[0].init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-real");
    expect(headers.cookie).toBeUndefined();
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(state.counted[0]).toMatchObject({ p_user: "m", p_shop: 1, p_input: 12, p_output: 7 });
  });

  it("refuses strangers, other paths, other providers and calls over the cap", async () => {
    const { call, state, seen } = connected(() => new Response("{}", { status: 200 }));
    expect((await call("POST", "/api/ai/shops/1/proxy/anthropic/messages", "jwt-x", {})).status).toBe(403);
    expect((await call("POST", "/api/ai/shops/1/proxy/anthropic/models", "jwt-m", {})).status).toBe(404);
    expect((await call("POST", "/api/ai/shops/1/proxy/anthropic/../v1/files", "jwt-m", {})).status).toBe(404);
    expect((await call("POST", "/api/ai/shops/1/proxy/openai/chat/completions", "jwt-m", {})).status).toBe(409);
    state.requests = 3;
    const over = await call("POST", "/api/ai/shops/1/proxy/anthropic/messages", "jwt-m", {});
    expect(over.status).toBe(429);
    expect((await over.json()).error).toMatch(/3 AI requests/);
    expect(seen).toHaveLength(0);
  });

  it("does not count a call the provider refused", async () => {
    const { call, state } = connected(() => new Response('{"error":{}}', { status: 400 }));
    const response = await call("POST", "/api/ai/shops/1/proxy/anthropic/messages", "jwt-m", {});
    expect(response.status).toBe(400);
    await response.text();
    expect(state.counted).toHaveLength(0);
  });

  it("reads usage from a short JSON answer", async () => {
    const { call, state } = connected(
      () => new Response(JSON.stringify({ usage: { input_tokens: 5, output_tokens: 2 } }), { status: 200 }),
    );
    await (await call("POST", "/api/ai/shops/1/proxy/anthropic/messages", "jwt-m", {})).text();
    expect(state.counted[0]).toMatchObject({ p_input: 5, p_output: 2 });
  });
});
