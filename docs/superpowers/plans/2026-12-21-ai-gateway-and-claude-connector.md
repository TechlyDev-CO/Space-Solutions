# AI gateway (Phase 2) and live Claude connector (Phase 3): plan

Design: `docs/superpowers/specs/2026-12-20-ai-chat-and-provider-connections-design.md`. Phase 1 shipped in PR #14.

## Status

Built: tasks 1 to 9. Checked by server tests (fake backend, the MCP SDK client), the PGlite SQL tests, browser tests,
and a run of the whole connector flow against the local Amplify stack (register, authorize, consent, token, refresh,
refresh reuse, tool reads and a proposal). Not yet checked on a deployed preview:

- that the app's role may call the backend as `service_role` from the server;
- that runtime variables, `AI_SECRET` included, reach the server. The backend address and publishable key are also
  baked into the bundle at build time, since both are public;
- adding the connector in Claude against the preview URL.

`oauth-store.ts` was folded into `oauth.ts`: the store is the `Backend` table calls.

## The server-runtime decision

Amplify can run one Node.js server beside a static site (`@aws-amplifygen3/adapter-nodejs`, "static site plus API").
The web app stays a Vite single-page app. A new package, `apps/server`, owns these path prefixes: `/api`, `/mcp`,
`/oauth` and `/.well-known`. Everything else is static. No framework move.

- The server is bundled with esbuild into `apps/server/dist/server.mjs`. The adapter packages it from the repository
  root with `--static-dir apps/web/dist`, and `amplify.jsonc` `output_directory` becomes `.amplify`.
- It talks to the backend two ways:
  - **As the person:** `createClient(url, publishableKey, { webTokenProvider })` with the bearer JWT the browser sent.
    The data plane checks it, and `ai_whoami()` returns `auth.uid()`.
  - **As `service_role`:** `createClient(url, { awsCredentialsProvider })`, which signs with the app's role. It calls
    only the `ai_*` and `mcp_*` functions below. Each takes the person's id, sets `request.jwt.claims` for that id,
    and applies the same rules as RLS (`is_shop_member`, `shop_manager`, `project_access`). `service_role` can't
    switch to `authenticated`, so the rules are applied inside these functions.
- Secrets: `AI_SECRET` (32 random bytes, base64) is an Amplify secret variable. Keys are encrypted with envelope
  AES-256-GCM: a random data key per record, wrapped by a key derived from `AI_SECRET`. KMS is a later swap behind the
  same interface.

## Out of scope: needs the owner's decision or an outside sign-up

- **Claude Linked billing.** It works only for Claude Console (API) organizations, and needs Anthropic beta access and
  a registered client.
- **Sign in with ChatGPT.** Partner program only, by interest form.
- **AI included in our price (Bedrock).** A pricing decision.

These stay listed under "Decisions left open" in the design.

## Global constraints

- A provider key or token is never logged, never returned to a browser after it's saved, and never in chat history.
- Only `owner` and `admin` (`shop_manager`) can set or clear a shop connection. Members can use it.
- Every gateway call and every connector action is written to `ai_audit`. The table is append-only, and managers
  can read it.
- Monthly cap per shop, in requests. The default is 500. Over the cap, the gateway answers 429 with a plain message.
- OAuth 2.1:
  - PKCE S256 is required, and redirect URIs must match exactly.
  - Codes are single-use and last 5 minutes.
  - Access tokens last 1 hour. Refresh tokens last 30 days and rotate; reuse revokes the whole family.
  - Only SHA-256 hashes of codes and tokens are stored.
- Scopes are `shop:read` and `shop:write`. `shop:write` never changes data directly: it creates a **proposal** that the
  person approves in the app, through the same `callCommand` path as Ask AI.
- Copy rule: plain words. Business-info scan before every push. PRs go into `dev`.

## Interfaces (fixed, helpers build against these)

### Database: `migrations/20261221000000_ai_gateway_and_mcp.sql`

Tables. None is granted to `anon` or `authenticated` except `ai_proposals`, which can be read through RLS.

- `ai_shop_connections(business_id bigint pk → businesses, provider text, model text, label text, last4 text,
  secret jsonb, monthly_limit int default 500, updated_by text, updated_at timestamptz)`
- `ai_usage(business_id bigint, month date, requests int, input_tokens bigint, output_tokens bigint, pk(business_id, month))`
- `ai_audit(id bigint identity pk, business_id bigint, user_id text, kind text, detail jsonb, at timestamptz default now())`
- `mcp_clients(client_id text pk, name text, redirect_uris jsonb, created_at)`
- `mcp_grants(id uuid pk, client_id text, user_id text, business_id bigint, scope text, created_at, revoked_at)`
- `mcp_codes(code_hash text pk, grant_id uuid, redirect_uri text, challenge text, expires_at, used_at)`
- `mcp_tokens(token_hash text pk, grant_id uuid, kind text check in ('access','refresh'), family uuid, expires_at, used_at, revoked_at)`
- `ai_proposals(id uuid pk default gen_random_uuid(), business_id bigint, project_id bigint null, user_id text,
  grant_id uuid null, command text, args jsonb, summary text, status text default 'pending', created_at, decided_at)`.
  RLS select: `user_id = auth.uid() and is_shop_member(business_id)`.

Functions. `ai_whoami()` and `decide_proposal`, `my_proposals`, `my_connectors` and `revoke_connector` are callable
by `authenticated`. All the others are callable by `service_role` only.

- `ai_whoami() returns text`: `auth.uid()`.
- `ai_context(p_user text, p_shop bigint) returns jsonb`:
  `{member, manager, connection: {provider, model, label, last4, monthlyLimit} | null, usage: {requests, month}}`.
- `ai_secret(p_user text, p_shop bigint) returns jsonb`: `{provider, model, secret}` when the person is a member, else
  null.
- `ai_set_connection(p_user, p_shop, p_provider, p_model, p_label, p_last4, p_secret jsonb, p_limit int)` and
  `ai_clear_connection(p_user, p_shop)`. Both raise `not allowed` unless `shop_manager`. Both audit.
- `ai_count(p_user, p_shop, p_input bigint, p_output bigint) returns jsonb`: atomic month upsert of requests + 1, plus
  audit `chat`. Returns `{requests, limit, over}`.
- `ai_audit_list(p_user, p_shop, p_limit int) returns jsonb`: managers only.
- `mcp_snapshot(p_user, p_shop) returns jsonb`:
  `{shop:{id,name}, catalog, projects:[{id,name,customer,parts:[JobPart]}]}`. Only the projects the person can see
  (the `projects_select` rule), with parts shaped like `loadRemoteBook`.
- `mcp_propose(p_grant uuid, p_project bigint, p_command text, p_args jsonb, p_summary text) returns uuid`. Checks
  that the grant is live, has `shop:write`, and that the person can edit the project when one is given.
- `my_proposals(p_shop bigint) returns jsonb`: pending proposals for `auth.uid()`.
- `decide_proposal(p_id uuid, p_approved boolean) returns boolean`: the owner of the proposal only, pending only.
- `my_connectors() returns jsonb`: live grants of `auth.uid()` with client name, shop and scope.
- `revoke_connector(p_grant uuid)`: revokes the grant and all its tokens.
- The OAuth state functions (`mcp_*`) are plain inserts and updates done by the server with service_role. They live
  in `apps/server/src/oauth-store.ts`.

### Server (`apps/server/src`)

- `http.ts`: tiny router on `node:http`.
  - `route(method, pattern, handler)`, where a handler gets `(req: Request, params)` and returns a web `Response`.
  - JSON body helper.
  - Errors map to `{error: string}` with a status.
- `backend.ts`:
  - `Backend` interface `{ asUser(jwt): Promise<string|null>; rpc(name, args): Promise<unknown> }`.
  - The real implementation uses backend-client-js. Tests use a fake.
- `crypto.ts`:
  - `seal(plain: string, secret: string): SealedSecret` and `open(sealed: SealedSecret, secret: string): string`.
  - `SealedSecret = {v:1, iv, wrappedKey, keyIv, data}`, all base64.
  - `hashToken(t): string` (sha256 base64url) and `randomToken(bytes = 32): string`.
- `usage.ts`: `usageFromStream(provider, text) → {input, output}`. Reads the usage fields of a finished Anthropic,
  OpenAI, OpenRouter or Google stream or JSON body. Returns zeros when absent.
- `gateway.ts`:
  - `GET    /api/ai/shops/:shop/connection` → `ai_context`.
  - `PUT    /api/ai/shops/:shop/connection` `{provider, key, model, monthlyLimit}`. Checks the key with
    `validateKey`, then `seal` and `ai_set_connection`.
  - `DELETE /api/ai/shops/:shop/connection`.
  - `GET    /api/ai/shops/:shop/audit`.
  - `POST   /api/ai/shops/:shop/proxy/:provider/*`. The path is allowlisted per provider: Anthropic `v1/messages`;
    OpenAI and OpenRouter `chat/completions` and `responses`; Google `models/*:generateContent` and
    `models/*:streamGenerateContent`. It checks the cap, adds the provider auth header, streams the response
    through, then calls `ai_count` with the usage.
- `oauth.ts`:
  - `GET /.well-known/oauth-protected-resource` (RFC 9728) and `GET /.well-known/oauth-authorization-server`
    (RFC 8414).
  - `POST /oauth/register` (RFC 7591, public clients only).
  - `GET /oauth/authorize`: validates the request, then sends a 302 to `/?connector=<id>`. The request is kept in an
    `mcp_requests` row, or a signed, short-lived value.
  - `POST /api/oauth/consent` `{request, shop, write: boolean, approve: boolean}`, with the person's JWT. Returns
    `{redirect}`.
  - `POST /oauth/token` for `authorization_code` and `refresh_token`.
- `mcp.ts`:
  - `POST /mcp` streamable HTTP, stateless, with `@modelcontextprotocol/sdk`.
  - A bearer token is required. Without one: 401 with
    `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`.
  - Tools are `commandTools()` with mapped names. Each call builds a session from `mcp_snapshot` and runs
    `callCommand(session, name, args, "claude")`.
    - A read returns its result.
    - A write that comes back pending, with `shop:write`, calls `mcp_propose` and answers "Sent to Cabinet Studio.
      <person> approves it there."
    - Without `shop:write` it answers "This connection can only read."
- `server.ts`: the entry point. Reads `HOST`, `PORT`, `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY` and
  `AI_SECRET`.

### Web app

- `Connection.provider` gains `"shop"`: `{provider: "shop", shopId, model, label, key: ""}`. `createModel` for
  `"shop"` builds the provider SDK of the shop connection's provider. Its base URL is
  `/api/ai/shops/<id>/proxy/<provider>`, and a fetch wrapper puts the person's JWT in `Authorization` and drops the
  provider key headers.
- `ai/shopApi.ts`: `getShopConnection`, `setShopConnection`, `clearShopConnection`, `listAudit`, `listProposals`,
  `decideProposal`, `listConnectors`, `revokeConnector` and `consent`.
- Connect sheet:
  - A new tab, **For the whole shop**. Managers set or replace the key, model and monthly limit. Everyone sees
    "Use the shop's AI" when there is one.
  - A new tab, **Add to Claude**. The connector URL with a copy button, the steps for claude.ai, Claude Desktop and
    mobile, and the list of connected apps with **Disconnect**.
- `ai/ConnectorConsent.tsx`: the app opens `/?connector=<id>`. It shows the client name, a shop picker, "Let Claude
  suggest changes" (`shop:write`, off by default), and Approve / Not now.
- `ask/Proposals.tsx`: a strip in Ask AI and a header badge show pending proposals from Claude. Approve runs the
  command through the same `callCommand` → `applyClaude` path, then `decide_proposal`.

## Tasks

1. **Server skeleton and build** (me). `apps/server` with `http.ts`, `server.ts` and `GET /api/health`.
   - esbuild bundle, root `build` and `amplify.jsonc`.
   - The Vite dev proxy sends `/api`, `/mcp`, `/oauth` and `/.well-known` to the server.
2. **Crypto and usage** (helper). `crypto.ts`, `usage.ts` and their tests.
3. **Migration and SQL tests** (me, tests by a helper). The migration, and a PGlite test in
   `tools/ai-db.test.mjs` for every rule above.
4. **Gateway** (me). `backend.ts` and `gateway.ts`, with tests against a fake `Backend` and a fake provider.
5. **Web: the shop connection** (helper for the UI). `shopApi.ts`, the `"shop"` provider in `createModel`, and the
   "For the whole shop" tab.
6. **OAuth server** (me). `oauth.ts` and `oauth-store.ts`, with tests for PKCE, exact redirects, single use, expiry
   and refresh reuse.
7. **MCP endpoint** (me). `mcp.ts`, with tests that drive the SDK client against the server.
8. **Web: consent, proposals and Add to Claude** (helper for the UI, me for the wiring).
9. **End to end** (helper).
   - Browser tests with the server running and the backend calls faked.
   - A manual check against the local Amplify stack and the PR preview.
   - Claude's connector added to the preview, if reachable.
10. **Docs and settings.** Update the design's open decisions. Set `AI_SECRET` on preview and production.
