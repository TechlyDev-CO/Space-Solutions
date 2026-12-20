import { expect, test, type Page } from "@playwright/test";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

async function openConnectSheet(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Next up/ }).click();
  await page.getByRole("button", { name: "Ask AI" }).click();
  await page.getByRole("complementary", { name: "Ask AI" }).getByRole("button", { name: "Connect your AI" }).click();
  await expect(page.getByRole("dialog", { name: "Connect your AI" })).toBeVisible();
}

test("own key is checked before saving", async ({ page }) => {
  let checks = 0;
  await page.route("https://api.anthropic.com/v1/models", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    checks += 1;
    if (checks === 1) {
      await route.fulfill({ status: 401, headers: cors, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({ data: [{ id: "claude-opus-5-5" }] }),
    });
  });

  await openConnectSheet(page);
  await page.getByRole("tab", { name: "Use my key" }).click();
  await page.getByLabel("API key").fill("sk-ant-bad");
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.getByRole("alert")).toContainText("refused");
  await expect(page.getByRole("alert")).toContainText("That key was refused. Check that you copied all of it.");

  await page.getByLabel("API key").fill("sk-ant-good");
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Connected" })).toBeVisible();
  await expect(page.getByText("Connected: Anthropic (Claude) · claude-opus-5-5")).toBeVisible();

  const session = await page.evaluate(() => sessionStorage.getItem("cabinet-studio-ai:local"));
  const local = await page.evaluate(() => localStorage.getItem("cabinet-studio-ai:local"));
  expect(session).toBeTruthy();
  expect(local).toBeNull();
});

test("openrouter callback connects", async ({ page }) => {
  await page.addInitScript(() => {
    const seeded = "cabinet-studio-e2e-openrouter-seeded";
    if (sessionStorage.getItem(seeded)) return;
    sessionStorage.setItem(seeded, "1");
    if (!sessionStorage.getItem("cabinet-studio-openrouter-pkce")) {
      sessionStorage.setItem(
        "cabinet-studio-openrouter-pkce",
        JSON.stringify({ verifier: "v1", state: "s1" }),
      );
    }
  });

  let posted: { code?: string; code_verifier?: string } | undefined;
  await page.route("https://openrouter.ai/api/v1/auth/keys", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    posted = route.request().postDataJSON() as { code?: string; code_verifier?: string };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({ key: "sk-or-test" }),
    });
  });

  await page.goto("/?connect=openrouter&code=abc&state=s1");
  const dialog = page.getByRole("dialog", { name: "Connect your AI" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Connected. You can change the limit on OpenRouter.")).toBeVisible();
  expect(posted?.code).toBe("abc");
  expect(posted?.code_verifier).toBe("v1");
  expect(page.url()).not.toContain("code=");
  const stored = await page.evaluate(() => sessionStorage.getItem("cabinet-studio-ai:local"));
  expect(stored).toContain("sk-or-test");
});

test("openrouter callback in a new tab asks to start again", async ({ page }) => {
  await page.goto("/?connect=openrouter&code=abc&state=s1");
  await expect(page.getByText("Start the connection again")).toBeVisible();
});

test("claude plan handoff asks before replacing pieces", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openConnectSheet(page);
  await page.getByRole("tab", { name: "Use your Claude plan" }).click();
  await page.getByLabel("Claude's answer").fill(
    [
      "Here is the updated list.",
      "",
      "```",
      "CS2",
      '{"parts":[{"label":"Side","qty":2,"lengthIn":30,"widthIn":12,"grain":true,"bandLong":1,"bandShort":0}]}',
      "```",
    ].join("\n"),
  );
  await page.getByRole("button", { name: "Read answer" }).click();
  const card = page.getByRole("article", { name: /Replace the pieces in/ });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("dialog", { name: "Connect your AI" }).getByRole("button", { name: "Close" }).click();
  const ask = page.getByRole("complementary", { name: "Ask AI" });
  if (await ask.isVisible()) await ask.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Next: Pieces" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Side" })).toBeVisible();
});

test("the page sets a content security policy", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await openConnectSheet(page);
  expect(errors.filter((text) => text.includes("Content Security Policy"))).toEqual([]);
  const hasMeta = await page.evaluate(
    () => document.querySelector('meta[http-equiv="Content-Security-Policy"]') !== null,
  );
  expect(hasMeta).toBe(true);
});
