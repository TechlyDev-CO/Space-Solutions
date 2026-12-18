import { expect, test } from "@playwright/test";

test("design lists repeated pictures once", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Next up/ }).click();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByRole("heading", { name: "Design" })).toBeVisible();
  await page.getByRole("button", { name: "New picture" }).click();
  await page.getByRole("button", { name: "New picture" }).click();
  await expect(page.getByText("Waiting")).toBeVisible();
  await expect(page.getByText("2 pictures")).toBeVisible();
  await expect(page.getByText("shop PC")).toHaveCount(0);
  for (const name of ["First", "Second"]) {
    await page.locator('input[name="image"]').setInputFiles({
      name: name+".png", mimeType:"image/png", buffer:await page.screenshot()
    });
    await page.getByRole("button",{name:"Save image"}).click();
    await expect(page.getByRole("article").getByText(name+".png",{exact:true})).toBeVisible();
  }
  await expect(page.getByText("2 ready")).toBeVisible();
  await expect(page.getByText("Waiting")).toHaveCount(0);
});

test("the sample kitchen job has parts, a cut list, a price, and pictures", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Next up/ }).click();
  await expect(page.getByRole("heading", { name: "Sample kitchen" })).toBeVisible();
  await page.getByRole("button", { name: "Next: Pieces" }).click();
  const side = page.getByRole("listitem").filter({ hasText: "B1-Side-L" });
  await expect(side).toContainText("30 1/2 in × 23 1/4 in");
  await page.getByRole("button", { name: "Next: Cut list" }).click();
  await expect(page.getByRole("heading", { name: "Cut list" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Melamine 3\/4, White/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Melamine 3\/4, Maple/ })).toBeVisible();
  await page.getByRole("button", { name: "Next: Price" }).click();
  await expect(page.getByRole("heading", { name: "Price" })).toBeVisible();
  await expect(page.getByText("Make it")).toBeVisible();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();
});

test("a cabinet job accepts a typed piece", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Next up/ }).click();
  await expect(page.getByText("Quote name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Simple" })).toBeVisible();
  const next = page.getByRole("button", { name: "Next: Pieces" });
  await expect(next).toBeVisible();
  await next.click();
  await page.getByRole("button", { name: "Type them" }).click();
  await page.getByPlaceholder("6 shelves 14 x 36").fill("6 shelves 14 x 36");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("shelves", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Excel view" }).click();
  await expect(page.getByRole("heading", { name: "HORIZONTALS" })).toBeVisible();
  await page.getByRole("textbox", { name: "Depth" }).first().fill("14");
  await page.getByRole("textbox", { name: "Width" }).first().fill("36");
  await page.getByRole("textbox", { name: "Adjustable (Standard)" }).first().fill("4");
  await page.getByRole("heading", { name: "HORIZONTALS" }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByText("Adjustable (Standard)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next: Cut list" })).toBeVisible();
});

test("ask claude stays on the job and keeps the key in the browser", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Next up/ }).click();
  await page.getByRole("button", { name: "Ask Claude" }).click();
  const panel = page.getByRole("complementary", { name: "Ask Claude" });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("Attach files")).toBeAttached();
  await expect(panel.getByLabel("Claude API key")).toBeVisible();
  await expect(panel.getByLabel("Message")).toBeVisible();
  await panel.getByLabel("Claude API key").fill("test-key-stays-here");
  await page.reload();
  await page.getByRole("button", { name: /Next up/ }).click();
  await page.getByRole("button", { name: "Ask Claude" }).click();
  await expect(page.getByLabel("Claude API key")).toHaveValue("test-key-stays-here");
  const wide = (page.viewportSize()?.width ?? 0) >= 1000;
  if (wide) await expect(page.getByRole("button", { name: "Next: Pieces" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("complementary", { name: "Ask Claude" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next: Pieces" })).toBeVisible();
});

test("a job created through the Cabinet Studio MCP shows up in the shop", async ({ page }) => {
  await page.goto("/");
  // The bridge is installed by the workspace React effect, after document load.
  await page.waitForFunction(() => "cabinetMCP" in window);
  const imported = await page.evaluate(async () => {
    const mcp = (window as unknown as {
      cabinetMCP: { call: (name: string, args?: Record<string, unknown>, who?: string) => Promise<unknown> };
    }).cabinetMCP;
    const job = (await mcp.call("jobs.create", {
      id: "mcp-job",
      name: "Sample from MCP",
      customer: "Sample kitchen",
    })) as { id: string };
    const added = (await mcp.call("import.file", {
      jobId: job.id,
      text: "part,length,width,qty,grain\nMCP-Shelf,34.5,24,2,locked\n",
    })) as { added: number };
    await mcp.call("files.version", { jobId: job.id, title: "Floor plan" });
    return added;
  });
  expect(imported.added).toBe(1);
  await page.getByRole("button", { name: "Open Sample from MCP Panel saw" }).click();
  await page.getByRole("button", { name: "Next: Pieces" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "MCP-Shelf" })).toContainText("34 1/2 in × 24 in");
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByRole("article").getByText("Floor plan", { exact: true })).toBeVisible();
});

test("the shop opens the price book, a backup, and every setting", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Expert", exact: true }).click();
  const menu = page.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "Shop", exact: true }).click();
  await page.getByRole("tab", { name: "Data" }).click();
  await expect(page.getByRole("heading", { name: "Cabinet Quote backup" })).toBeVisible();
  await page.getByRole("tab", { name: "Price book" }).click();
  await expect(page.getByRole("heading", { name: "Price book" })).toBeVisible();
  await page.getByLabel("Search the price book").fill("folk");
  await expect(page.getByText("Folkstone")).toBeVisible();
  await page.getByRole("tab", { name: "All settings" }).click();
  await expect(page.getByText("Animations")).toBeVisible();
  await expect(page.getByText("Discount", { exact: true })).toBeVisible();
});
