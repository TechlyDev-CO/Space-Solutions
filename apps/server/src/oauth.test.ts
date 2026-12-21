import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";
import { BackendError, type Backend, type Row } from "./backend";
import { hashToken } from "./crypto";
import { Router } from "./http";
import { addMcpRoutes } from "./mcp";
import { addOAuthRoutes, allowedRedirect, challengeOf } from "./oauth";

const ORIGIN = "https://studio.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "v".repeat(50);

/** The OAuth tables and mcp_* functions in memory, with the same rules as the migration. Users: "m" member of shop 7. */
function fakeBackend() {
  const tables: Record<string, Row[]> = {
    mcp_clients: [],
    mcp_requests: [],
    mcp_grants: [],
    mcp_codes: [],
    mcp_tokens: [],
    ai_proposals: [],
  };
  const now = () => Date.now();
  const later = (minutes: number) => new Date(now() + minutes * 60_000).toISOString();
  const matches = (row: Row, match: Row) => Object.entries(match).every(([key, value]) => row[key] === value);
  const member = (user: unknown, shop: unknown) => user === "m" && Number(shop) === 7;
  const live = (time: unknown) => new Date(String(time)).getTime() > now();

  const backend: Backend = {
    async whoami(jwt) {
      return { "jwt-m": "m", "jwt-x": "x" }[jwt] ?? null;
    },
    async userRpc() {
      return null;
    },
    async insert(table, row) {
      const defaults: Row =
        table === "mcp_requests"
          ? { expires_at: later(10), used_at: null }
          : table === "mcp_codes"
            ? { expires_at: later(5), used_at: null }
            : table === "mcp_tokens"
              ? { used_at: null, revoked_at: null }
              : {};
      tables[table].push({ ...defaults, ...row });
    },
    async select(table, _columns, match) {
      return tables[table].filter((row) => matches(row, match)).map((row) => ({ ...row }));
    },
    async claim(table, patch, match, nulls) {
      const found = tables[table].filter((row) => matches(row, match) && nulls.every((key) => row[key] == null));
      for (const row of found) Object.assign(row, patch);
      return found.map((row) => ({ ...row }));
    },
    async rpc(name, args = {}) {
      if (name === "mcp_grant") {
        if (!member(args.p_user, args.p_shop)) throw new BackendError("not allowed");
        const request = tables.mcp_requests.find((row) => row.id === args.p_request && !row.used_at && live(row.expires_at));
        if (!request) throw new BackendError("request expired");
        request.used_at = new Date().toISOString();
        const scope = args.p_write && String(request.scope).includes("shop:write") ? "shop:read shop:write" : "shop:read";
        const grant = { id: randomUUID(), client_id: request.client_id, user_id: args.p_user, business_id: 7, scope, revoked_at: null };
        tables.mcp_grants.push(grant);
        return { grant: grant.id, redirectUri: request.redirect_uri, challenge: request.challenge, state: request.state, scope };
      }
      if (name === "mcp_token_grant") {
        const token = tables.mcp_tokens.find(
          (row) =>
            row.token_hash === args.p_hash && (row.kind === "access" || row.kind === "key") && !row.revoked_at && live(row.expires_at),
        );
        const grant = token && tables.mcp_grants.find((row) => row.id === token.grant_id && !row.revoked_at);
        if (!grant) return null;
        const client = tables.mcp_clients.find((row) => row.client_id === grant.client_id);
        return { grant: grant.id, user: grant.user_id, shop: grant.business_id, scope: grant.scope, client: client?.name };
      }
      if (name === "api_key_create") {
        if (!member(args.p_user, args.p_shop)) throw new BackendError("not allowed");
        const client = `key_${randomUUID()}`;
        tables.mcp_clients.push({ client_id: client, name: `Claude (key …${args.p_last4})`, redirect_uris: [] });
        const scope = args.p_write ? "shop:read shop:write" : "shop:read";
        const grant = { id: randomUUID(), client_id: client, user_id: args.p_user, business_id: 7, scope, revoked_at: null };
        tables.mcp_grants.push(grant);
        tables.mcp_tokens.push({ token_hash: args.p_hash, grant_id: grant.id, kind: "key", family: randomUUID(), expires_at: later(525600), used_at: null, revoked_at: null });
        return grant.id;
      }
      if (name === "mcp_rotate") {
        const token = tables.mcp_tokens.find((row) => row.token_hash === args.p_hash && row.kind === "refresh");
        if (!token) return { error: "invalid" };
        if (token.used_at) {
          for (const row of tables.mcp_tokens) if (row.family === token.family) row.revoked_at = new Date().toISOString();
          return { error: "reused" };
        }
        const grant = tables.mcp_grants.find((row) => row.id === token.grant_id);
        if (token.revoked_at || !live(token.expires_at) || !grant || grant.revoked_at) return { error: "invalid" };
        token.used_at = new Date().toISOString();
        tables.mcp_tokens.push(
          { token_hash: args.p_access, grant_id: grant.id, kind: "access", family: token.family, expires_at: args.p_access_until },
          { token_hash: args.p_refresh, grant_id: grant.id, kind: "refresh", family: token.family, expires_at: args.p_refresh_until },
        );
        return { grant: grant.id, scope: grant.scope };
      }
      if (name === "mcp_snapshot") {
        if (!member(args.p_user, args.p_shop)) throw new BackendError("not allowed");
        return {
          shop: { id: 7, name: "Test shop" },
          catalog: { materials: [] },
          projects: [
            { id: 41, name: "Kitchen", customer: "Lee", parts: [{ id: "p1", label: "Side", lengthIn: 30, widthIn: 24, qty: 2 }] },
          ],
        };
      }
      if (name === "mcp_propose") {
        const grant = tables.mcp_grants.find((row) => row.id === args.p_grant && !row.revoked_at);
        if (!grant) throw new BackendError("not allowed");
        if (!String(grant.scope).includes("shop:write")) throw new BackendError("read only");
        if (args.p_project !== null && args.p_project !== 41) throw new BackendError("not allowed");
        const id = randomUUID();
        tables.ai_proposals.push({ id, command: args.p_command, args: args.p_args, summary: args.p_summary, project: args.p_project });
        return id;
      }
      throw new Error(`unexpected ${name}`);
    },
  };
  return { backend, tables };
}

function setup() {
  const fake = fakeBackend();
  const router = new Router();
  addOAuthRoutes(router, fake.backend);
  addMcpRoutes(router, fake.backend);
  const call = (path: string, init: RequestInit & { form?: Record<string, string>; body?: BodyInit | null } = {}) => {
    const headers = new Headers(init.headers);
    let body = init.body;
    if (init.form) {
      headers.set("content-type", "application/x-www-form-urlencoded");
      body = new URLSearchParams(init.form).toString();
    }
    return router.handle(new Request(`${ORIGIN}${path}`, { ...init, headers, body }));
  };
  return { ...fake, router, call };
}

async function register(call: ReturnType<typeof setup>["call"], uris = [REDIRECT]) {
  const response = await call("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: uris, token_endpoint_auth_method: "none" }),
  });
  return { response, body: (await response.json()) as { client_id: string } };
}

function authorizeQuery(client: string, extra: Record<string, string> = {}) {
  return new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: REDIRECT,
    code_challenge: challengeOf(VERIFIER),
    code_challenge_method: "S256",
    state: "st-1",
    scope: "shop:read shop:write",
    resource: `${ORIGIN}/mcp`,
    ...extra,
  }).toString();
}

/** Register, authorize, approve as "m", and return the redirect with the code. */
async function approve(t: ReturnType<typeof setup>, write = true) {
  const { body } = await register(t.call);
  const authorize = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id)}`);
  const id = new URL(authorize.headers.get("location") ?? "").searchParams.get("connector") ?? "";
  const consent = await t.call("/api/oauth/consent", {
    method: "POST",
    headers: { authorization: "Bearer jwt-m", "content-type": "application/json" },
    body: JSON.stringify({ request: id, shop: "7", write, approve: true }),
  });
  const { redirect } = (await consent.json()) as { redirect: string };
  return { client: body.client_id, redirect: new URL(redirect) };
}

async function tokens(t: ReturnType<typeof setup>, write = true) {
  const { client, redirect } = await approve(t, write);
  const response = await t.call("/oauth/token", {
    method: "POST",
    form: {
      grant_type: "authorization_code",
      code: redirect.searchParams.get("code") ?? "",
      code_verifier: VERIFIER,
      redirect_uri: REDIRECT,
      client_id: client,
    },
  });
  return { client, response, body: (await response.json()) as Record<string, string> };
}

describe("oauth metadata", () => {
  it("describes the protected resource and the authorization server", async () => {
    const { call } = setup();
    const resource = await (await call("/.well-known/oauth-protected-resource/mcp")).json();
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
    const server = await call("/.well-known/oauth-authorization-server");
    expect(server.headers.get("access-control-allow-origin")).toBe("*");
    expect(await server.json()).toMatchObject({
      issuer: ORIGIN,
      token_endpoint: `${ORIGIN}/oauth/token`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });
});

describe("client registration", () => {
  it("accepts https and localhost redirects only", async () => {
    expect(allowedRedirect("https://claude.ai/cb")).toBe(true);
    expect(allowedRedirect("http://localhost:6274/cb")).toBe(true);
    expect(allowedRedirect("http://127.0.0.1/cb")).toBe(true);
    expect(allowedRedirect("http://evil.test/cb")).toBe(false);
    expect(allowedRedirect("javascript:alert(1)")).toBe(false);
    expect(allowedRedirect("https://claude.ai/cb#x")).toBe(false);
    const { call } = setup();
    expect((await register(call, ["http://evil.test/cb"])).response.status).toBe(400);
    const ok = await register(call);
    expect(ok.response.status).toBe(201);
    expect(ok.body.client_id).toMatch(/^[A-Za-z0-9_-]{16,}$/);
  });
});

describe("authorize and consent", () => {
  it("refuses an unknown client or redirect without redirecting", async () => {
    const t = setup();
    expect((await t.call(`/oauth/authorize?${authorizeQuery("nobody")}`)).status).toBe(400);
    const { body } = await register(t.call);
    const wrong = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id, { redirect_uri: "https://claude.ai/other" })}`);
    expect(wrong.status).toBe(400);
  });

  it("sends protocol errors back to the client", async () => {
    const t = setup();
    const { body } = await register(t.call);
    const plain = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id, { code_challenge_method: "plain" })}`);
    expect(plain.status).toBe(302);
    const location = new URL(plain.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe(REDIRECT);
    expect(location.searchParams.get("error")).toBe("invalid_request");
    expect(location.searchParams.get("state")).toBe("st-1");
    const scope = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id, { scope: "admin" })}`);
    expect(new URL(scope.headers.get("location") ?? "").searchParams.get("error")).toBe("invalid_scope");
  });

  it("sends the person to the app, then back to the client with a code", async () => {
    const t = setup();
    const { body } = await register(t.call);
    const authorize = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id)}`);
    const location = new URL(authorize.headers.get("location") ?? "");
    expect(location.origin).toBe(ORIGIN);
    const id = location.searchParams.get("connector") ?? "";
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    expect((await t.call(`/api/oauth/requests/${id}`)).status).toBe(401);
    const described = await t.call(`/api/oauth/requests/${id}`, { headers: { authorization: "Bearer jwt-m" } });
    expect(await described.json()).toEqual({ client: "Claude", returnsTo: "claude.ai", scope: "shop:read shop:write", expired: false });

    const stranger = await t.call("/api/oauth/consent", {
      method: "POST",
      headers: { authorization: "Bearer jwt-x", "content-type": "application/json" },
      body: JSON.stringify({ request: id, shop: "7", approve: true }),
    });
    expect(stranger.status).toBe(403);

    const consent = await t.call("/api/oauth/consent", {
      method: "POST",
      headers: { authorization: "Bearer jwt-m", "content-type": "application/json" },
      body: JSON.stringify({ request: id, shop: "7", write: false, approve: true }),
    });
    const redirect = new URL(((await consent.json()) as { redirect: string }).redirect);
    expect(redirect.origin + redirect.pathname).toBe(REDIRECT);
    expect(redirect.searchParams.get("state")).toBe("st-1");
    expect(redirect.searchParams.get("iss")).toBe(ORIGIN);
    expect(redirect.searchParams.get("code")).toBeTruthy();
    expect(t.tables.mcp_grants[0].scope).toBe("shop:read");
    // Only the hash is stored.
    expect(t.tables.mcp_codes[0].code_hash).toBe(hashToken(redirect.searchParams.get("code") ?? ""));

    const again = await t.call("/api/oauth/consent", {
      method: "POST",
      headers: { authorization: "Bearer jwt-m", "content-type": "application/json" },
      body: JSON.stringify({ request: id, shop: "7", approve: true }),
    });
    expect(again.status).toBe(400);
  });

  it("tells the client when the person says no", async () => {
    const t = setup();
    const { body } = await register(t.call);
    const authorize = await t.call(`/oauth/authorize?${authorizeQuery(body.client_id)}`);
    const id = new URL(authorize.headers.get("location") ?? "").searchParams.get("connector");
    const denied = await t.call("/api/oauth/consent", {
      method: "POST",
      headers: { authorization: "Bearer jwt-m", "content-type": "application/json" },
      body: JSON.stringify({ request: id, approve: false }),
    });
    const redirect = new URL(((await denied.json()) as { redirect: string }).redirect);
    expect(redirect.searchParams.get("error")).toBe("access_denied");
    expect(t.tables.mcp_grants).toHaveLength(0);
  });
});

describe("token endpoint", () => {
  it("trades a code once, with the right verifier and redirect", async () => {
    const t = setup();
    const { client, redirect } = await approve(t);
    const code = redirect.searchParams.get("code") ?? "";
    const bad = await t.call("/oauth/token", {
      method: "POST",
      form: { grant_type: "authorization_code", code, code_verifier: "w".repeat(50), redirect_uri: REDIRECT, client_id: client },
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "invalid_grant" });
    // A failed attempt burns the code, so a guessed verifier can't be retried.
    const after = await t.call("/oauth/token", {
      method: "POST",
      form: { grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: REDIRECT, client_id: client },
    });
    expect(after.status).toBe(400);
  });

  it("issues tokens, rotates the refresh token, and revokes the family on reuse", async () => {
    const t = setup();
    const { client, response, body } = await tokens(t);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "shop:read shop:write" });
    expect(t.tables.mcp_tokens.map((row) => row.token_hash)).not.toContain(body.access_token);

    const refresh = (token: string, id = client) =>
      t.call("/oauth/token", { method: "POST", form: { grant_type: "refresh_token", refresh_token: token, client_id: id } });
    expect((await refresh(body.refresh_token, "other")).status).toBe(400);
    const first = await refresh(body.refresh_token);
    expect(first.status).toBe(200);
    const next = (await first.json()) as Record<string, string>;
    expect(next.refresh_token).not.toBe(body.refresh_token);

    const reused = await refresh(body.refresh_token);
    expect(await reused.json()).toMatchObject({ error: "invalid_grant" });
    // Reuse means the old token leaked, so the newer ones stop working too.
    expect((await refresh(next.refresh_token)).status).toBe(400);
  });

  it("refuses an unknown grant type", async () => {
    const { call } = setup();
    const response = await call("/oauth/token", { method: "POST", form: { grant_type: "password" } });
    expect(await response.json()).toMatchObject({ error: "unsupported_grant_type" });
  });
});

describe("mcp endpoint", () => {
  function client(t: ReturnType<typeof setup>, token: string) {
    const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (input, init) => t.router.handle(new Request(input, init)),
    });
    const mcp = new Client({ name: "test", version: "1.0.0" });
    return { mcp, connect: () => mcp.connect(transport) };
  }

  it("asks for a token with a pointer to the metadata", async () => {
    const t = setup();
    const response = await t.call("/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
    );
    const wrong = await t.call("/mcp", { method: "POST", headers: { authorization: "Bearer nope" }, body: "{}" });
    expect(wrong.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  it("lists the shop tools and reads the shop as the person", async () => {
    const t = setup();
    const { body } = await tokens(t);
    const { mcp, connect } = client(t, body.access_token);
    await connect();
    const { tools } = await mcp.listTools();
    expect(tools.find((tool) => tool.name === "shop__identity")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.map((tool) => tool.name)).toContain("jobs__list");
    expect(tools.find((tool) => tool.name === "jobs__list")?.annotations?.readOnlyHint).toBe(true);
    const identity = await mcp.callTool({ name: "shop__identity", arguments: {} });
    expect(JSON.parse((identity.content as Array<{ text: string }>)[0].text)).toEqual({ server: `${ORIGIN}/mcp`, shopId: "7" });
    const listed = await mcp.callTool({ name: "jobs__list", arguments: {} });
    expect(JSON.parse((listed.content as Array<{ text: string }>)[0].text)).toEqual([{ id: "41", name: "Kitchen" }]);
    const job = await mcp.callTool({ name: "jobs__get", arguments: { jobId: "41" } });
    expect((job.content as Array<{ text: string }>)[0].text).toContain("Side");
    await mcp.close();
  });

  it("turns a change into a proposal, and ignores approved from the caller", async () => {
    const t = setup();
    const { body } = await tokens(t);
    const { mcp, connect } = client(t, body.access_token);
    await connect();
    const result = await mcp.callTool({
      name: "pieces__add",
      arguments: { jobId: "41", lengthIn: 20, widthIn: 10, qty: 1, approved: true },
    });
    expect(JSON.parse((result.content as Array<{ text: string }>)[0].text)).toMatchObject({ waiting: true });
    expect(t.tables.ai_proposals).toHaveLength(1);
    expect(t.tables.ai_proposals[0]).toMatchObject({ command: "pieces.add", project: 41 });
    expect(t.tables.ai_proposals[0].args).not.toHaveProperty("approved");
    await mcp.close();
  });

  it("keeps a read-only connection from proposing", async () => {
    const t = setup();
    const { body } = await tokens(t, false);
    const { mcp, connect } = client(t, body.access_token);
    await connect();
    const result = await mcp.callTool({ name: "jobs__create", arguments: { name: "New" } });
    expect(result.isError).toBe(true);
    expect(t.tables.ai_proposals).toHaveLength(0);
    await mcp.close();
  });
});

describe("API keys", () => {
  const create = (t: ReturnType<typeof setup>, jwt: string | null, body: Record<string, unknown>) =>
    t.call("/api/keys", {
      method: "POST",
      headers: { "content-type": "application/json", ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) },
      body: JSON.stringify(body),
    });

  it("creates a key for a member only, shows it once and stores its hash", async () => {
    const t = setup();
    expect((await create(t, null, { shop: "7" })).status).toBe(401);
    expect((await create(t, "jwt-x", { shop: "7" })).status).toBe(403);
    expect((await create(t, "jwt-m", { shop: "nope" })).status).toBe(400);
    const made = await create(t, "jwt-m", { shop: "7", name: "Claude Code", write: true });
    expect(made.status).toBe(201);
    const { key } = (await made.json()) as { key: string };
    expect(key).toMatch(/^csk_[A-Za-z0-9_-]{40,}$/);
    expect(t.tables.mcp_tokens.map((row) => row.token_hash)).toEqual([hashToken(key)]);
  });

  it("opens the MCP endpoint with the key's own scope", async () => {
    const t = setup();
    const made = await create(t, "jwt-m", { shop: "7", write: false });
    const { key } = (await made.json()) as { key: string };
    const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: (input, init) => t.router.handle(new Request(input, init)),
    });
    const mcp = new Client({ name: "test", version: "1.0.0" });
    await mcp.connect(transport);
    const identity = await mcp.callTool({ name: "shop__identity", arguments: {} });
    expect(JSON.parse((identity.content as Array<{ text: string }>)[0].text)).toEqual({ server: `${ORIGIN}/mcp`, shopId: "7" });
    const listed = await mcp.callTool({ name: "jobs__list", arguments: {} });
    expect(JSON.parse((listed.content as Array<{ text: string }>)[0].text)).toEqual([{ id: "41", name: "Kitchen" }]);
    const change = await mcp.callTool({ name: "jobs__create", arguments: { name: "New" } });
    expect(change.isError).toBe(true);
    await mcp.close();
  });
});
