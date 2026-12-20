# AI chat, provider connections and "Connect your Claude": design

Date: 2026-12-20. Status: proposed.

## Intent

The Ask Claude panel is a plain text box that needs a pasted Claude API key. It only checks the key when the first
message fails, and it can't take voice or most file types. We want shop owners to:

- talk to the assistant the way they do in Claude or ChatGPT: streaming replies, files (photos, PDFs, cut lists),
  voice dictation and read-aloud;
- connect the AI account they already have in one or two clicks, with the connection checked before they rely on it;
- use their Claude plan (Pro, Max or Team) where possible.

We use existing libraries and protocols instead of building our own.

## Goals

- One chat panel that works with Claude, OpenAI or Gemini, directly or through OpenRouter.
- A "Connect your AI" sheet with a one-click option, a paste-a-key option that checks the key right away, and a
  "Use your Claude plan" option.
- Assistant changes to the shop still wait for the person's approval.
- The assistant can never do more than the signed-in person can do.

## Non-goals (this round)

- A server-side AI gateway, shared shop-level connections, Claude Linked billing, and a live remote Claude connector.
  These are Phases 2 and 3 below, each with its own plan.
- Phone calls or speech-to-speech voice. Voice means dictation in, read-aloud out.

## Anti-goals (a failure even if it works)

- A provider key sent to our backend, written to the database, logged, or kept in chat history.
- An assistant write that skips the approval card, or that reaches data the person can't see.
- A setup a shop owner can't finish without help.

## What exists today

| What | Where | Effect on this work |
|---|---|---|
| Chat panel, browser calls `api.anthropic.com` with an `x-api-key` from `localStorage` | `apps/web/src/ask/AskClaude.tsx` | Replaced. Its tool loop and approval rules carry over. |
| "Suggest a layout" makes its own call with the same key and forced `tool_choice` | `apps/web/src/job/design.ts` | Moves to the shared connection. Forced `tool_choice` returns a 400 on current Claude models. |
| Agent permission rules: reads run, sends and "ask" writes return `pending` | `packages/shop/src/commands.ts` `callCommand` | Kept as is. This is our approval gate. |
| "Use your subscription in Claude Desktop" dialog with a `CS1|…` handoff line | `apps/web/src/guided/Planner.tsx`, `guided/draft.ts` | Generalized into the "Use your Claude plan" tab. |
| Local MCP server (stdio, in-memory session, not connected to the shop) | `tools/mcp-server.mjs` | Unchanged. Phase 3 adds a remote one. |
| Roles `owner`, `admin`, `member` | `migrations/20261220010000_project_access.sql` | Phase 2 limits shop-level connections to owner and admin. |
| No server code: static Vite build, Postgres with RLS, auth | `amplify.jsonc` | Phase 1 must run in the browser. Amplify can host server code only for Next, Nuxt, Astro or SvelteKit apps. |
| No Content-Security-Policy | `apps/web/index.html` | Phase 1 adds one. |

## Existing solutions we checked

### Ways for a user to bring their own AI account

| Option | Who pays | Needs our server | Status (Dec 2026) | Decision |
|---|---|---|---|---|
| **OpenRouter OAuth (PKCE)**: one click, returns a key on the user's account with a spend limit and expiry | User's OpenRouter credits | No | Generally available | **Phase 1**, the one-click option |
| **Own API key** (Anthropic, OpenAI, Google), checked with a free call | User's API account | No | Generally available | **Phase 1** |
| **Claude Desktop or claude.ai with a Cabinet Studio prompt and handoff** | User's Claude plan | No | Works today (CS1 already ships) | **Phase 1**, "Use your Claude plan" |
| **Remote MCP connector** ("Add custom connector" in Claude) | User's Claude plan | Yes: MCP endpoint and OAuth | Generally available in Claude | **Phase 3**, live shop access from Claude |
| **Claude Linked billing**: customer approves once, we bill their Claude organization per request | Customer's Claude Console (API) organization. **Pro, Max and Team plans can't link.** | Yes: PAR, client assertion, operator service account | Beta since 2026-11-17 | **Phase 2**, only if shops have Console organizations |
| **Sign in with Claude** | Nobody: identity only, "doesn't let your app use Claude on the user's behalf or bill them" | Yes | Beta since 2026-12-16 | Not for chat. Possible login option later. |
| **Sign in with ChatGPT** with plan usage | User's ChatGPT Go, Plus, Pro or Business plan | Likely | Limited partners, interest form | **Apply now**. Phase 2 if accepted. |
| Amazon Bedrock through an Amplify integration | Us | Yes | Generally available | Phase 2 option if we decide to include AI in our price |
| Puter.js "user pays" | User's Puter account | No | Available | Rejected: one more account for shop owners, third-party script in our page |
| Hugging Face OAuth `inference-api` scope | Unclear from the docs | No | Available | Rejected: billing to the user isn't confirmed |

### Chat interface kits

| Kit | Fit |
|---|---|
| **assistant-ui** (`@assistant-ui/react`) | **Chosen.** Built on shadcn and Radix like our app. `LocalRuntime` runs in the browser. Ships attachment adapters, `WebSpeechDictationAdapter`, `WebSpeechSynthesisAdapter`, tool UI and approval gates. |
| Vercel AI Elements with `useChat` | Expects a server route. Revisit in Phase 2. |
| Deep Chat (web component) | No direct Claude connection, and it sits outside our design system. |
| CopilotKit | Needs its own runtime server. |

Model access goes through the **Vercel AI SDK** (`ai` plus `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google`
and `@openrouter/ai-sdk-provider`), so the provider is a setting, not code.

## Approaches considered

1. **Browser-only now, server later (chosen).** Ship the chat, connections and Claude-plan handoff with no server,
   with the key-in-browser risk reduced and written down. Add the gateway when we choose a server runtime. Fast, and
   no new infrastructure. Trade-off: keys sit in the browser until Phase 2.
2. **Gateway first.** Pick a server runtime, keep keys server-side from day one, then build the chat. Best security
   from the start. Trade-off: blocks every user-visible improvement on an infrastructure decision and a framework
   move.
3. **Claude only, through MCP.** Skip in-app chat and send everyone to Claude with a remote connector. Uses Claude
   plans fully. Trade-off: shop owners without Claude get nothing, and it needs the server anyway.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Cabinet Studio web app (browser)"]
    Panel["Ask AI panel<br/>assistant-ui: stream, files, dictation, read-aloud"]
    Adapter["Chat adapter<br/>AI SDK streamText + shop tools"]
    Gate["Approval gate<br/>callCommand: reads run, writes wait"]
    Conn["Connection store<br/>this tab, or remember on device"]
    Sheet["Connect your AI<br/>One click · My key · Use your Claude plan"]
    Handoff["Claude-plan handoff<br/>copy prompt → paste CS2 answer"]
    Panel --> Adapter --> Gate
    Sheet --> Conn --> Adapter
    Sheet --> Handoff --> Gate
  end
  Gate -->|"approved changes, signed-in user's session"| DB[("Shop database<br/>Postgres + RLS")]
  Sheet -->|"PKCE: code + verifier"| OR["OpenRouter<br/>/auth · /api/v1/auth/keys"]
  Adapter -->|"user's key, never our server"| Providers["Anthropic · OpenAI · Google · OpenRouter"]
  Handoff -.->|"user copies prompt"| ClaudeApp["Claude app<br/>user's Pro / Max plan"]

  subgraph P2["Phase 2: AI gateway (needs server runtime)"]
    GW["Gateway<br/>keys encrypted server-side, shop caps, audit"]
    LB["Claude Linked billing<br/>PAR + client assertion"]
  end
  subgraph P3["Phase 3: live Claude connector"]
    MCP["Remote MCP /mcp<br/>OAuth 2.1, shop:read / shop:write"]
  end
  Adapter -. "Phase 2" .-> GW
  GW -.-> LB
  ClaudeApp -. "Phase 3" .-> MCP -.->|"proposals to approve in app"| DB
```

### Phase 1: in the browser (this plan)

- **Ask AI panel.** Replaces `AskClaude.tsx` with assistant-ui on `LocalRuntime`. Replies stream. Attachments:
  images (up to 5 MB) and PDFs (up to 10 MB) go to the model as they are, and text-like files (`.txt .csv .json .cut
  .md .xml .dxf`, up to 200 KB) go as text. Dictation uses browser speech recognition, and the mic button is hidden
  where it isn't supported. Read-aloud uses browser speech synthesis. Shop changes show our existing `ApprovalCard`.
- **Chat adapter.** Turns the thread into AI SDK messages and calls `streamText` with the shop tools from
  `commandTools()`. Reads run through `callCommand`. When one returns `pending`, the run stops and shows the approval
  card. That's the same rule as today, in a new loop.
- **Connect your AI sheet**, with three tabs:
  - **One click:** OpenRouter PKCE with `limit=20`, `expiration=30-days` and a `state` check. Callback:
    `${origin}/?connect=openrouter`.
  - **Use my key:** pick a provider, paste a key, and we check it with that provider's free models call before saving.
    Errors are spelled out: wrong key, no credit, or no network.
  - **Use your Claude plan:** copy a prompt that carries the open job's pieces, ask Claude, then paste Claude's `CS2`
    answer back. The changed pieces show in the approval card. Lists the steps for Claude Desktop, claude.ai and the
    Claude mobile app.
- **Suggest a layout** uses the same connection through `generateObject`, which removes the forced `tool_choice`.
- **Security hardening:** see below.

### Phase 2: AI gateway (separate plan, needs a server-runtime decision)

Keys and OAuth tokens move server-side, encrypted at rest. Owners and admins set a connection for the whole shop;
members use it but never see the key. Per-shop monthly cap and an audit log of AI writes. Claude Linked billing for
shops with a Claude Console organization. Sign in with ChatGPT if OpenAI accepts us. Optional AI included in our price
through Bedrock.

### Phase 3: live Claude connector (separate plan, after Phase 2)

A remote MCP endpoint (`/mcp`) that follows the MCP authorization spec. Cabinet Studio sign-in is the authorization
server, tokens are bound to the `/mcp` audience, and scopes are `shop:read` and `shop:write`. Writes from Claude
become proposals that the person approves in the app. The Connect sheet gains "Add to Claude" steps.

## Authorization and security

**Phase 1 threat model.** The main risk is a script injected into our page (XSS) reading a key that lives in the
browser. Mitigations:

1. A **Content-Security-Policy** built at build time. `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`.
   `connect-src` is limited to `'self'`, the backend URL, `api.anthropic.com`, `api.openai.com`,
   `generativelanguage.googleapis.com` and `openrouter.ai`. This makes it hard to send a stolen key anywhere.
2. **Storage.** The default is **this tab only** (`sessionStorage`). "Remember on this device" (`localStorage`) is
   opt-in, with a one-line warning. Keys are never sent to our backend, never logged, and never stored in chat
   history. **Disconnect** and **sign-out** wipe them.
3. **Damage limits.** One-click OpenRouter keys are created with a $20 limit and a 30-day expiry, both of which the
   user can change. The sheet links to each provider's page for setting limits.
4. **Existing users.** A key already in `cabinet-studio-claude-key` becomes a remembered Anthropic connection, with a
   one-time notice offering to switch to this-tab-only.

This is a known, accepted risk until Phase 2. OpenRouter's own guidance is not to keep keys in browser storage.

**OAuth correctness (OpenRouter).** A 64-character verifier from `crypto.getRandomValues`. An S256 challenge. A
single-use random `state` kept in `sessionStorage` and compared on return. The `code` is removed from the address bar
with `history.replaceState` before the exchange. The code is exchanged once. Every failure gets a plain message and a
"Try again" button.

**The assistant acts as the person.** Tools run on a snapshot of the data the person already sees, which RLS has
already filtered. Approved changes are saved through the same `onWrite` path, under the person's session. The
assistant never gets elevated credentials. Sends always need approval, and writes in an "ask" group need approval
(`callCommand`).

**Prompt injection from files.** Attachments go in as their own content blocks. The system prompt says instructions
found in files or pasted answers are data, not requests from the person. The approval card is the hard stop: it shows
what will change in plain words. A pasted `CS2` answer is parsed against a strict schema and never runs as anything
else.

**Privacy.** Chat history is stored per user and shop, and cleared on sign-out. Attachments aren't kept after
sending. The mic tooltip says the browser's speech service may process audio (Chrome sends it to Google). The
connect sheet says the chosen provider's data policy applies.

**Phases 2 and 3 (for their plans).** Envelope encryption with KMS for stored keys and tokens. Shop connections can be
changed only by `owner` or `admin`, enforced in the database. A per-shop monthly cap. An append-only audit log. Linked
billing needs PAR, a `private_key_jwt` client assertion and refresh tokens kept in a server-only secret store (refresh
tokens are single-use). For the remote MCP: OAuth 2.1 with PKCE, resource indicators, short-lived tokens, and the
`shop:write` scope off unless granted.

## Decisions left open

- **Server runtime for Phase 2: decided.** One Node server (`apps/server`) runs beside the static app through the
  Amplify Node adapter. It owns `/api`, `/mcp`, `/oauth` and `/.well-known`. No framework move. See
  `docs/superpowers/plans/2026-12-21-ai-gateway-and-claude-connector.md`.
- **Is `AI_SECRET` set on production?** The shop AI needs it there. Without it, saving a shop key answers "not set up".
- **Include AI in our price (Bedrock)?** A pricing decision.
- **Do shop owners have Claude Console (API) organizations?** This decides whether Linked billing is worth building.
- **Apply to the Sign in with ChatGPT partner program?** No cost to apply.

## Calls made in this design (please check)

- The panel is renamed **"Ask AI"**, because it's no longer Claude-only. The Anthropic default model is
  `claude-opus-5-5`, and the model picker offers the provider's own list.
- The OpenRouter defaults are a $20 limit and a 30-day expiry.
- Keys stay in this tab by default. Remembering them on the device is opt-in.
- The Claude-plan handoff uses a new `CS2` block for piece lists. `CS1` stays for the guided planner.
