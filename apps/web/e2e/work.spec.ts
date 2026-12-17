import { test, expect, type Page } from "@playwright/test";

async function create(page: Page, mode: string) {
  await page.goto("/");
  await page.getByRole("button", { name: mode }).click();
  await page.getByLabel("Project name").fill("Window seat");
  await page.getByLabel("Client name").fill("Private contact");
  await page.getByRole("button", { name: "Create project" }).click();
}
async function work(page: Page) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Work", exact: true }).click();
}

test("installation tasks can start before a cut list and move between project and team", async ({ page }) => {
  await create(page, "Plan team work");
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByLabel("Type of work").selectOption("install");
  await page.getByLabel("Task title").fill("Check the wall");
  await page.getByLabel("Instructions").fill("Confirm the sill height");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.getByRole("button", { name: "Start task" }).click();
  await expect(page.getByText("Started by you")).toBeVisible();
  await page.reload();
  await work(page);
  await expect(page.getByText("Confirm the sill height")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Release" }).click();
  await page.getByRole("button", { name: "Start task" }).click();
  await page.getByRole("button", { name: "Complete task" }).click();
  await page.getByLabel("Completion note").fill("Sill is 22 inches above floor");
  await page.getByRole("button", { name: "Mark complete" }).click();
  await page.getByRole("button", { name: /Completed/ }).click();
  await expect(page.getByText("Sill is 22 inches above floor")).toBeVisible();
});
test("feedback on an exported image reaches the team and ends when the link is revoked", async ({ page }) => {
  await create(page, "Share an existing design");
  await page
    .locator('input[name="image"]')
    .setInputFiles({ name: "Bench.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.getByRole("button", { name: "Save image" }).click();
  await page.getByRole("checkbox", { name: "Bench.png" }).check();
  await page.getByLabel(/Allow anyone/).check();
  await page.getByRole("button", { name: "Create feedback link" }).click();
  const url = await page.locator('a[href*="?view="]').getAttribute("href");
  const guest = await page.context().newPage();
  await guest.goto(url!);
  await expect(guest.getByRole("img", { name: "Bench.png" })).toBeVisible();
  await expect(guest.getByText(/Private contact|markup|labor/i)).toHaveCount(0);
  await guest.getByLabel("Your name").fill("Visitor");
  await guest.getByLabel("Comment", { exact: true }).fill("Could we use oak?");
  await guest.getByRole("button", { name: "Post comment" }).click();
  await expect(guest.getByText("Could we use oak?")).toBeVisible();
  await work(page);
  await page.getByText("View discussion").click();
  await expect(page.getByText("Could we use oak?")).toBeVisible();
  await page.getByLabel(/Reply to everyone/).fill("Yes, I’ll send a new preview.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText(/Yes, I’ll/)).toBeVisible();
  await guest.getByRole("button", { name: "Refresh messages" }).click();
  await expect(guest.getByText(/Yes, I’ll/)).toBeVisible();
  await page.getByRole("button", { name: "Revoke link" }).click();
  await expect(page.locator('a[href*="?view="]')).toHaveCount(0);
  await guest.getByLabel("Your name").fill("Visitor");
  await guest.getByLabel("Comment", { exact: true }).fill("Old link");
  await guest.getByRole("button", { name: "Post comment" }).click();
  await expect(guest.getByRole("alert")).toBeVisible();
  await guest.close();
});
