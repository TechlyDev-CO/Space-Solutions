import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

function nav(page: Page, name: RegExp) {
  return page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name });
}

test("a fresh job has no cut guide and quantity changes immediately repack the sheets", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("button", { name: /^Enter pieces manually/ }).click();
  await page.getByLabel("Project name").fill("Media wall");
  await page.getByLabel("Client name").fill("Workshop");
  await page.getByRole("button", { name: "Create project" }).click();
  const cut = page.getByRole("tab", { name: "Cut list" });
  const pieces = page.getByRole("tab", { name: "Pieces" });
  const empty = page.getByText("Add pieces to see a cut list.");
  await cut.click();
  await expect(empty).toBeVisible();
  await expect(page.getByRole("button", { name: /Open cut guide|Play CNC preview|Download DXF/ })).toHaveCount(0);
  await pieces.click();
  await page.getByRole("button", { name: "Type them" }).click();
  await page.getByPlaceholder("6 shelves 14 x 36").fill("1 shelf 30 x 80");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await cut.click();
  // One sheet needs no overview: its layout is already on the page.
  await expect(page.getByRole("heading", { name: "Sheet 1 of 1" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Sheet view" })).toHaveCount(0);
  await pieces.click();
  await page.getByRole("button", { name: /Increase quantity of shelf/i }).click();
  await cut.click();
  const cards = page.getByRole("list", { name: "All sheets" }).getByRole("button");
  await expect(cards).toHaveCount(2);
  await cards.nth(1).click();
  await expect(page.getByLabel("Sheet number")).toHaveValue("1");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download DXF" }).click();
  expect(await readFile(await (await download).path(), "utf8")).toContain("ENTITIES");
  await pieces.click();
  const increase = page.getByRole("button", { name: /Increase quantity of shelf/i });
  for (let i = 0; i < 4; i++) await increase.click();
  await cut.click();
  await expect(cards).toHaveCount(6);
  await cards.nth(5).click();
  await expect(page.getByRole("heading", { name: "Sheet 6 of 6" })).toBeVisible();
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toContainText(/0\/\d+ cut/);

  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await guide.locator("#sheets").click();
  await expect(guide.locator(".sheetgrid article")).toHaveCount(6);
  await guide.getByRole("button", { name: "Open sheet 6" }).click();
  await expect(guide.getByLabel("Choose sheet")).toHaveValue("5");
  await expect(guide.locator("#status")).toContainText("0 of");
  await page.getByText("Back to cut list", { exact: false }).click();
  await pieces.click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await cut.click();
  await expect(empty).toBeVisible();
  await expect(page.getByRole("button", { name: /Open cut guide|Play CNC preview|Download DXF/ })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /Open Media wall/ }).click();
  await cut.click();
  await expect(empty).toBeVisible();
});

test("install punch items gate completion and stay with the selected project", async ({ page }) => {
  await page.goto("/");
  await nav(page, /Install/).click();
  await page.getByLabel("Lead technician").fill("Ada");
  await page.getByLabel("Add site note").fill("Adjust left hinge");
  await page.getByRole("button", { name: "Log", exact: true }).click();
  const checks = page.locator(".install-layout").getByRole("checkbox");
  await expect(checks).toHaveCount(7);
  for (let i = 0; i < 6; i++) await checks.nth(i).check();
  const complete = page.getByRole("button", { name: "Mark install complete" });
  await expect(complete).toBeDisabled();
  await page.getByRole("checkbox", { name: /Adjust left hinge/ }).check();
  await complete.click();
  await page.reload();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Site checklist" }).click();
  await expect(page.getByLabel("Lead technician")).toHaveValue("Ada");
  await page.getByRole("button", { name: "Reopen install" }).click();
  await expect(complete).toBeEnabled();
});

test("company rates inherit into a job and can be overridden and reset", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  const settings = page.getByRole("button", { name: "Materials & rates" });
  if (!(await settings.isVisible())) await page.getByRole("button", { name: "Menu" }).click();
  await settings.click();
  await page.getByRole("tab", { name: "Prices", exact: true }).click();
  const markup = page.getByLabel(/Markup on cost/);
  const save = page.getByRole("button", { name: "Save changes" }).first();
  await markup.fill("18");
  await save.click();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(markup).toHaveValue("18");
  await markup.fill("35");
  await save.click();
  await page.getByRole("button", { name: "Client", exact: true }).click();
  await expect(markup).toHaveValue("18");
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(markup).toHaveValue("35");
  await page.getByRole("button", { name: "Reset to client" }).click();
  await save.click();
  await expect(markup).toHaveValue("18");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a local model can review the current estimate and a changed estimate drops the review", async ({ page }) => {
  await page.route("http://localhost:11434/api/tags", (route) =>
    route.fulfill({ json: { models: [{ name: "shop-model" }] } }),
  );
  await page.route("http://localhost:11434/v1/chat/completions", async (route) => {
    const data = route.request().postDataJSON();
    expect(data.model).toBe("shop-model");
    expect(data.messages.at(-1).content).toContain("sheets");
    await route.fulfill({
      json: {
        id: "review",
        object: "chat.completion",
        created: 1,
        model: "shop-model",
        choices: [
          { index: 0, finish_reason: "stop", message: { role: "assistant", content: "Check the cutting rate." } },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "AI providers" }).click();
  await page.getByRole("radio", { name: /Ollama/ }).check();
  await page.getByRole("button", { name: "Check Ollama and save" }).click();
  await expect(page.getByText(/is ready\./)).toBeVisible();
  await page.getByRole("combobox", { name: /Review estimate/ }).selectOption({ index: 1 });
  await nav(page, /Projects/).click();
  await page.getByRole("button", { name: "Open project", exact: true }).click();
  await page.getByRole("tab", { name: "Cost & Joist" }).click();
  await page.getByRole("button", { name: "Review with AI" }).click();
  await expect(page.getByText("Check the cutting rate.")).toBeVisible();
  await page.getByLabel("Labor ($/hour)").fill("42");
  await page.getByLabel("Labor ($/hour)").blur();
  await expect(page.getByText("Check the cutting rate.")).toHaveCount(0);
});

test("split view follows the tour and exports both CAD scripts from the same layout", async ({ page }) => {
  await page.goto("/?examples=render");
  await page.getByRole("button", { name: "Split view" }).click();
  await page.getByRole("button", { name: "Next stop" }).click();
  await expect(page.locator(".vw-progress")).toContainText("Stop 2");
  await expect(page.locator("[data-camera-marker]").first()).toHaveAttribute("visibility", "visible");
  for (const [label, ext] of [
    ["FreeCAD macro", ".FCMacro"],
    ["Blender script", ".py"],
  ]) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: label }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(new RegExp(ext + "$"));
    const data = await readFile(await file.path(), "utf8");
    expect(JSON.parse(data.split("\n")[1].slice(8))).toHaveLength(27);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("removing a remembered default stays removed in another open provider screen", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem(
      "cabinet-studio-ai:local",
      JSON.stringify({
        provider: "openai",
        key: "test-only-remembered",
        model: "gpt-5",
        label: "Test default",
        remember: true,
      }),
    ),
  );
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto("/");
    await tab.getByRole("button", { name: "Menu" }).click();
    await tab.getByRole("button", { name: "AI providers" }).click();
    await expect(tab.getByRole("heading", { name: "Test default" })).toBeVisible();
  }
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(other.getByRole("heading", { name: "Test default" })).toHaveCount(0);
  await other.reload();
  expect(
    await other.evaluate(() =>
      ["cabinet-studio-ai:local", "cabinet-studio-ai-providers:local"].map((k) => localStorage.getItem(k)),
    ),
  ).toEqual([null, null]);
  await other.close();
});

test("pressing Enter in the piece quantity resets the visible value", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open project", exact: true }).click();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add piece", exact: true }) });
  await form.getByRole("textbox", { name: /^Length/ }).fill("22");
  await form.getByRole("textbox", { name: /^Width/ }).fill("14");
  const qty = form.getByRole("textbox", { name: "Quantity", exact: true });
  await qty.fill("7");
  await qty.press("Enter");
  await expect(qty).toHaveValue("1");
});

test("an empty Ollama recheck removes unavailable chat models", async ({ page }) => {
  let installed = true;
  await page.route("http://localhost:11434/api/tags", (route) =>
    route.fulfill({ json: { models: installed ? [{ name: "workshop" }] : [] } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "AI providers" }).click();
  await page.getByRole("radio", { name: /Ollama/ }).check();
  await page.getByRole("button", { name: "Check Ollama and save" }).click();
  const card = page.getByRole("listitem", { name: /Ollama/ }).filter({ has: page.getByRole("heading") });
  await expect(card.getByRole("combobox")).toHaveValue("workshop");
  installed = false;
  await card.getByRole("button", { name: "Test connection" }).click();
  await expect(card.getByRole("alert")).toContainText("No local chat models installed");
  await expect(card.getByRole("combobox")).toBeDisabled();
  await expect(card.locator('option[value="workshop"]')).toHaveCount(0);
});

test("losing a chat route in another tab pauses chat until a recipient is selected", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const cloud = { provider: "openai", key: "test-key", model: "test", label: "Cloud default", remember: true };
    const local = { provider: "ollama", baseUrl: "http://localhost:11434", key: "", model: "local", label: "Local model", remember: true };
    localStorage.setItem("cabinet-studio-ai:local", JSON.stringify(cloud));
    localStorage.setItem("cabinet-studio-ai-providers:local", JSON.stringify([
      { id: "cloud", connection: cloud, models: [] }, { id: "local", connection: local, models: ["local"] },
    ]));
    localStorage.setItem("cabinet-studio-ai-routes:local", JSON.stringify({ ask: "local" }));
  });
  await page.reload();
  const ask = page.getByRole("button", { name: "Ask AI", exact: true });
  await ask.click();
  const panel = page.getByRole("complementary", { name: "Ask AI" });
  await panel.getByRole("button", { name: "Local model" }).click();
  const route = page.getByRole("combobox", { name: /Ask AI chat/ });
  await expect(route).toHaveValue("local");
  await ask.click();
  await panel.getByLabel("Message").fill("Private local draft");
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Menu" }).click();
  await other.getByRole("button", { name: "AI providers" }).click();
  const card = other.getByRole("listitem", { name: "Local model" });
  await card.getByRole("button", { name: "Remove", exact: true }).click();
  await card.getByRole("button", { name: "Confirm remove" }).click();
  await panel.getByRole("button", { name: "Choose a chat provider" }).click();
  await expect(page.getByText(/This task is paused/)).toBeVisible();
  await route.selectOption("");
  await ask.click();
  await expect(panel.getByRole("button", { name: "Cloud default" })).toBeVisible();
  await expect(panel.getByLabel("Message")).toHaveValue("");
  await other.close();
});
