import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function scene(page: Page) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export for Cabinet Studio Desktop" }).click();
  return JSON.parse(await readFile(await (await downloaded).path(), "utf8"));
}

test("open a mapped CUT job and compare cabinet cost with the client PDF", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("link", { name: "Explore examples" }).click();
  await expect(page.locator('main a[href^="?examples="]')).toHaveCount(7);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: /Import a Cabinet Vision job/ }).click();
  await expect(page.getByRole("heading", { name: "14 panels" })).toBeVisible();
  await expect(page.getByText(/4 × Soft-close hinge/)).toBeVisible();
  await expect(page.getByText(/2 × Bar pull/)).toBeVisible();
  await page.getByRole("button", { name: /See the cutting plan/ }).click();
  await expect(page.getByRole("tab", { name: /White · 2 sheets/ })).toBeVisible();
  await page.getByRole("tab", { name: /Maple · 1 sheet/ }).click();
  await page.getByRole("button", { name: /Review costs/ }).click();
  await expect(page.getByRole("button", { name: "Review with AI" })).toHaveCount(0);
  const summary = page.getByRole("region", { name: "Pricing summary" });
  await expect(summary).toContainText(/Cabinet cost\s*\$276\.59/);
  await page.getByRole("button", { name: "Quote", exact: true }).click();
  await expect(page.getByText("Total: $509.57")).toBeVisible();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Quote PDF" }).click();
  expect((await pdf).suggestedFilename()).toBe("utility-room-example-quote.pdf");
  await page.goto("/?examples=quote");
  await expect(page.getByRole("region", { name: "Pricing summary" })).toContainText(/Cabinet cost\s*\$276\.59/);
});

test("play the saw sequence and compare the CNC layout", async ({ page }) => {
  await page.goto("/?examples=cut");
  await expect(page.getByText("18 pieces", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "One sheet" }).click();
  await page.getByRole("button", { name: "Next cut" }).click();
  await expect(page.getByRole("status")).toContainText("Cut 1 of 4");
  await page.getByLabel("Sheet number").selectOption("3");
  await expect(page.getByRole("status")).toContainText("14 cuts ready");
  await page.getByLabel("Cutting method").selectOption("cnc");
  await page.getByRole("button", { name: "One sheet" }).click();
  await expect(page.getByText(/CNC part order/)).toBeVisible();
});

test("edit the prepared design and export a matching scene without changing the original", async ({ page }) => {
  await page.goto("/?examples=design");
  await expect(page.getByRole("button", { name: "Connect your AI" })).toHaveCount(0);
  await page.getByLabel("Shelves per cabinet").fill("3");
  await page.getByRole("button", { name: "Preview my layout" }).click();
  await page.getByRole("button", { name: "Replace generated pieces with 24 pieces" }).click();
  await page.getByRole("button", { name: "Present", exact: true }).click();
  expect((await scene(page)).panels).toHaveLength(24);
  await page.goto("/?examples=render");
  const original = await scene(page);
  expect(original.units).toBe("in");
  expect(original.panels).toHaveLength(27);
  const drawing = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CAD elevation" }).click();
  const dxf = await readFile(await (await drawing).path(), "utf8");
  expect(dxf.split("\r\nLINE\r\n")).toHaveLength(97);
});

test("hosted practice tasks and discussion stay out of real workspaces", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/\/(auth|rest|functions)\/|anthropic\.com/.test(r.url())) requests.push(r.url());
  });
  await page.goto("http://127.0.0.1:4175/?examples=team");
  await page.evaluate(() => localStorage.setItem("cabinet-studio-sample-work", "[]"));
  const task = page.getByRole("listitem").filter({ hasText: "Record the installation check" });
  await task.getByRole("button", { name: "Start task" }).click();
  await task.getByRole("button", { name: "Complete task" }).click();
  await page.getByLabel("Completion note").fill("All three bays fit.");
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(task).toContainText("All three bays fit.");
  expect(await page.evaluate(() => localStorage.getItem("cabinet-studio-sample-work"))).toBe("[]");
  await page.reload();
  await expect(task.getByRole("button", { name: "Start task" })).toBeVisible();
  await page.getByRole("link", { name: /All examples/ }).click();
  await page.getByRole("link", { name: /Open client example/ }).click();
  await page.getByLabel("Your name").fill("Reader");
  const comment = page.getByLabel("Comment", { exact: true });
  const post = page.getByRole("button", { name: "Post comment" });
  await comment.fill("   ");
  await post.click();
  await expect(page.getByRole("alert")).toHaveText("Complete all fields before sending.");
  await comment.fill("Can you show taller shelves?");
  await post.click();
  await expect(page.getByText("Can you show taller shelves?")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Team reply" }).click();
  await expect(page.getByText("Can you show taller shelves?")).toBeVisible();
  await page.getByLabel(/Reply to everyone/).fill("We can try three shelves per bay.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("We can try three shelves per bay.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByText("Can you show taller shelves?")).toHaveCount(0);
  expect(requests).toEqual([]);
});
