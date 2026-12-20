import { createHash, randomUUID } from "node:crypto";
import { BackendError, type Backend, type Row } from "./backend";
import { hashToken, last4, randomToken } from "./crypto";
import { requireUser } from "./gateway";
import { HttpError, json, originOf, readForm, readJson, type Router } from "./http";

/**
 * Cabinet Studio as an OAuth 2.1 authorization server for its own MCP endpoint, so Claude can connect with the
 * person's approval. Public clients only, PKCE S256 required, exact redirect URIs, single-use codes, short access
 * tokens and rotating refresh tokens. Only hashes of codes and tokens are stored.
 */

export const SCOPES = ["shop:read", "shop:write"] as const;
export const ACCESS_SECONDS = 60 * 60;
export const REFRESH_SECONDS = 30 * 24 * 60 * 60;
/** Marks a Cabinet Studio API key, so a leaked one is easy to recognize. */
export const API_KEY_PREFIX = "csk_";

export interface GrantInfo {
  grant: string;
  user: string;
  shop: number;
  scope: string;
  client: string;
}

export function resourceOf(origin: string): string {
  return `${origin}/mcp`;
}

function tokenError(error: string, description: string, status = 400): Response {
  return json({ error, error_description: description }, status, { pragma: "no-cache" });
}

/** A redirect URI a client may register: https anywhere, or http only on this computer (desktop apps). */
export function allowedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function challengeOf(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function scopeFrom(requested: string | null): string | null {
  const asked = (requested ?? "").split(/\s+/).filter(Boolean);
  if (asked.length === 0) return SCOPES.join(" ");
  if (asked.some((scope) => !(SCOPES as readonly string[]).includes(scope))) return null;
  // Reading is what a connection is for, so it is always part of it.
  return [...new Set(["shop:read", ...asked])].join(" ");
}

function addQuery(uri: string, values: Record<string, string | null | undefined>): string {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(values)) if (value) url.searchParams.set(key, value);
  return url.toString();
}

async function issueTokens(backend: Backend, grant: string, family = randomUUID()) {
  const access = randomToken();
  const refresh = randomToken();
  const now = Date.now();
  await backend.insert("mcp_tokens", {
    token_hash: hashToken(access),
    grant_id: grant,
    kind: "access",
    family,
    expires_at: new Date(now + ACCESS_SECONDS * 1000).toISOString(),
  });
  await backend.insert("mcp_tokens", {
    token_hash: hashToken(refresh),
    grant_id: grant,
    kind: "refresh",
    family,
    expires_at: new Date(now + REFRESH_SECONDS * 1000).toISOString(),
  });
  return { access, refresh };
}

/** The live grant behind a bearer access token, or null. */
export async function grantForToken(backend: Backend, token: string): Promise<GrantInfo | null> {
  if (!token || token.length > 200) return null;
  const found = (await backend.rpc("mcp_token_grant", { p_hash: hashToken(token) })) as GrantInfo | null;
  return found && found.grant ? found : null;
}

export function addOAuthRoutes(router: Router, backend: Backend): void {
  const protectedResource = (request: Request) => {
    const origin = originOf(request);
    return json({
      resource: resourceOf(origin),
      authorization_servers: [origin],
      scopes_supported: SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "Cabinet Studio",
    });
  };
  router.on("GET", "/.well-known/oauth-protected-resource", protectedResource);
  router.on("GET", "/.well-known/oauth-protected-resource/mcp", protectedResource);

  router.on("GET", "/.well-known/oauth-authorization-server", (request) => {
    const origin = originOf(request);
    return json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: SCOPES,
      authorization_response_iss_parameter_supported: true,
    });
  });

  router.on("POST", "/oauth/register", async (request) => {
    const body = await readJson<{ client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown }>(
      request,
      16_000,
    );
    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
    if (uris.length === 0 || uris.length > 10 || !uris.every(allowedRedirect))
      return json({ error: "invalid_redirect_uri", error_description: "Use https redirect URIs, or http on localhost." }, 400);
    if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== "none")
      return json({ error: "invalid_client_metadata", error_description: "Only public clients (no secret) are supported." }, 400);
    const name = String(body.client_name ?? "").trim().slice(0, 100) || "Unnamed app";
    const clientId = randomToken(16);
    await backend.insert("mcp_clients", { client_id: clientId, name, redirect_uris: uris });
    return json(
      {
        client_id: clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: uris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  });

  router.on("GET", "/oauth/authorize", async (request) => {
    const origin = originOf(request);
    const query = new URL(request.url).searchParams;
    const clientId = query.get("client_id") ?? "";
    const redirectUri = query.get("redirect_uri") ?? "";
    const [client] = clientId ? await backend.select("mcp_clients", "client_id,redirect_uris", { client_id: clientId }) : [];
    // Without a known client and an exact registered redirect, there is nowhere safe to send an error.
    if (!client) throw new HttpError(400, "That app isn't registered with Cabinet Studio. Add the connector again.");
    const registered = (client.redirect_uris as string[]) ?? [];
    if (!registered.includes(redirectUri)) throw new HttpError(400, "That app's return address doesn't match. Add the connector again.");

    const state = query.get("state");
    const fail = (error: string, description: string) =>
      Response.redirect(addQuery(redirectUri, { error, error_description: description, state, iss: origin }), 302);
    if (query.get("response_type") !== "code") return fail("unsupported_response_type", "Only code is supported.");
    const challenge = query.get("code_challenge") ?? "";
    if (query.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge))
      return fail("invalid_request", "PKCE with S256 is required.");
    const resource = query.get("resource");
    if (resource && resource !== resourceOf(origin) && resource !== origin)
      return fail("invalid_target", "Unknown resource.");
    const scope = scopeFrom(query.get("scope"));
    if (!scope) return fail("invalid_scope", "Unknown scope.");

    const id = randomUUID();
    await backend.insert("mcp_requests", {
      id,
      client_id: clientId,
      redirect_uri: redirectUri,
      challenge,
      scope,
      state: state?.slice(0, 500) ?? null,
    });
    return Response.redirect(`${origin}/?connector=${id}`, 302);
  });

  router.on("GET", "/api/oauth/requests/:id", async (request, params) => {
    await requireUser(backend, request);
    const [found] = await backend
      .select("mcp_requests", "client_id,redirect_uri,scope,expires_at,used_at", { id: params.id })
      .catch(() => []);
    if (!found) throw new HttpError(404, "That request wasn't found. Start again from Claude.");
    const [client] = await backend.select("mcp_clients", "name", { client_id: found.client_id });
    const expired = Boolean(found.used_at) || new Date(String(found.expires_at)).getTime() <= Date.now();
    // Any app can register under any name, so the screen also shows where the answer goes.
    const returnsTo = new URL(String(found.redirect_uri)).host;
    return json({ client: String(client?.name ?? "An app"), returnsTo, scope: String(found.scope), expired });
  });

  router.on("POST", "/api/oauth/consent", async (request) => {
    const origin = originOf(request);
    const { user } = await requireUser(backend, request);
    const body = await readJson<{ request?: string; shop?: string; write?: boolean; approve?: boolean }>(request);
    const id = String(body.request ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "That request wasn't found. Start again from Claude.");

    if (!body.approve) {
      const [refused] = await backend.claim("mcp_requests", { used_at: new Date().toISOString() }, { id }, ["used_at"]);
      if (!refused) throw new HttpError(400, "This request expired. Start again from Claude.");
      return json({
        redirect: addQuery(String(refused.redirect_uri), {
          error: "access_denied",
          error_description: "The person didn't allow it.",
          state: refused.state as string | null,
          iss: origin,
        }),
      });
    }

    const shop = Number(body.shop);
    if (!Number.isSafeInteger(shop) || shop <= 0) throw new HttpError(400, "Pick a shop.");
    let granted: { grant: string; redirectUri: string; challenge: string; state: string | null };
    try {
      granted = (await backend.rpc("mcp_grant", {
        p_user: user,
        p_request: id,
        p_shop: shop,
        p_write: Boolean(body.write),
      })) as typeof granted;
    } catch (error) {
      if (error instanceof BackendError && /not allowed/.test(error.message))
        throw new HttpError(403, "You're not a member of that shop.");
      if (error instanceof BackendError && /expired/.test(error.message))
        throw new HttpError(400, "This request expired. Start again from Claude.");
      throw error;
    }
    const code = randomToken();
    await backend.insert("mcp_codes", {
      code_hash: hashToken(code),
      grant_id: granted.grant,
      redirect_uri: granted.redirectUri,
      challenge: granted.challenge,
    });
    return json({ redirect: addQuery(granted.redirectUri, { code, state: granted.state, iss: origin }) });
  });

  // A Cabinet Studio API key, for Claude apps that send a header instead of signing in. Shown once, stored hashed.
  router.on("POST", "/api/keys", async (request) => {
    const { user } = await requireUser(backend, request);
    const body = await readJson<{ shop?: string; name?: string; write?: boolean }>(request);
    const shop = Number(body.shop);
    if (!Number.isSafeInteger(shop) || shop <= 0) throw new HttpError(400, "Pick a shop.");
    const key = `${API_KEY_PREFIX}${randomToken(32)}`;
    try {
      const id = await backend.rpc("api_key_create", {
        p_user: user,
        p_shop: shop,
        p_name: String(body.name ?? "").slice(0, 100),
        p_write: Boolean(body.write),
        p_hash: hashToken(key),
        p_last4: last4(key),
      });
      return json({ id, key }, 201);
    } catch (error) {
      if (error instanceof BackendError && /not allowed/.test(error.message))
        throw new HttpError(403, "You're not a member of that shop.");
      if (error instanceof BackendError && /too many keys/.test(error.message))
        throw new HttpError(409, "You have 20 keys. Remove one you don't use first.");
      throw error;
    }
  });

  router.on("POST", "/oauth/token", async (request) => {
    const form = await readForm(request);
    if (form.grant_type === "authorization_code") return redeemCode(backend, form);
    if (form.grant_type === "refresh_token") return refresh(backend, form);
    return tokenError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  });
}

async function grantRow(backend: Backend, id: unknown): Promise<Row | undefined> {
  const [row] = await backend.select("mcp_grants", "id,client_id,scope,revoked_at", { id: String(id) });
  return row;
}

async function redeemCode(backend: Backend, form: Record<string, string>): Promise<Response> {
  const verifier = form.code_verifier ?? "";
  if (!form.code || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))
    return tokenError("invalid_request", "A code and a valid code_verifier are required.");
  // Claiming marks the code used first, so a second attempt fails even if this one does.
  const [code] = await backend.claim("mcp_codes", { used_at: new Date().toISOString() }, { code_hash: hashToken(form.code) }, [
    "used_at",
  ]);
  if (!code) return tokenError("invalid_grant", "That code is unknown or was already used.");
  if (new Date(String(code.expires_at)).getTime() <= Date.now()) return tokenError("invalid_grant", "That code expired.");
  if (code.redirect_uri !== form.redirect_uri) return tokenError("invalid_grant", "The redirect URI doesn't match.");
  if (challengeOf(verifier) !== code.challenge) return tokenError("invalid_grant", "The code verifier doesn't match.");
  const grant = await grantRow(backend, code.grant_id);
  if (!grant || grant.revoked_at) return tokenError("invalid_grant", "That connection was removed.");
  if (form.client_id && form.client_id !== grant.client_id) return tokenError("invalid_grant", "That code belongs to another app.");
  const tokens = await issueTokens(backend, String(grant.id));
  return json(
    {
      access_token: tokens.access,
      token_type: "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: tokens.refresh,
      scope: grant.scope,
    },
    200,
    { pragma: "no-cache" },
  );
}

async function refresh(backend: Backend, form: Record<string, string>): Promise<Response> {
  const token = form.refresh_token ?? "";
  if (!token || token.length > 200) return tokenError("invalid_request", "A refresh_token is required.");
  const hash = hashToken(token);
  const [row] = await backend.select("mcp_tokens", "grant_id,kind", { token_hash: hash });
  if (!row || row.kind !== "refresh") return tokenError("invalid_grant", "That refresh token is unknown.");
  const grant = await grantRow(backend, row.grant_id);
  if (!grant) return tokenError("invalid_grant", "That connection was removed.");
  if (form.client_id && form.client_id !== grant.client_id) return tokenError("invalid_grant", "That token belongs to another app.");
  const access = randomToken();
  const next = randomToken();
  const now = Date.now();
  const rotated = (await backend.rpc("mcp_rotate", {
    p_hash: hash,
    p_access: hashToken(access),
    p_refresh: hashToken(next),
    p_access_until: new Date(now + ACCESS_SECONDS * 1000).toISOString(),
    p_refresh_until: new Date(now + REFRESH_SECONDS * 1000).toISOString(),
  })) as { grant?: string; scope?: string; error?: string };
  if (rotated?.error === "reused") return tokenError("invalid_grant", "That refresh token was already used. Connect again.");
  if (!rotated?.grant) return tokenError("invalid_grant", "That refresh token expired or was revoked.");
  return json(
    { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: next, scope: rotated.scope },
    200,
    { pragma: "no-cache" },
  );
}
