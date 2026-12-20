import { test, expect, type Page } from "@playwright/test";

async function answer(page: Page, value: string) {
  await page.locator(".gd-input :is(input,textarea)").fill(value);
  await page.getByRole("button", { name: /^Continue/ }).click();
}
async function openGuide(page: Page) {
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("button", { name: /^Guided setup/ }).click();
}
async function chat(page: Page, text: string) {
  await page.getByLabel("Describe your project").fill(text);
  await page.getByRole("button", { name: "Start guided project" }).click();
}
async function edit(page: Page, label: RegExp) {
  await page.getByRole("button", { name: /^Answers/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: label }).click();
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
async function openMaterials(page: Page) {
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 780) {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.locator("#site-menu").getByRole("button", { name: "Materials & rates" }).click();
  } else {
    await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "Materials & rates" }).click();
  }
}
test("a measured plywood run recalculates and MDF can replace it without carrying stock settings", async ({ page }) => {
  await page.goto("/?guide");
  await fits(page);
  await chat(page, "Design three open bookcases for a 90-inch wall");
  await page.getByText("A cutting plan", { exact: true }).click();
  await page.getByText("Birch plywood 3/4", { exact: true }).click();
  await answer(page, "23/32");
  await page.getByText("Leave exposed", { exact: true }).click();
  const summary = page.locator(".gd-summary");
  await expect(summary).toContainText("Direction locked");
  await summary.locator("summary").click();
  await expect(summary).toContainText("28.5625″");
  await fits(page);
  await edit(page, /^Cabinet stock Birch/);
  await page.getByText("Paint-grade MDF 3/4", { exact: true }).click();
  await answer(page, "18 mm");
  await page.getByText("120″ × 60″", { exact: true }).click();
  await expect(page.locator(".gd-question")).toContainText("sealing");
  await page.getByText("Seal and paint", { exact: true }).click();
  await expect(summary).toContainText("Rotation allowed");
  await expect(summary).toContainText("28.58268″");
  await expect(summary).not.toContainText("Birch");
  await page.getByText("Price this job").click();
  await expect(page.getByRole("heading", { name: /one sheet of Paint-grade/ })).toBeVisible();
  await answer(page, "84");
  await expect(page.getByRole("heading", { name: /sealing and painting/ })).toBeVisible();
  await answer(page, "1.25");
  await edit(page, /^Cabinet stock thickness/);
  await answer(page, "19 mm");
  await expect(page.getByRole("heading", { name: /one sheet of Paint-grade/ })).toBeVisible();
  await expect(page.locator(".gd-input input")).toHaveValue("");
});

test("boards stop at a lumber takeoff and overlarge pieces never produce a partial cut plan", async ({ page }) => {
  await page.goto("/?guide");
  await chat(page, "2 panels 100 x 14");
  await page.getByText("A cutting plan", { exact: true }).click();
  await page.getByText("Solid wood", { exact: true }).click();
  await page.getByText("Individual boards").click();
  await expect(page.getByRole("heading", { name: /lumber takeoff/ })).toBeVisible();
  await expect(page.locator(".gd-summary")).toHaveCount(0);
  await edit(page, /^Material Solid wood/);
  await page.getByText("Oak veneer plywood 3/4", { exact: true }).click();
  await page.getByText("Use 0.75″").click();
  await page.getByText("Leave exposed", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("can’t fit");
  await expect(page.getByRole("button", { name: "CSV", exact: true })).toHaveCount(0);
  await edit(page, /^Material sheet/);
  await page.getByText("A different sheet size").click();
  await answer(page, "120");
  await answer(page, "48");
  await expect(page.locator(".gd-summary")).toContainText("2 pieces · 1 sheet");
  await fits(page);
});

test("a short quote asks for relevant rates and excludes unselected edge and installation work", async ({ page }) => {
  await page.goto("/?guide");
  await chat(page, "2 shelves 20 x 14");
  await page.getByText("An estimate and quote", { exact: true }).click();
  await page.getByText("Birch plywood 3/4", { exact: true }).click();
  await page.getByText("Use 0.75″").click();
  await page.getByText("Leave exposed", { exact: true }).click();
  for (const n of ["80", "40", "0", "0", "25"]) await answer(page, n);
  await page.getByText("Supply only", { exact: true }).click();
  await answer(page, "0");
  await expect(page.locator(".gd-output")).toContainText("Total: $100.00");
  await fits(page);
  await edit(page, /^Material Birch/);
  await page.getByText("Oak veneer plywood 3/4", { exact: true }).click();
  await page.getByText("Use 0.75″").click();
  await page.getByText("Leave exposed", { exact: true }).click();
  await expect(page.locator(".gd-input input")).toHaveValue("");
  await answer(page, "120");
  await expect(page.locator(".gd-output")).toContainText("Total: $150.00");
});

test("CS1 handoff accepts separate door stock and saves both materials on the project", async ({ page }) => {
  await page.goto("/");
  await openGuide(page);
  await chat(page, "CS1|60|72|16|2|3|doors");
  await page.getByText("A cutting plan", { exact: true }).click();
  await page.getByText("Birch plywood 3/4", { exact: true }).click();
  await answer(page, "18 mm");
  await page.getByText("Apply edge band", { exact: true }).click();
  await page.getByText("Choose another material", { exact: true }).click();
  await page.getByText("Oak veneer plywood 3/4", { exact: true }).click();
  await answer(page, "3/4");
  await page.getByText("Leave exposed", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("same measured thickness");
  await edit(page, /^Door material thickness/);
  await answer(page, "18 mm");
  await expect(page.locator(".gd-summary")).toContainText("Oak veneer");
  await page.getByText("Save as project").click();
  await page.getByLabel("Project name").fill("Studio cabinets");
  await page.getByLabel("New client name").fill("Studio client");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("button", { name: "Next: Cut list" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Studio cabinets/ }).click();
  await page.getByRole("button", { name: "Next: Cut list" }).click();
  await expect(page.getByRole("tab", { name: /Birch plywood/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Oak veneer/ })).toBeVisible();
});

test("a CSV grain lock survives rotation settings and a zero-edge import skips finishing", async ({ page }) => {
  await page.goto("/?guide");
  await page.getByText("I have a design file", { exact: false }).click();
  const file = async (grain: string) =>
    page.getByLabel("Cabinet export").setInputFiles({
      name: "door.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("part,length,width,qty,grain\nSlab,20,60,1," + grain),
    });
  await file("yes");
  await page.getByText("A cutting plan", { exact: true }).click();
  await page.getByText("Paint-grade MDF 3/4", { exact: true }).click();
  await answer(page, "18 mm");
  await page.getByText("96″ × 48″", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("can’t fit Slab");
  await edit(page, /^Import /);
  await file("no");
  await expect(page.locator(".gd-summary")).toContainText("1 piece · 1 sheet");
  await fits(page);
});

test("shop stock setup makes a complete custom panel and it appears in the guide", async ({ page }) => {
  await page.goto("/");
  await openMaterials(page);
  await page.getByRole("button", { name: "New material", exact: true }).click();
  await page.getByText("Laminate", { exact: true }).click();
  await answer(page, "Compact panel");
  await answer(page, "Graphite");
  await answer(page, "12 mm");
  await page.getByText("Another size", { exact: true }).click();
  await answer(page, "3050 mm");
  await answer(page, "1300 mm");
  await page.getByText("Keep the grain aligned").click();
  await page.getByLabel("Price per sheet in USD").fill("215");
  await page.getByRole("button", { name: "Save material" }).click();
  await expect(page.getByText("Graphite", { exact: true })).toBeVisible();
  await page.reload();
  await openGuide(page);
  await chat(page, "4 panels 48 x 24");
  await page.getByText("A cutting plan", { exact: true }).click();
  await page.getByText("Compact panel", { exact: true }).click();
  await answer(page, "12 mm");
  await page.getByText("Leave exposed", { exact: true }).click();
  await expect(page.locator(".gd-summary")).toContainText("Graphite");
  await page.getByText("Price this job").click();
  await page.getByRole("button", { name: /^Answers/ }).click();
  await expect(page.getByRole("dialog")).toContainText("215");
});
