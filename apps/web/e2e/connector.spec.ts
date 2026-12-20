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

test("an owner connects one AI for the whole shop", async ({ page }) => {
  await signedIn(page);
  let saved: Record<string, unknown> | null = null;
  const context = (connection: unknown) => ({ member: true, manager: true, connection, usage: { month: "2026-12", requests: 3 } });
  await page.route("**/api/ai/shops/1/connection", (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      return route.fulfill({
        json: context({ provider: "anthropic", model: "claude-sonnet-5-5", label: "Anthropic", last4: "abcd", monthlyLimit: 200 }),
      });
    }
    return route.fulfill({ json: context(null) });
  });
  await page.route("**/my_connectors*", (route) => route.fulfill({ json: [] }));

  await page.goto("/");
  await expect(page.getByRole("button", { name: /Open Library/ })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Ask AI" }).click();
  await page.getByRole("complementary", { name: "Ask AI" }).getByRole("button", { name: "Connect your AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect your AI" });
  await dialog.getByRole("tab", { name: "For the whole shop" }).click();
  const panel = dialog.getByRole("tabpanel", { name: "For the whole shop" });
  await expect(panel.getByText("This shop has no AI connected yet.")).toBeVisible();
  await panel.getByLabel("API key").fill("sk-ant-test-abcd");
  await panel.getByLabel("Monthly limit (requests)").fill("200");
  await panel.getByRole("button", { name: "Check and save for the shop" }).click();
  await expect(panel.getByText("Saved. Everyone in the shop can use it.")).toBeVisible();
  expect(saved).toMatchObject({ provider: "anthropic", key: "sk-ant-test-abcd", monthlyLimit: 200 });
  await panel.getByRole("button", { name: "Use the shop's AI" }).click();
  await expect(page.getByRole("complementary", { name: "Ask AI" }).getByRole("button", { name: /Shop AI/ })).toBeVisible();
});

test("connect to Claude: create a key once and copy one prompt", async ({ page, context }) => {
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
  await page.route("**/my_connectors*", (route) => route.fulfill({ json: connectors }));

  await page.goto("/");
  await expect(page.getByRole("button", { name: /Open Library/ })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Ask AI" }).click();
  await page.getByRole("complementary", { name: "Ask AI" }).getByRole("button", { name: "Connect your AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect your AI" });
  // Signed in, Connect to Claude is the first tab and open.
  await expect(dialog.getByRole("tab").first()).toHaveText("Connect to Claude");
  const panel = dialog.getByRole("tabpanel", { name: "Connect to Claude" });
  await expect(panel.getByText("Nothing connected yet.")).toBeVisible();

  await panel.getByRole("button", { name: "Create key" }).click();
  await expect(panel.getByLabel("Your new key")).toHaveValue("csk_test_key_wxyz");
  expect(created).toEqual({ shop: "1", name: "Claude", write: true });
  await panel.getByRole("button", { name: "Copy key" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("csk_test_key_wxyz");
  await expect(panel.getByText(/Claude \(key …wxyz\) · can suggest changes · until/)).toBeVisible();

  await panel.getByRole("button", { name: "Copy prompt" }).click();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain("http://127.0.0.1:4175/mcp");
  expect(prompt).toContain("Ask me for my Cabinet Studio API key");
  expect(prompt).toContain("claude mcp add --transport http cabinet-studio");
  expect(prompt).not.toContain("csk_test_key_wxyz");
  expect(prompt).not.toContain("Library");

  await panel.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByLabel("Your new key")).toHaveCount(0);
});
