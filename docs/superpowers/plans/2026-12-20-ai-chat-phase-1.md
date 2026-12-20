# AI Chat Phase 1 (browser) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Ask Claude panel with an "Ask AI" panel. It streams replies, takes files and voice, and runs on
any connected provider. Add a "Connect your AI" sheet with one-click OpenRouter, a checked own key, and "Use your
Claude plan". Everything runs in the browser.

**Architecture:** assistant-ui `LocalRuntime` in the browser. A chat adapter calls the Vercel AI SDK `streamText`
against a model built from the person's connection. Shop tools run through the existing `callCommand`, so
`pending` results stop the run and show `ApprovalCard`. Connections live in a small store, this tab only by default.
A CSP limits where the page can send data.

**Tech Stack:** React 19, Vite 6, Tailwind 4, shadcn/Radix, `@assistant-ui/react`, `ai`, `@ai-sdk/anthropic`,
`@ai-sdk/openai`, `@ai-sdk/google`, `@openrouter/ai-sdk-provider`, `zod`, Vitest (new in `apps/web`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-ai-chat-and-provider-connections-design.md`

## Global Constraints

- A provider key or token is never sent to the shop backend, never logged, and never written into chat history.
- Default storage is `sessionStorage`. `localStorage` is used only after the person ticks "Remember on this device".
- OpenRouter connect: `limit=20`, `expiration=30-days`, `code_challenge_method=S256`, `callback_url=${location.origin}/?connect=openrouter`.
- The Anthropic default model is `claude-opus-5-5`. Browser calls to Anthropic send `anthropic-dangerous-direct-browser-access: true`.
- Attachment limits: images 5 MB, PDFs 10 MB, text-like files (`.txt .csv .json .cut .md .xml .dxf`) 200 KB.
- Assistant writes go through `callCommand(session, name, args, "claude")`. An `approved` or `who` argument from the model is deleted before the call.
- The mic button renders only when `WebSpeechDictationAdapter.isSupported` is true.
- Copy rule: plain words, no jargon. The panel title is "Ask AI".
- Before any push to the public repo, run the business-info scan (no client names, no private company names, no account ids). PRs go into `dev`.

## Review Focus

1. **Tool names with dots** (`jobs.list`). Anthropic and OpenAI tool names allow only `[a-zA-Z0-9_-]`, and the
   current panel sends dots. They must be mapped both ways. Test in Task 4.
2. **Returning from OpenRouter in a new tab or after a reload.** The `state` and verifier are in `sessionStorage`, so a
   different tab must show "Start the connection again", not throw. Test in Task 2.
3. **A model that calls a write and a read in the same turn.** The read runs, the write waits, and later calls get
   "Not run. Waiting on an earlier approval." (the current behavior). Test in Task 4.
4. **A pasted CS2 answer with extra text, or a malformed or hostile body.** It's parsed strictly, and anything outside
   the schema is refused with a plain message. Test in Task 7.
5. **A key that's valid but has no credit (402), or a network failure.** It's not saved as connected, and the message
   names the cause. Test in Task 3.

---

### Task 1: Test setup and connection store

**Files:**
- Modify: `apps/web/package.json` (add the dependencies above plus `vitest`, and `"test": "vitest run"`), root `package.json` `build` (add `pnpm --filter @cabinet-studio/web test` before the web build)
- Create: `apps/web/src/ai/connections.ts`
- Test: `apps/web/src/ai/connections.test.ts`

**Interfaces:**
- Produces:
  - `type ProviderId = "openrouter" | "anthropic" | "openai" | "google"`
  - `interface Connection { provider: ProviderId; key: string; model: string; label: string; remember: boolean; expiresAt?: string }`
  - `loadConnection(scope: string, store?: { session: Storage; local: Storage }): Connection | null`
  - `saveConnection(scope: string, c: Connection, store?): void`
  - `clearConnection(scope: string, store?): void`
  - `migrateLegacyKey(scope: string, store?): Connection | null`. Reads `cabinet-studio-claude-key`, returns an Anthropic connection with `remember: true`, and deletes the legacy key.
  - The storage key is `cabinet-studio-ai:${scope}`. `scope` is `${userId}:${shopId}`, or `"local"` when there's no backend.

- [ ] **Step 1: Write the failing tests.** `saves to session by default` (after `saveConnection` with `remember:false`, `local.getItem` is null and `loadConnection` returns it). `remember writes local only` (session is empty). `clear wipes both`. `scopes don't leak` (shop A's connection isn't visible from scope B). `legacy key migrates once` (the second call returns null and the legacy key is gone). Use in-memory `Storage` fakes.
- [ ] **Step 2: Run** `pnpm --filter @cabinet-studio/web test` and expect FAIL (module not found).
- [ ] **Step 3: Implement** the functions in `connections.ts`. A corrupt JSON value reads as null.
- [ ] **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Add the AI connection store, this tab only by default"`.

### Task 2: OpenRouter one-click connect (PKCE)

**Files:**
- Create: `apps/web/src/ai/pkce.ts`, `apps/web/src/ai/openrouter.ts`
- Test: `apps/web/src/ai/openrouter.test.ts`

**Interfaces:**
- Consumes: `Connection` and `saveConnection` (Task 1).
- Produces:
  - `createVerifier(): string` (64 characters, base64url, from `crypto.getRandomValues`), `challengeFor(verifier: string): Promise<string>` (base64url SHA-256 with no padding).
  - `startOpenRouterConnect(opts?: { limitUsd?: number; expiration?: string }): Promise<string>`. Stores `{ verifier, state }` in `sessionStorage["cabinet-studio-openrouter-pkce"]` and returns the `https://openrouter.ai/auth?...` URL with `callback_url`, `code_challenge`, `code_challenge_method=S256`, `limit`, `expiration`, `state` and `key_label=Cabinet Studio`.
  - `finishOpenRouterConnect(url: URL, fetcher?: typeof fetch): Promise<{ ok: true; key: string } | { ok: false; reason: "no-pending" | "state-mismatch" | "denied" | "exchange-failed" }>`. POSTs `{ code, code_verifier, code_challenge_method: "S256" }` to `https://openrouter.ai/api/v1/auth/keys` and reads `{ key }`. It removes the pending entry whatever the result.
  - `isOpenRouterCallback(url: URL): boolean` (`connect=openrouter` is present).

- [ ] **Step 1: Write the failing tests.**
  - `challenge matches node sha256`: compare with `createHash("sha256").update(v).digest("base64url")`.
  - `verifier is 64 url-safe characters`.
  - `start url carries every parameter`: parse it and assert `limit=20`, `expiration=30-days` and `code_challenge_method=S256`.
  - `finish refuses without a pending start` (reason `no-pending`). This covers a reload in another tab.
  - `finish refuses a wrong state`.
  - `finish exchanges once`: the fake fetch is called once with the verifier, and a second finish returns `no-pending`.
  - `a 403 from the exchange reports exchange-failed`.
- [ ] **Step 2: Run** the tests and expect FAIL.
- [ ] **Step 3: Implement** with WebCrypto `crypto.subtle.digest`.
- [ ] **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Verify by hand** that `https://openrouter.ai/api/v1/auth/keys` allows a browser POST (CORS). Run
  `curl -si -X OPTIONS https://openrouter.ai/api/v1/auth/keys -H "Origin: https://example.com" -H "Access-Control-Request-Method: POST"`.
  The output must include `access-control-allow-origin`. If it doesn't, stop and report: the one-click tab then waits
  for Phase 2.
- [ ] **Step 6: Commit** `git commit -m "Connect OpenRouter in one click with PKCE"`.

### Task 3: Check a key before saving it

**Files:**
- Create: `apps/web/src/ai/validate.ts`
- Test: `apps/web/src/ai/validate.test.ts`

**Interfaces:**
- Consumes: `ProviderId`, `Connection` (Task 1).
- Produces: `validateKey(provider: ProviderId, key: string, fetcher?: typeof fetch): Promise<{ ok: true; models: string[] } | { ok: false; reason: "invalid" | "no-credit" | "network" | "unknown"; status?: number }>`. Free calls:
  - Anthropic: `GET https://api.anthropic.com/v1/models` with `x-api-key`, `anthropic-version: 2023-06-01` and `anthropic-dangerous-direct-browser-access: true`.
  - OpenAI: `GET https://api.openai.com/v1/models` with `Authorization: Bearer`.
  - Google: `GET https://generativelanguage.googleapis.com/v1beta/models` with `x-goog-api-key`.
  - OpenRouter: `GET https://openrouter.ai/api/v1/key` with `Authorization: Bearer`. It returns 200 with `limit_remaining`, and `limit_remaining <= 0` means `no-credit`.
- Mapping: 401 or 403 means `invalid`, 402 means `no-credit`, a thrown fetch means `network`, anything else means `unknown` with the status.

- [ ] **Step 1: Write the failing tests.** One test per provider for a 200 that returns model ids, and one per mapping
  row. Assert each provider's exact URL and headers on the fake fetch. Assert the key never appears in the URL query.
- [ ] **Step 2: Run** the tests and expect FAIL.
- [ ] **Step 3: Implement** `validateKey`.
- [ ] **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Check a provider key with a free call before saving it"`.

### Task 4: Model factory and chat adapter

**Files:**
- Create: `apps/web/src/ai/model.ts`, `apps/web/src/ai/tools.ts`, `apps/web/src/ai/adapter.ts`
- Test: `apps/web/src/ai/tools.test.ts`, `apps/web/src/ai/adapter.test.ts`
- Move: the system prompt and `ShopSnapshot`/`writeback` imports from `apps/web/src/ask/AskClaude.tsx` into `adapter.ts`. Keep `apps/web/src/ask/session.ts` as is.

**Interfaces:**
- Consumes: `Connection` (Task 1). `callCommand` and `commandTools` from `@cabinet-studio/shop`. `sessionFromShop` and `writeback` from `ask/session.ts`.
- Produces:
  - `createModel(c: Connection): LanguageModel` (AI SDK). Anthropic goes through `createAnthropic({ apiKey, headers: { "anthropic-dangerous-direct-browser-access": "true" } })`, and the others through their providers. `DEFAULT_MODEL: Record<ProviderId, string>` has `anthropic: "claude-opus-5-5"`. For the other providers it's the first id from `validateKey(...).models` that matches the preference lists `PREFERRED` in `model.ts`.
  - `toToolName(name: string): string` (`.` becomes `__`) and `fromToolName(name: string): string`.
  - `shopTools(): ToolSet`. Builds each tool from `commandTools()` as `tool({ description, inputSchema: jsonSchema(schema) })` with **no** `execute`, so the adapter runs them.
  - `createShopAdapter(opts: { connection: Connection; getShop: () => ShopSnapshot; onWrite: (w: ShopWriteback) => void; onPending: (p: { name: string; args: Record<string, unknown>; toolCallId: string }) => void }): ShopAdapter`, where `type ShopAdapter = ChatModelAdapter & { approvePending(toolCallId: string, approved: boolean): void }`. `run` streams text with `streamText({ model, system, messages, tools: shopTools(), abortSignal })` and yields cumulative content. For each tool call it runs `callCommand(session, fromToolName(name), cleanArgs, "claude")`, where `cleanArgs` is the arguments without `approved` or `who`. Reads append results and loop, for at most 6 rounds as today. The first `pending` ends the run with `status: { type: "requires-action", reason: "tool-calls" }`, and later calls get "Not run. Waiting on an earlier approval."
  - `ShopAdapter.approvePending`. On approve, it runs `callCommand(..., { ...args, approved: true }, "claude")`, calls `onWrite(writeback(before, after, materials))`, and resumes the run with the result as the tool output. On decline, the output is `The person declined <name>.`

- [ ] **Step 1: Write the failing tests.**
  - `tool names round-trip`: `fromToolName(toToolName("jobs.list")) === "jobs.list"`, and every converted name matches `/^[a-zA-Z0-9_-]{1,64}$/`.
  - With the AI SDK mock language model from `ai/test` (check the export name for the installed major with `node -e "console.log(Object.keys(require('ai/test')))"`):
    - `a read runs and the answer streams`
    - `a write stops with requires-action and calls onPending`
    - `a read and a write in one turn: the read runs, the write waits, a second write gets "Not run"`
    - `model-supplied approved:true is ignored`: the write still waits.
    - `approve saves through onWrite once`
    - `decline sends "The person declined"`
    - `abort stops the stream`
- [ ] **Step 2: Run** the tests and expect FAIL.
- [ ] **Step 3: Implement** `model.ts`, `tools.ts` and `adapter.ts`.
- [ ] **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Stream chat through the AI SDK with the shop tools and approval gate"`.

### Task 5: Attachments

**Files:**
- Create: `apps/web/src/ai/attachments.ts`
- Test: `apps/web/src/ai/attachments.test.ts`

**Interfaces:**
- Produces:
  - `attachmentAdapter(): CompositeAttachmentAdapter`, made of `SimpleImageAttachmentAdapter` (with a 5 MB check), `PdfAttachmentAdapter` (`accept = "application/pdf"`, 10 MB, returns a `{ type: "file", mimeType: "application/pdf", data, filename }` part), and `ShopTextAttachmentAdapter` (the listed extensions, 200 KB, wraps text as `<file name="…">…</file>`).
  - `toModelParts(parts): AI SDK content parts`, used by `adapter.ts`. An image becomes `{ type: "image" }` and a PDF becomes `{ type: "file", mediaType: "application/pdf" }`.
  - An oversize or unsupported file is refused with the message `"<name> is too large (limit <N> MB)"` or `"<name> can't be read here. Try a PDF, image or text file."`

- [ ] **Step 1: Write the failing tests.** One for each type at the limit and one byte over. A `.dxf` goes as text. A
  `.cvj` is refused, matching the current system prompt ("A .cvj file has no part list"). A PDF maps to a file part.
- [ ] **Step 2: Run** the tests and expect FAIL. **Step 3: Implement.** **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Attach photos, PDFs and cut lists to the chat"`.

### Task 6: Ask AI panel (UI, dictation, read-aloud) and wiring

**Files:**
- Create: `apps/web/src/ask/AskPanel.tsx`
- Delete: `apps/web/src/ask/AskClaude.tsx`. Its logic now lives in `ai/adapter.ts`.
- Modify: `apps/web/src/App.tsx`. Replace `<AskClaude …>` with `<AskPanel …>` using the same props, plus `scope` and `onConnect`. Sign-out also calls `clearConnection(scope)` and removes `cabinet-studio-ai-chat:${scope}`. Keep the existing removals.
- Modify: `apps/web/e2e/job.spec.ts`. Replace the "ask claude … keeps the key" test.

**Interfaces:**
- Consumes: Tasks 1, 4 and 5. `ApprovalCard` from `ui/ApprovalCard.tsx`.
- Produces: `AskPanel(props: AskPanelProps)`, where `AskPanelProps` is the old `AskClaudeProps` (projects, parts, materials, settings, locks, openJobId, onWrite, onClose) plus `scope: string` and `onConnect: () => void`. Wraps `AssistantRuntimeProvider` around `useLocalRuntime(createShopAdapter(...), { adapters: { attachments: attachmentAdapter(), speech: new WebSpeechSynthesisAdapter(), dictation } })`, where `dictation` is a `WebSpeechDictationAdapter` only if it's supported. If `LocalRuntime` doesn't accept `dictation` (check the installed version's types), render `ComposerPrimitive.Dictate` with the adapter driven directly and write the transcript with `composer.setText`. With no connection, the panel shows one line and a **Connect your AI** button (`onConnect`) instead of the composer. The pending tool call renders as `ApprovalCard` with `title = "Approve <plain command name>?"` and `detail` = the arguments in words.

- [ ] **Step 1: Write the failing e2e test** `ask ai streams, attaches and asks before a change`.
  `page.route("https://api.anthropic.com/**")` returns a canned streaming response that calls `parts.add`. Seed an
  Anthropic connection in `sessionStorage`. Open "Ask AI", attach `e2e/fixtures/cutlist.csv`, and send. Expect the
  approval card, click Approve, and expect the new part in the pieces list. A second test, `ask ai without a
  connection offers to connect`, expects a "Connect your AI" button and no message box.
- [ ] **Step 2: Run** `pnpm --filter @cabinet-studio/web e2e` and expect FAIL.
- [ ] **Step 3: Implement** `AskPanel.tsx` with the assistant-ui shadcn components (`npx shadcn@latest add` with the
  `@assistant-ui/thread` registry URL from the assistant-ui docs). Restyle them to our tokens in `ui/tokens.css`.
- [ ] **Step 4: Run** the e2e and unit tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Replace Ask Claude with a streaming Ask AI panel with files and voice"`.

### Task 7: "Use your Claude plan" handoff (CS2)

**Files:**
- Create: `apps/web/src/ai/handoff.ts`
- Test: `apps/web/src/ai/handoff.test.ts`

**Interfaces:**
- Consumes: `JobPart` from `@cabinet-studio/shop`.
- Produces:
  - `claudePlanPrompt(job: { name: string }, parts: JobPart[]): string`. Plain instructions, the pieces as
    `label | qty | length in | width in | grain | band long | band short` lines, and the instruction to end with one
    fenced block that starts with the line `CS2` followed by JSON `{"parts":[{label,qty,lengthIn,widthIn,grain,bandLong,bandShort}]}`.
  - `parseHandoff(text: string): { ok: true; parts: Omit<JobPart, "id">[] } | { ok: false; message: string }`.
    Finds the last fenced block that starts with `CS2` and validates it with zod. Rules: `qty` is an integer from 1 to
    500, sizes are greater than 0 and at most 120, and `bandLong`/`bandShort` are integers from 0 to 2. Unknown keys
    are refused, and so are more than 300 parts.

- [ ] **Step 1: Write the failing tests.** The prompt includes every part line. It parses a block surrounded by chat
  text. The last block wins. Refused cases each return the plain message: no block, invalid JSON, an unknown key,
  `qty: 0`, `bandLong: 3`, 301 parts, and a `"__proto__"` key.
- [ ] **Step 2: Run** the tests and expect FAIL. **Step 3: Implement.** **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Hand a job to Claude with your own plan and paste the answer back"`.

### Task 8: Connect your AI sheet

**Files:**
- Create: `apps/web/src/ai/ConnectSheet.tsx`
- Modify: `apps/web/src/App.tsx`. On load, if `isOpenRouterCallback(new URL(location.href))`, call `history.replaceState` to drop the `code` before `finishOpenRouterConnect`, then save the connection and open the sheet with the result.
- Test: `apps/web/e2e/connect.spec.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 3 and 7.
- Produces: `ConnectSheet(props: { scope: string; openJob?: { name: string; parts: JobPart[] }; onApplyParts: (parts: Omit<JobPart,"id">[]) => void; onClose: () => void })`, with three tabs.
  - **One click.** "Connect with OpenRouter" with an editable limit ($20) and expiry (30 days). After it returns:
    "Connected. You can change the limit on OpenRouter."
  - **Use my key.** A provider select, a key field, a "Remember on this device" checkbox (off), and "Check and save".
    The result line uses `validateKey`'s reason: "That key was refused", "That account has no credit left", "Couldn't
    reach <provider>. Check your connection." Then a model picker. **Disconnect** clears the connection.
  - **Use your Claude plan.** Steps 1 to 3: **Copy prompt** (`claudePlanPrompt`), "Open Claude" (link to
    `https://claude.ai/new`, plus a note for Claude Desktop and mobile), and **Paste Claude's answer**. The answer goes
    through `parseHandoff`, and the parts go to `onApplyParts`, which replaces the open job's pieces only after the person approves the existing `ApprovalCard`.

- [ ] **Step 1: Write the failing e2e tests.**
  - `own key is checked before saving`: route `api.anthropic.com/v1/models` to 401, then 200. Expect the error text,
    then "Connected".
  - `openrouter callback connects`: route `openrouter.ai/api/v1/auth/keys` to `{key:"sk-or-test"}`. Seed the pending
    entry and visit `/?connect=openrouter&code=abc&state=<s>`. Expect "Connected" and a URL without `code`.
  - `claude plan handoff asks before replacing pieces`: paste a valid CS2 answer, expect the approval card, approve,
    and see the pieces.
  - `key is gone after sign-out` (remote mode only, otherwise skip).
- [ ] **Step 2: Run** the e2e tests and expect FAIL. **Step 3: Implement.** **Step 4: Run** the tests and expect PASS.
- [ ] **Step 5: Commit** `git commit -m "Add Connect your AI: one click, own key, or your Claude plan"`.

### Task 9: Suggest a layout on the shared connection

**Files:**
- Modify: `apps/web/src/job/design.ts`. `suggestLayout(connection: Connection, brief: string, r: RunDesign)` uses `generateObject` with a zod schema: `count` is an integer from 1 to 24, `shelves` an integer from 0 to 12, plus `doors` (boolean) and `explanation` (string). Remove the `fetch` and the forced `tool_choice`.
- Modify: `apps/web/src/job/Designer.tsx`. Drop its key field. With no connection it shows "Connect your AI" (open the sheet).
- Modify: `apps/web/src/ask/model.ts`. Delete it. `MODEL` and `LAYOUT_MODEL` are replaced by `DEFAULT_MODEL`.
- Test: `apps/web/src/job/design.test.ts`

- [ ] **Step 1: Write the failing tests** with the mock model: valid output is returned, and out-of-range
  `count: 30` is rejected with "Claude suggested a layout outside the limits" so it never becomes cabinets.
- [ ] **Step 2: Run** the tests and expect FAIL. **Step 3: Implement.** **Step 4: Run** the tests and expect PASS, and the existing `apps/web/e2e/job.spec.ts` still passes.
- [ ] **Step 5: Commit** `git commit -m "Suggest layouts with the connected AI and structured output"`.

### Task 10: Content-Security-Policy

**Files:**
- Create: `apps/web/csp.ts`
- Modify: `apps/web/vite.config.ts`. Add a `transformIndexHtml` plugin that injects `<meta http-equiv="Content-Security-Policy" content="…">` in `build` only, so dev HMR keeps working.
- Test: `apps/web/csp.test.ts`, plus one e2e assertion in `connect.spec.ts`.

**Interfaces:**
- Produces: `buildCsp(backendUrl: string): string`. Directives:
  - `default-src 'self'`
  - `script-src 'self'`
  - `style-src 'self' 'unsafe-inline'`
  - `img-src 'self' data: blob:`
  - `connect-src 'self' <backend origin> https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://openrouter.ai`
  - `media-src 'self' blob:`
  - `worker-src 'self' blob:`
  - `object-src 'none'`
  - `base-uri 'none'`
  - `form-action 'self'`

- [ ] **Step 1: Write the failing tests.** Each directive is present. The backend origin is added without its path.
  An empty backend URL adds nothing. The e2e preview page has a CSP meta tag that contains `https://openrouter.ai`.
- [ ] **Step 2: Run** the tests and expect FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run** the full suite: `pnpm build && pnpm --filter @cabinet-studio/web e2e`. It must PASS, with no
  CSP violations in the Playwright console. Add a `page.on("console")` check in `connect.spec.ts` that fails on
  `Content-Security-Policy`.
- [ ] **Step 5: Commit** `git commit -m "Limit where the app can send data with a Content-Security-Policy"`.

---

## After Phase 1

- Phase 2 plan (AI gateway, Linked billing, shop-level connections) starts once the server runtime is chosen. See the
  open decisions in the spec.
- Phase 3 plan (remote MCP connector with OAuth) follows Phase 2.
