import { test, expect } from "@playwright/test";
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";

test("the sheet preview and guide agree on both full rips before either branch", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "One sheet" }).click();
  const next = page.getByRole("button", { name: "Next cut" });
  const spans = [96, 96, 30, 15];
  for (const [i, span] of spans.entries()) {
    await next.click();
    await expect(page.getByRole("status")).toContainText(
      `Cut ${i + 1} of 4: ${i < 2 ? "Full span" : "Branch"} · ${span}″ long`,
    );
  }
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await guide.locator("#card0 .history summary").click();
  await expect(guide.locator("#card0 .readLine")).toHaveCount(spans.length);
  for (const [i, span] of spans.entries()) {
    await expect(guide.locator("#card0 .readLine").nth(i)).toContainText(`· ${span} long`);
  }
});

test("the job opens its panel saw guide in place and retains checks", async ({ page }) => {
  await page.goto("/?examples=cut");
  const open = page.getByRole("button", { name: "Open cut guide" });
  await open.click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await expect(guide.locator("article")).toHaveCount(4);
  await guide.locator("#card0 .mark").first().click();
  await expect(guide.locator("#card0 .sheetCount")).toContainText("1 / 4 done");
  await guide.locator("#card0 .sheetOpen").click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 2 of \d+$/);
  await page.getByText("Back to cut list", { exact: false }).click();
  await open.click();
  await expect(guide.locator("#status")).toContainText("1 of");
  await page.getByText("Back to cut list", { exact: false }).click();
  await page.getByLabel("Cutting method").selectOption("cnc");
  await expect(open).toHaveCount(0);
});

test("looking through the guide marks nothing, and a sheet ticked by mistake can be cleared", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await guide.locator("#card0 .sheetOpen").click();
  // Next only turns the page. This once counted a sheet as cut because someone previewed it.
  for (const cut of [2, 3]) {
    await guide.getByRole("button", { name: "Next ›" }).click();
    await expect(guide.locator("#wideCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  }
  // The branch on screen waits for the long cut that makes its piece.
  await expect(guide.getByRole("button", { name: "✓ Cut done" })).toBeDisabled();
  // Nor may it look cut. Green and a check mean someone marked it, not that the plan has passed it.
  await guide.getByRole("button", { name: "Next ›" }).click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 4 of/);
  await expect(guide.locator("#drawing .gFree")).toHaveCount(1);
  await expect(guide.locator("#drawing .gDone")).toHaveCount(0);
  await expect(guide.locator("#results .gChip.part")).toContainText("Final size");
  await expect(guide.locator("#results .gChip.done")).toHaveCount(0);
  await expect(guide.locator("#track .gCut")).toHaveCount(0);
  await guide.locator("#sheets").click();
  await expect(guide.locator("#card0 .sheetCount")).toHaveText("0 / 4 done");
  await expect(guide.locator("#card0 [data-action=clear]")).toHaveCount(0);

  await guide.locator("#card0 .sheetOpen").click();
  for (const cut of [2, 3]) {
    await guide.getByRole("button", { name: "✓ Cut done" }).click();
    await expect(guide.locator("#wideCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  }
  await guide.locator("#sheets").click();
  await expect(guide.locator("#card0 .sheetCount")).toHaveText("2 / 4 done");
  const clear = guide.getByRole("button", { name: "Clear the 2 done cuts on sheet 1" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await clear.click();
  await expect(guide.locator("#card0 .sheetCount")).toHaveText("2 / 4 done");
  page.once("dialog", (dialog) => dialog.accept());
  await clear.click();
  await expect(guide.locator("#card0 .sheetCount")).toHaveText("0 / 4 done");
  await expect(guide.locator("#overall")).toContainText(/^0 of/);
});

test("Back and Next go through every cut, marked or not, and only marked pieces turn green", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  const at = (cut: number) => expect(guide.locator("#wideCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  await guide.locator("#card0 .sheetOpen").click();
  for (const cut of [2, 3, 4]) {
    await guide.locator("#mark").click();
    await at(cut);
  }
  await expect(guide.locator("#drawing .gDone")).toHaveCount(1);
  await expect(guide.locator("#track .gCut")).toHaveCount(1);
  for (const cut of [3, 2, 1]) {
    await guide.locator("#back").click();
    await at(cut);
    await expect(guide.locator("#cutState")).toContainText("✓ Cut done");
  }
  for (const cut of [2, 3]) {
    await guide.locator("#next").click();
    await at(cut);
  }
  await expect(guide.locator("#results .gChip.done")).toContainText("Done");
  await guide.locator("#cutState").getByRole("button", { name: "Undo" }).click();
  await expect(guide.locator("#results .gChip.done")).toHaveCount(0);
  await expect(guide.locator("#drawing .gDone")).toHaveCount(0);
  // Cut done skips what is already marked, so work resumes at the next open cut.
  await guide.locator("#mark").click();
  await at(4);
  await guide.locator("#next").click();
  await at(5);
  await expect(guide.locator("#sheet")).toHaveValue("1");
});

test("Cut done finishes the sheet's skipped cuts before moving on", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  const at = (cut: number) => expect(guide.locator("#wideCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  await guide.locator("#card0 .sheetOpen").click();
  for (const cut of [2, 3]) {
    await guide.locator("#mark").click();
    await at(cut);
  }
  // Look past cut 3 and make cut 4 first.
  await guide.locator("#next").click();
  await at(4);
  await guide.locator("#mark").click();
  await at(3);
  await guide.locator("#mark").click();
  await at(5);
});

test("Back retraces Next through the cuts of a picked piece", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await guide.locator('#card3 [data-action="big"]').first().click();
  await guide.locator('#card3 [data-action="pick"]').click();
  const cut = async () => Number((await guide.locator("#wideCount").innerText()).split(" ")[1]);
  const steps = Number((await guide.locator("#whole span").innerText()).split(" ").at(-1));
  const path = [await cut()];
  for (let i = 1; i < steps; i++) {
    await guide.locator("#next").click();
    path.push(await cut());
  }
  // Other pieces are cut in between, so this walk skips over some.
  expect(path.at(-1)! - path[0]).toBeGreaterThan(steps - 1);
  for (const at of path.slice(0, -1).reverse()) {
    await guide.locator("#back").click();
    expect(await cut()).toBe(at);
    await expect(guide.locator("#whole")).toContainText("Cutting up");
  }
});

test("big pieces show their size, can be picked, and Cut done finishes one before going back", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("button", { name: "One sheet" }).click();
  // The preview names both strips and outlines the one picked, at the cut that frees it.
  const strips = page.getByRole("group", { name: "Big pieces" });
  await expect(strips.getByRole("button")).toHaveText(["1A · 96″ × 30″", "2A · 96″ × 15″"]);
  await strips.getByRole("button", { name: "2A" }).click();
  await expect(page.locator('[data-picked="2A"]')).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText("Cut 2 of 4");

  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await expect(guide.locator("#card0 [data-big]")).toHaveCount(2);
  await expect(guide.locator('#card0 [data-big="2A"] text')).toHaveText("2A · 96×15");
  await guide.locator('#card0 [data-big="2A"]').click();
  await expect(guide.locator('#card0 [data-big="2A"]')).toHaveAttribute("aria-pressed", "true");
  const row = guide.locator("#card0 .bigRow.open");
  await expect(row).toContainText("96 × 15");
  await expect(row).toContainText("Cut 02 frees it");
  await expect(row).toContainText("1 at 72 × 15");
  await row.getByRole("button", { name: "Show cut 02" }).click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 2 of/);

  // Work through both long cuts. Every piece still to cut has its size on the drawing.
  await guide.locator("#back").click();
  await expect(guide.locator('#drawing [data-pick="1A"]')).toHaveText("1A · 96×30");
  await guide.locator("#mark").click();
  await expect(guide.locator('#drawing [data-pick="1A"]')).toHaveCount(1);
  await expect(guide.locator('#drawing [data-pick="2A"]')).toHaveCount(1);
  await guide.locator("#mark").click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 3 of/);
  await expect(guide.locator("#whole")).toHaveText("Part of 1A · 96 × 30 · 1 of 1");

  // Pick the second strip first. Cut done must return for the first one before leaving the sheet.
  await guide.locator('#drawing [data-pick="2A"]').click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 4 of/);
  await expect(guide.locator("#whole")).toContainText("Cutting up 2A · 96 × 15 · 1 of 1");
  await expect(guide.locator("#drawing .gPicked")).toHaveCount(1);
  await guide.locator("#mark").click();
  await expect(guide.locator("#wideCount")).toHaveText(/^Cut 3 of/);
  await expect(guide.locator("#drawing .gPicked")).toHaveCount(0);
  // The strip cut out of order stays marked on the drawing.
  await expect(guide.locator("#drawing .gDone")).toHaveCount(1);
  await expect(guide.locator('#drawing [data-pick="2A"]')).toHaveCount(0);
  await guide.locator("#mark").click();
  await expect(guide.locator("#sheet")).toHaveValue("1");
  await guide.locator("#sheets").click();
  await expect(guide.locator("#card0 .sheetCount")).toContainText("Complete");
  await expect(guide.locator("#card0 .bigRow small")).toHaveText(["✓ Done", "✓ Done"]);
});

test("the cut list keeps every tool of the sheet overview", async ({ page }) => {
  await page.goto("/?examples=cut");
  const sheets = page.frameLocator('iframe[title="Sheet layouts"]');
  const first = sheets.locator("#card0");
  await expect(sheets.locator(".sheetgrid article")).toHaveCount(4);
  // The frame is as tall as its sheets, so the page is the only thing that scrolls.
  expect(await sheets.locator("html").evaluate((html) => html.scrollHeight <= html.clientHeight + 1)).toBe(true);
  await expect(first.locator("[data-ready]")).not.toHaveCount(0);
  await expect(first.locator("details.sizeDetails summary")).toContainText("Sizes & quantities");
  await first.locator(".history summary").click();
  await first.locator(".readLine").first().click();
  await expect(first.locator(".lineReadout")).toContainText("96 long");

  // Done, Undo and Clear done work in place.
  await first.locator(".mark").first().click();
  await expect(first.locator(".sheetCount")).toHaveText("1 / 4 done");
  await expect(sheets.locator("#toast")).toBeInViewport();
  await sheets.locator("#toast button").click();
  await expect(first.locator(".sheetCount")).toHaveText("0 / 4 done");

  // Zoom opens over the page and closes back to it.
  await first.getByRole("button", { name: "Zoom +" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await expect(guide.locator("#bigTitle")).toContainText("Sheet 01");
  await guide.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog", { name: "Cut guide" })).toHaveCount(0);

  await sheets.getByRole("button", { name: "Big cuts" }).click();
  await first.locator('[data-big="2A"]').click();
  await expect(first.locator(".bigRow.open")).toContainText("Cut 02 frees it");
  await first.getByRole("button", { name: /Cut up 2A/ }).click();
  await expect(guide.locator("#whole")).toContainText("Cutting up 2A");
  await page.getByText("Back to cut list", { exact: false }).click();

  await page.getByRole("button", { name: "Parts list" }).click();
  await expect(sheets.getByRole("columnheader", { name: "Length × width" })).toBeVisible();

  await page.getByRole("button", { name: "One sheet" }).click();
  await page.getByRole("group", { name: "Sheet shortcuts" }).getByRole("button", { name: "S3" }).click();
  await expect(page.getByRole("heading", { name: "Sheet 3 of 4" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("grain direction stops pieces from turning, on the whole sheet or one piece at a time", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("button", { name: "Next: Cut list" }).click();
  const grain = page.getByRole("radiogroup", { name: "Grain direction" });
  await expect(grain.getByRole("radio", { name: "No grain" })).toBeChecked();
  await expect(grain).toContainText(/\d+ of \d+ pieces are turned/);
  await expect(page.locator("[data-grain]")).toHaveCount(0);
  await grain.getByText("Has grain", { exact: true }).click();
  await expect(grain.getByRole("radio", { name: "Has grain" })).toBeChecked();
  await expect(grain).toContainText("No piece is turned. The length of every piece runs with the grain");
  // A CNC job has no saw guide. Its sheets are drawn without cuts, and every drawing shows the grain.
  const cards = page.getByRole("list", { name: "All sheets" }).getByRole("listitem");
  expect(await cards.count()).toBeGreaterThan(1);
  await expect(page.locator("[data-grain]")).toHaveCount(await cards.count());
  await cards.first().getByRole("button").click();
  await expect(page.locator("[data-grain]")).toHaveCount(1);
  await grain.getByText("No grain", { exact: true }).click();
  await expect(grain).toContainText(/\d+ of \d+ pieces are turned/);

  await page.getByRole("tab", { name: "Pieces" }).click();
  const piece = page.getByRole("button", { name: /follows the grain$/ }).first();
  for (const [text, pressed] of [
    ["Follows grain", "true"],
    ["Can turn", "false"],
    ["Follows grain", "true"],
  ]) {
    await expect(piece).toHaveText(text);
    await expect(piece).toHaveAttribute("aria-pressed", pressed);
    await piece.click();
  }
});

test("the cut guide shows which way the grain runs", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.getByRole("radiogroup", { name: "Grain direction" }).getByText("Has grain", { exact: true }).click();
  await expect(page.frameLocator('iframe[title="Sheet layouts"]').locator("#card0 [data-grain]")).toHaveCount(1);
  await page.getByRole("button", { name: "Open cut guide" }).click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await expect(guide.locator("#notice")).toContainText("Grain runs along the 96 side. No piece is turned.");
  await expect(guide.locator("#card0 [data-grain]")).toHaveCount(1);
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await expect(guide.locator("#card0 [data-grain]")).toHaveCount(1);
  await guide.locator("#card0 .sheetOpen").click();
  await expect(guide.locator("#sheetSize")).toHaveText("96 × 48 · grain along 96");
});

test("shared plan opens at each panel's release cut, never sends its key, and handles a wrong key", async ({
  page,
}) => {
  const id = randomUUID(),
    key = randomBytes(32),
    nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const snapshot = {
    version: 1,
    title: "Shelf example",
    kerf: 0.125,
    trim: 0,
    metric: false,
    sheets: [
      {
        lengthIn: 40.375,
        widthIn: 12,
        placements: [0, 1, 2, 3].map((i) => ({
          label: "<img src=x onerror=alert(1)>",
          rotated: true,
          xIn: i * 10.125,
          yIn: 0,
          lengthIn: 10,
          widthIn: 12,
        })),
        cuts: [10, 20.125, 30.25].map((x) => ({ kind: "through", x1: x, x2: x, y1: 0, y2: 12 })),
      },
    ],
  };
  const data = Buffer.concat([
    nonce,
    cipher.update(JSON.stringify(snapshot)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
  const secret = key.toString("base64url");
  await page.route("**/rpc/read_cut_guide*", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ tok: id });
    expect(route.request().url()).not.toContain(secret);
    return route.fulfill({ json: data });
  });
  const url = "http://127.0.0.1:4175/?cutlist#" + id + ".";
  await page.goto(url + secret);
  await expect(page.locator("#card0 [data-panel]")).toHaveCount(4);
  await expect(page.locator("#notice")).toContainText("4 of 4 pieces are turned. Set the grain direction");
  await expect(page.locator("[data-grain]")).toHaveCount(0);
  // SVG strokes have no fill area. Click the center of the actual rendered line.
  const path = page.locator('#card0 [data-line="1"] .hitLine');
  await path.evaluate((node) => node.closest("svg")!.scrollIntoView({ block: "center" }));
  const rect = (await path.boundingBox())!;
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect(page.locator("#card0 .lineInfo")).toContainText("Vertical");
  await expect(page.locator("#card0 .lineInfo")).toContainText("10 from left · 12 long");
  await expect(page.locator("#card0 .lineInfo")).toContainText("30.25 × 12 → 10 × 12 + 20.125 × 12");
  await page.locator("#card0 .history summary").click();
  await expect(page.locator("#card0 .readLine")).toHaveCount(3);
  await page.locator("#card0 .readLine").last().click();
  await expect(page.locator("#card0 .lineInfo")).toContainText("Cut 03");
  await expect(page.locator("#player")).toHaveCount(0);
  await page.locator('#card0 [data-panel="S01-03"]').click();
  // One drawing of the whole sheet: the blade, the measured section and both results.
  await expect(page.locator("#wideCount")).toHaveText("Cut 3 of 3");
  await expect(page.locator("#drawing .gBlade")).toHaveCount(1);
  await expect(page.locator("#drawing .gTag")).toHaveText("10");
  await expect(page.locator("#value")).toHaveText("10");
  await expect(page.locator("#same")).toHaveClass(/on/);
  await expect(page.locator("#results .gChip.part")).toHaveCount(2);
  await expect(page.locator("#results")).toContainText("10 × 12");
  await expect(page.locator("#drawing .gFree")).toHaveCount(2);
  await expect(page.locator("#drawing .gDone")).toHaveCount(0);
  await expect(page.locator("#drawing .picked")).toHaveAttribute("data-panel", "S01-03");
  await expect(page.locator("#cutState")).toContainText("Cut 02 comes first");
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.locator("#player")).toHaveClass(/wide/);
  await page.locator('#drawing [data-panel="S01-01"]').click();
  await expect(page.locator("#wideCount")).toHaveText("Cut 1 of 3");
  await expect(page.locator("#drawing .gFree")).toHaveCount(0);
  // Cut done records it and moves on. Back and Undo reverse it.
  await page.locator("#mark").click();
  await expect(page.locator("#wideCount")).toHaveText("Cut 2 of 3");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#wideCount")).toHaveText("Cut 1 of 3");
  await expect(page.locator("#cutState")).toContainText("Cut done");
  await page.locator("#cutState").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#cutState")).toContainText("Not cut yet");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#wideCount")).toHaveText("Cut 2 of 3");
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await expect(page.locator("#player")).not.toHaveClass(/wide/);
  await page.locator("#seconds").fill("1");
  await page.locator("#play").click();
  await expect(page.locator("#wideCount")).toHaveText("Cut 3 of 3");
  await expect(page.locator("#play")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#next")).toBeDisabled();
  await page.locator("#parts").click();
  await expect(page.locator("#content img")).toHaveCount(0);
  await page.locator("#sheets").click();
  await expect(page.locator("#card0 .mark")).toHaveAccessibleName("Mark sheet 1 cut 1 done");
  await page.goto("about:blank");
  await page.goto(url + randomBytes(32).toString("base64url"));
  await expect(page.getByRole("heading", { name: /Couldn’t open/ })).toBeVisible();
  await expect(page.locator("[data-panel]")).toHaveCount(0);
});

test("full-length cuts precede crosscuts and the two branches retain their correct input references", async () => {
  const { makePlan } = await import("../src/cutting/plan");
  const plan = makePlan({
    version: 1,
    title: "Shelf strips",
    kerf: 0.125,
    trim: 0,
    metric: false,
    sheets: [
      {
        index: 1,
        lengthIn: 40.125,
        widthIn: 22,
        partSqIn: 1600,
        offcutSqIn: 0,
        placements: [0, 1, 2, 3].map((i) => ({
          id: String(i),
          label: "Shelf",
          rotated: false,
          xIn: (i % 2) * 20.125,
          yIn: Math.floor(i / 2) * 10.125,
          lengthIn: 20,
          widthIn: 10,
        })),
        cuts: [
          [0, 10, 40.125, 10],
          [20, 0, 20, 10],
          [0, 20.125, 40.125, 20.125],
          [20, 10.125, 20, 20.125],
        ].map(([x1, y1, x2, y2]) => ({
          kind: "through" as const,
          label: "Saw",
          sheet: 1,
          x1,
          y1,
          x2,
          y2,
        })),
      },
    ],
  });
  const s = plan.sheets[0];
  expect(s.sourceOrder).toEqual([0, 2, 1, 3]);
  expect(s.cuts.map((c) => c.ref)).toEqual(["Stock", "1B", "1A", "2A"]);
  expect(s.cuts.map((c) => c.value)).toEqual([1000, 1000, 2000, 2000]);
  expect(s.parts.map((p) => p.step)).toEqual([3, 3, 4, 4]);
});
