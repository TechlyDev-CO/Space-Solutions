import { test, expect, type Page } from "@playwright/test";

async function create(page: Page, mode: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByText("More options").click();
  await page.getByRole("button", { name: new RegExp("^" + mode) }).click();
  await page.getByLabel("Project name").fill("Window seat");
  await page.getByLabel("Client name").fill("Private contact");
  await page.getByRole("button", { name: "Create project" }).click();
}
async function work(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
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

test("stale tabs cannot revoke a replacement or reply to a different audience", async ({ page }) => {
  await create(page, "Share an existing design");
  await page
    .locator('input[name="image"]')
    .setInputFiles({ name: "Seat.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.getByRole("button", { name: "Save image" }).click();
  await page.getByRole("checkbox", { name: "Seat.png" }).check();
  await page.getByLabel(/Allow anyone/).check();
  await page.getByRole("button", { name: "Create feedback link" }).click();
  const link = page.locator('a[href*="?view="]');
  const old = await link.getAttribute("href");
  const guest = await page.context().newPage();
  await guest.goto(old!);
  await guest.getByLabel("Your name").fill("Visitor");
  await guest.getByLabel("Comment", { exact: true }).fill("One more shelf?");
  await guest.getByRole("button", { name: "Post comment" }).click();
  await expect(guest.getByText("One more shelf?")).toBeVisible();

  const stale = await page.context().newPage();
  await stale.goto("/");
  await stale.getByRole("button", { name: /Open Window seat/ }).click();
  await stale.getByRole("tab", { name: "Design" }).click();
  await expect(stale.getByText("One more shelf?")).toBeVisible();
  const inbox = await page.context().newPage();
  await inbox.goto("/");
  await inbox.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  await work(inbox);
  await expect(inbox.getByText("View discussion")).toBeVisible();

  await page.getByRole("button", { name: "Replace view link" }).click();
  await expect(link).not.toHaveAttribute("href", old!);
  const current = await link.getAttribute("href");
  await stale.getByRole("button", { name: "Revoke link" }).click();
  await expect(stale.getByRole("alert")).toContainText("link has changed");
  await inbox.getByText("View discussion").click();
  await expect(inbox.getByRole("alert")).toContainText("link has changed");
  await expect(inbox.getByLabel(/Reply to everyone/)).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByText(/view is unavailable/)).toBeVisible();
  await guest.goto(current!);
  await expect(guest.getByText(/No comments yet/)).toBeVisible();
});

test("assistant render and CAD requests follow their named project and CAD requires an image", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Open Sample kitchen/ }).click();
  await page.evaluate(async () => {
    const api = (
      window as unknown as { cabinetMCP: { call: (command: string, args: { jobId: string }) => Promise<unknown> } }
    ).cabinetMCP;
    await api.call("render.scene", { jobId: "builders-bath" });
    await api.call("cad.export", { jobId: "builders-bath" });
  });
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Tasks" }).click();
  await expect(page.getByText("No tasks yet")).toBeVisible();
  await work(page);
  await expect(page.getByText(/Sample shop \/ Bath/)).toHaveCount(2);
  const cad = page.getByRole("listitem").filter({ hasText: "Export CAD drawing" });
  await cad.getByRole("button", { name: "Start task" }).click();
  await cad.getByRole("button", { name: "Upload result" }).click();
  await expect(page.getByLabel("Project image")).toHaveJSProperty("required", true);
  await page
    .getByLabel("Project image")
    .setInputFiles({ name: "drawing.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.getByRole("button", { name: "Mark complete" }).click();
  await cad.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByRole("checkbox", { name: "Export CAD drawing" })).toBeVisible();
});
