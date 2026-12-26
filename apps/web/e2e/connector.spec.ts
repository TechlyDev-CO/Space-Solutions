import { test, expect, type Page } from "@playwright/test";

// The signed-in app against intercepted backend and server calls. Nothing here reaches a real provider or Claude.
test.use({ baseURL: "http://127.0.0.1:4175" });

async function signedIn(page: Page) {
  const jwt = ["{}", JSON.stringify({ sub: "owner", exp: Math.floor(Date.now() / 1000) + 3600 }), "test"]
    .map((text) => Buffer.from(text).toString("base64url"))
    .join(".");
  await page.route("**/auth/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/auth/token")
        ? { token: jwt }
        : {
            user: { id: "owner", name: "Owner", email: "user@example.test" },
            session: { id: "test", userId: "owner", expiresAt: new Date(Date.now() + 3600000).toISOString() },
          },
    }),
  );
  await page.route("**/rest/**", (route) => {
    const table = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const base = { id: 1, business_id: 1, settings: {}, locks: [] };
    const tables: Record<string, unknown> = {
      businesses: [{ ...base, name: "Shop", owner_id: "owner" }],
      clients: [{ ...base, name: "Customer" }],
      projects: [{ ...base, name: "Library", client_id: 1 }],
      memberships: [],
    };
    return route.fulfill({ json: tables[table] ?? [] });
  });
  return jwt;
}

test("Claude's connector asks the person, then returns to Claude", async ({ page }) => {
  const jwt = await signedIn(page);
  let answered: Record<string, unknown> | null = null;
  let bearer = "";
  await page.route("**/api/oauth/requests/**", (route) => {
    bearer = route.request().headers().authorization ?? "";
    return route.fulfill({ json: { client: "Claude", returnsTo: "claude.ai", scope: "shop:read shop:write", expired: false } });
  });
  await page.route("**/api/oauth/consent", (route) => {
    answered = route.request().postDataJSON();
    return route.fulfill({ json: { redirect: "https://claude.ai/api/mcp/auth_callback?code=c1&state=s1" } });
  });
  await page.route("https://claude.ai/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Back in Claude</p>" }));

  await page.goto("/?connector=6e7021cc-4f96-4211-9d26-d2cc6667be04");
  await expect(page.getByRole("heading", { name: "Connect Claude to Cabinet Studio" })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("Claude wants to use your shop.")).toBeVisible();
  await expect(page.getByText("claude.ai", { exact: true })).toBeVisible();
  expect(bearer).toBe(`Bearer ${jwt}`);
  await page.getByRole("checkbox", { name: "Let Claude suggest changes" }).check();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText("Back in Claude")).toBeVisible();
  expect(answered).toEqual({ request: "6e7021cc-4f96-4211-9d26-d2cc6667be04", shop: "1", write: true, approve: true });
});

async function openConnections(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Open Library/ })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Ask AI" }).click();
  await page.getByRole("complementary", { name: "Ask AI" }).getByRole("button", { name: "Connect your AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect your AI" });
  await expect(dialog.getByRole("tab")).toHaveText(["Connect to Claude", "Use my key"]);
  return dialog;
}

test("OpenRouter and provider keys share one tab", async ({ page }) => {
  await signedIn(page);
  const dialog = await openConnections(page);
  await dialog.getByRole("tab", { name: "Use my key" }).click();
  const panel = dialog.getByRole("tabpanel", { name: "Use my key" });
  await expect(panel.getByLabel("API key")).toBeVisible();
  await panel.getByText("$20 limit · Expires in 30 days").click();
  await panel.getByLabel("Spending limit (USD)").fill("15");
  await panel.getByLabel("Key expires after").selectOption("never");
  await page.route("https://openrouter.ai/auth?**", (route) => route.fulfill({ contentType: "text/html", body: "Sign in" }));
  await panel.getByRole("button", { name: "Connect with OpenRouter" }).click();
  await page.waitForURL("https://openrouter.ai/auth?**");
  const params = new URL(page.url()).searchParams;
  expect(params.get("limit")).toBe("15");
  expect(params.get("expiration")).toBe("never");
  expect(params.get("code_challenge_method")).toBe("S256");
});

test("connect to Claude: copy the shop prompt before creating a key", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signedIn(page);
  let created: Record<string, unknown> | null = null;
  let connectors: unknown[] = [];
  await page.route("**/api/keys", (route) => {
    created = route.request().postDataJSON();
    connectors = [
      {
        id: "g1",
        client: "Claude (key …wxyz)",
        shop: "Shop",
        shopId: 1,
        scope: "shop:read shop:write",
        createdAt: new Date().toISOString(),
        key: true,
        expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
    ];
    return route.fulfill({ status: 201, json: { id: "g1", key: "csk_test_key_wxyz" } });
  });
  await page.route("**/my_connectors*", (route) =>
    route.fulfill({ json: [...connectors, { id: "g2", shopId: 2, client: "Other shop", scope: "shop:read" }] }),
  );

  const dialog = await openConnections(page);
  const panel = dialog.getByRole("tabpanel", { name: "Connect to Claude" });
  await expect(panel.getByText("Nothing connected yet.")).toBeVisible();
  await expect(panel.getByText(/Claude connects to your whole shop/)).toBeVisible();
  await expect(panel.getByRole("heading")).toHaveText([
    "1. Copy the prompt into Claude",
    "2. Create an API key if asked",
    "Connected to Claude",
  ]);

  await panel.getByRole("button", { name: "Copy prompt" }).click();
  await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(created).toBeNull();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain("http://127.0.0.1:4175/mcp");
  expect(prompt).toContain("my whole shop (Shop)");
  expect(prompt).toContain('shopId matches "1"');
  expect(prompt).toContain("claude mcp add --transport http cabinet-studio");
  expect(prompt).not.toContain("csk_test_key_wxyz");
  expect(prompt).not.toContain("Library");

  await panel.getByRole("button", { name: "Create key" }).click();
  await expect(panel.getByLabel("Your new key")).toHaveValue("csk_test_key_wxyz");
  expect(created).toEqual({ shop: "1", name: "Claude", write: true });
  await panel.getByRole("button", { name: "Copy key" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("csk_test_key_wxyz");
  await expect(panel.getByText(/Claude \(key …wxyz\) · can suggest changes · until/)).toBeVisible();

  await panel.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByLabel("Your new key")).toHaveCount(0);
});

const existingGrant = { id: "g1", shopId: 1, client: "Claude desktop", scope: "shop:read" };

test("a key survives switching tabs and a late initial list cannot hide its removal control", async ({ page }) => {
  await signedIn(page);
  let releaseInitial!: () => void;
  const initial = new Promise<void>((resolve) => { releaseInitial = resolve; });
  let releaseKey!: () => void;
  const key = new Promise<void>((resolve) => { releaseKey = resolve; });
  let created = false;
  await page.route("**/my_connectors*", async (route) => {
    if (created) return route.fulfill({ json: [existingGrant] });
    await initial;
    return route.fulfill({ json: [] });
  });
  await page.route("**/api/keys", async (route) => {
    await key;
    created = true;
    return route.fulfill({ status: 201, json: { id: "g1", key: "csk_test_only" } });
  });
  const firstRequest = page.waitForRequest("**/my_connectors*");
  const dialog = await openConnections(page);
  const pending = await firstRequest;
  await dialog.getByRole("button", { name: "Create key" }).click();
  await dialog.getByRole("tab", { name: "Use my key" }).click();
  releaseKey();
  await expect(dialog.getByLabel("Your new key")).toHaveValue("csk_test_only");
  await dialog.getByRole("tab", { name: "Connect to Claude" }).click();
  await expect(dialog.getByLabel("Your new key")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeVisible();
  releaseInitial();
  await (await pending.response())?.finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog.getByLabel("Your new key")).toHaveCount(0);
});

test("connector list failures allow retry and keep other keys removable", async ({ page }) => {
  await signedIn(page);
  let failing = true;
  await page.route("**/my_connectors*", (route) => failing
    ? route.fulfill({ status: 403, json: { message: "Unavailable" } })
    : route.fulfill({ json: [existingGrant, { ...existingGrant, client: "Claude laptop", id: "g2" }] }));
  await page.route("**/revoke_connector*", (route) => {
    failing = true;
    return route.fulfill({ json: true });
  });
  const dialog = await openConnections(page);
  await expect(dialog.getByRole("alert")).toContainText("couldn't be loaded");
  await expect(dialog.getByText("Nothing connected yet.")).toHaveCount(0);
  failing = false;
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(dialog.getByRole("button", { name: "Remove" })).toHaveCount(2);
  await dialog.getByRole("button", { name: "Remove" }).first().click();
  await expect(dialog.getByRole("alert")).toContainText("couldn't be loaded");
  await expect(dialog.getByText(/Claude laptop/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove" })).toHaveCount(1);
});

test("Team lets managers inspect, replace and remove an existing shared key", async ({ page }) => {
  await signedIn(page);
  let deleted = false;
  let connection = { provider: "anthropic", label: "Anthropic", last4: "wxyz", model: "test-model", monthlyLimit: 80 };
  await page.route("**/api/ai/shops/1/connection", (route) => {
    const request = route.request();
    if (request.method() === "DELETE") deleted = true;
    if (request.method() === "PUT") {
      const body = request.postDataJSON();
      connection = { ...connection, last4: body.key.slice(-4), monthlyLimit: body.monthlyLimit };
    }
    return route.fulfill({ json: { member: true, manager: true, connection: deleted ? null : connection, usage: { requests: 4 } } });
  });
  await page.route("**/api/ai/shops/1/audit", (route) =>
    route.fulfill({ json: [{ at: new Date().toISOString(), who: "Owner", kind: "chat" }] }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Open Library/ })).toBeVisible({ timeout: 15000 });
  if ((page.viewportSize()?.width ?? 0) < 780) await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Materials & rates" }).click();
  await page.getByRole("tab", { name: "Team" }).click();
  const panel = page.getByRole("region", { name: "Shared AI" });
  await expect(panel.getByRole("status")).toContainText("4 of 80");
  await panel.getByRole("button", { name: "Show history" }).click();
  await expect(panel.getByText(/Owner · used the AI/)).toBeVisible();
  await panel.getByText("Replace shared key or update the limit").click();
  await panel.getByLabel("Provider API key").fill("sk-test-abcd");
  await panel.getByLabel("Monthly limit").fill("90");
  await panel.getByRole("button", { name: "Check and save for the shop" }).click();
  await expect(panel.getByRole("status")).toContainText("abcd · 4 of 90");
  await panel.getByRole("button", { name: "Remove shared key" }).click();
  expect(deleted).toBe(false);
  await panel.getByRole("button", { name: "Confirm removal for everyone" }).click();
  await expect(page.getByText("Shared AI access removed for everyone in this shop.")).toBeVisible();
  expect(deleted).toBe(true);
});

test("the hosted OpenRouter shortcut opens the provider controls", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "AI providers" }).click();
  await page.getByRole("button", { name: "Connect with OpenRouter" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect your AI" });
  await expect(dialog.getByRole("tab", { name: "Use my key" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("button", { name: "Connect with OpenRouter" })).toBeVisible();
});

test("a rejected installation completion stays in Install until acknowledged", async ({ page }) => {
  await signedIn(page);
  let reject = true;
  await page.route("**/rest/**", async route => {
    const table = new URL(route.request().url()).pathname.split("/").at(-1);
    if (table === "save_cabinet_parts") {
      return reject ? route.fulfill({ status: 409, json: { code: "P4091" } }) : route.fulfill({ json: 1 });
    }
    if (table !== "projects") return route.fallback();
    const site = { checked: ["pack", "studs", "base", "upper", "scribe", "reveal"] };
    return route.fulfill({ json: [{ id: 1, client_id: 1, business_id: 1, name: "Library", settings: {}, locks: [], job_details: {
      site, pieces: {}, hardware: [], sheetPick: {}, customSheets: {},
    } }] });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Site checklist" }).click();
  await page.getByRole("button", { name: "Mark install complete" }).click();
  await expect(page.getByText(/Installation changed in another session/)).toBeVisible();
  await expect(page.getByText(/Completion has not been saved/)).toBeVisible();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: /Projects/ }).click();
  await expect(page.locator(".gallery-card [data-stage]")).toHaveAttribute("data-stage", "install");
  await expect(page.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  reject = false;
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.locator(".gallery-card [data-stage]")).toHaveAttribute("data-stage", "done");
});
