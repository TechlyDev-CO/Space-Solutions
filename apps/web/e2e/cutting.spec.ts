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
  const guide = page;
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  await guide.locator("[data-card='0'] .history summary").click();
  await expect(guide.locator("[data-card='0'] .readLine")).toHaveCount(spans.length);
  for (const [i, span] of spans.entries()) {
    await expect(guide.locator("[data-card='0'] .readLine").nth(i)).toContainText(`· ${span} long`);
  }
});

test("the job opens its panel saw guide in place and retains checks", async ({ page }) => {
  await page.goto("/?examples=cut");
  const open = page.getByRole("button", { name: "Open cut guide" });
  const guide = page;
  await expect(guide.locator(".sheetgrid article")).toHaveCount(4);
  await guide.locator("[data-card='0'] .mark").first().click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toContainText("1 / 4 done");
  await guide.locator("[data-card='0'] .sheetOpen").click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 2 of \d+$/);
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toContainText("1 / 4 done");
  // It also opens straight on the next cut, and after a reload.
  await page.reload();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toContainText("1 / 4 done");
  await open.click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 2 of \d+$/);
  await expect(guide.locator(".gPlayer")).toBeInViewport();
  await expect(guide.locator(".gStatus")).toContainText("1 of");
  await page.getByLabel("Cutting method").selectOption("cnc");
  await expect(open).toHaveCount(0);
});

test("looking through the guide marks nothing, and a sheet ticked by mistake can be cleared", async ({ page }) => {
  await page.goto("/?examples=cut");
  const guide = page;
  await guide.locator("[data-card='0'] .sheetOpen").click();
  // Next only turns the page. This once counted a sheet as cut because someone previewed it.
  for (const cut of [2, 3]) {
    await guide.getByRole("button", { name: "Next", exact: true }).click();
    await expect(guide.locator(".gCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  }
  // The branch on screen waits for the long cut that makes its piece.
  await expect(guide.getByRole("button", { name: "Cut done" })).toBeDisabled();
  // Nor may it look cut. Green and a check mean someone marked it, not that the plan has passed it.
  await guide.getByRole("button", { name: "Next", exact: true }).click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 4 of/);
  await expect(guide.locator(".gDrawing .gFree")).toHaveCount(1);
  await expect(guide.locator(".gDrawing .gDone")).toHaveCount(0);
  await expect(guide.locator(".gChips .gChip.part")).toContainText("Final size");
  await expect(guide.locator(".gChips .gChip.done")).toHaveCount(0);
  await expect(guide.locator(".gTrack .gCut")).toHaveCount(0);
  await guide.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toHaveText("0 / 4 done");
  await expect(guide.getByRole("button", { name: /^Clear the/ })).toHaveCount(0);

  await guide.locator("[data-card='0'] .sheetOpen").click();
  for (const cut of [2, 3]) {
    await guide.getByRole("button", { name: "Cut done" }).click();
    await expect(guide.locator(".gCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  }
  await guide.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toHaveText("2 / 4 done");
  const clear = guide.getByRole("button", { name: "Clear the 2 done cuts on sheet 1" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await clear.click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toHaveText("2 / 4 done");
  page.once("dialog", (dialog) => dialog.accept());
  await clear.click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toHaveText("0 / 4 done");
  await expect(guide.locator(".overall")).toContainText(/^0 of/);
});

test("Back and Next go through every cut, marked or not, and only marked pieces turn green", async ({ page }) => {
  await page.goto("/?examples=cut");
  const guide = page;
  const at = (cut: number) => expect(guide.locator(".gCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  await guide.locator("[data-card='0'] .sheetOpen").click();
  for (const cut of [2, 3, 4]) {
    await guide.locator(".gMark").click();
    await at(cut);
  }
  await expect(guide.locator(".gDrawing .gDone")).toHaveCount(1);
  await expect(guide.locator(".gTrack .gCut")).toHaveCount(1);
  for (const cut of [3, 2, 1]) {
    await guide.locator(".gBack").click();
    await at(cut);
    await expect(guide.locator(".gState")).toContainText("Cut done");
  }
  for (const cut of [2, 3]) {
    await guide.locator(".gNext").click();
    await at(cut);
  }
  await expect(guide.locator(".gChips .gChip.done")).toContainText("Done");
  await guide.locator(".gState").getByRole("button", { name: "Undo" }).click();
  await expect(guide.locator(".gChips .gChip.done")).toHaveCount(0);
  await expect(guide.locator(".gDrawing .gDone")).toHaveCount(0);
  // Cut done skips what is already marked, so work resumes at the next open cut.
  await guide.locator(".gMark").click();
  await at(4);
  await guide.locator(".gNext").click();
  await at(5);
  await expect(guide.getByLabel("Choose sheet")).toHaveValue("1");
});

test("Cut done finishes the sheet's skipped cuts before moving on", async ({ page }) => {
  await page.goto("/?examples=cut");
  const guide = page;
  const at = (cut: number) => expect(guide.locator(".gCount")).toHaveText(new RegExp(`^Cut ${cut} of`));
  await guide.locator("[data-card='0'] .sheetOpen").click();
  for (const cut of [2, 3]) {
    await guide.locator(".gMark").click();
    await at(cut);
  }
  // Look past cut 3 and make cut 4 first.
  await guide.locator(".gNext").click();
  await at(4);
  await guide.locator(".gMark").click();
  await at(3);
  await guide.locator(".gMark").click();
  await at(5);
});

test("Back retraces Next through the cuts of a picked piece", async ({ page }) => {
  await page.goto("/?examples=cut");
  const guide = page;
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await guide.locator('[data-card="3"] .bigRow button').first().click();
  await guide.locator('[data-card="3"]').getByRole("button", { name: /^Cut up/ }).click();
  const cut = async () => Number((await guide.locator(".gCount").innerText()).split(" ")[1]);
  const steps = Number((await guide.locator(".gWhole span").innerText()).split(" ").at(-1));
  const path = [await cut()];
  for (let i = 1; i < steps; i++) {
    await guide.locator(".gNext").click();
    path.push(await cut());
  }
  // Other pieces are cut in between, so this walk skips over some.
  expect(path.at(-1)! - path[0]).toBeGreaterThan(steps - 1);
  for (const at of path.slice(0, -1).reverse()) {
    await guide.locator(".gBack").click();
    expect(await cut()).toBe(at);
    await expect(guide.locator(".gWhole")).toContainText("Cutting up");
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

  const guide = page;
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await expect(guide.locator("[data-card='0'] [data-big]")).toHaveCount(2);
  await expect(guide.locator('[data-card="0"] [data-big="2A"] text')).toHaveText("2A · 96×15");
  await guide.locator('[data-card="0"] [data-big="2A"]').click();
  await expect(guide.locator('[data-card="0"] [data-big="2A"]')).toHaveAttribute("aria-pressed", "true");
  const row = guide.locator("[data-card='0'] .bigRow.open");
  await expect(row).toContainText("96 × 15");
  await expect(row).toContainText("Cut 02 frees it");
  await expect(row).toContainText("1 at 72 × 15");
  await row.getByRole("button", { name: "Show cut 02" }).click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 2 of/);

  // Work through both long cuts. Every piece still to cut has its size on the drawing.
  await guide.locator(".gBack").click();
  await expect(guide.locator('.gDrawing [data-pick="1A"]')).toHaveText("1A · 96×30");
  await guide.locator(".gMark").click();
  await expect(guide.locator('.gDrawing [data-pick="1A"]')).toHaveCount(1);
  await expect(guide.locator('.gDrawing [data-pick="2A"]')).toHaveCount(1);
  await guide.locator(".gMark").click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 3 of/);
  await expect(guide.locator(".gWhole")).toHaveText("Part of 1A · 96 × 30 · 1 of 1");

  // Pick the second strip first. Cut done must return for the first one before leaving the sheet.
  await guide.locator('.gDrawing [data-pick="2A"]').click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 4 of/);
  await expect(guide.locator(".gWhole")).toContainText("Cutting up 2A · 96 × 15 · 1 of 1");
  await expect(guide.locator(".gDrawing .gPicked")).toHaveCount(1);
  await guide.locator(".gMark").click();
  await expect(guide.locator(".gCount")).toHaveText(/^Cut 3 of/);
  await expect(guide.locator(".gDrawing .gPicked")).toHaveCount(0);
  // The strip cut out of order stays marked on the drawing.
  await expect(guide.locator(".gDrawing .gDone")).toHaveCount(1);
  await expect(guide.locator('.gDrawing [data-pick="2A"]')).toHaveCount(0);
  await guide.locator(".gMark").click();
  await expect(guide.getByLabel("Choose sheet")).toHaveValue("1");
  await guide.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(guide.locator("[data-card='0'] .sheetCount")).toContainText("Complete");
  await expect(guide.locator("[data-card='0'] .bigRow small")).toHaveText(["Done", "Done"]);
});

test("the cut list keeps every tool of the sheet overview", async ({ page }) => {
  await page.goto("/?examples=cut");
  const sheets = page;
  const first = sheets.locator("[data-card='0']");
  await expect(sheets.locator(".sheetgrid article")).toHaveCount(4);
  // It is part of the page, not another page inside it.
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(first.locator("[data-ready]")).not.toHaveCount(0);
  await expect(first.locator("details.sizeDetails summary")).toContainText("Sizes & quantities");
  await first.locator(".history summary").click();
  await first.locator(".readLine").first().click();
  await expect(first.locator(".lineReadout")).toContainText("96 long");

  // Done, Undo and Clear done work in place.
  await first.locator(".mark").first().click();
  await expect(first.locator(".sheetCount")).toHaveText("1 / 4 done");
  await expect(sheets.locator(".toast")).toBeInViewport();
  await sheets.locator(".toast button").click();
  await expect(first.locator(".sheetCount")).toHaveText("0 / 4 done");

  // Zoom opens over the page and closes back to it.
  await first.getByRole("button", { name: "Zoom" }).click();
  const zoom = page.getByRole("dialog", { name: /^Sheet 01/ });
  await expect(zoom.locator("[data-panel]")).not.toHaveCount(0);
  await zoom.locator("[data-line]").first().press("Enter");
  await expect(zoom.locator(".lineInfo")).toContainText("long");
  await zoom.getByRole("button", { name: "Close" }).click();
  await expect(zoom).toHaveCount(0);

  await sheets.getByRole("button", { name: "Big cuts" }).click();
  await first.locator('[data-big="2A"]').click();
  await expect(first.locator(".bigRow.open")).toContainText("Cut 02 frees it");
  await first.getByRole("button", { name: /Cut up 2A/ }).click();
  await expect(page.locator(".gWhole")).toContainText("Cutting up 2A");

  await page.getByRole("button", { name: "Parts list" }).click();
  await expect(sheets.getByRole("columnheader", { name: "Length × width" })).toBeVisible();

  await page.getByRole("button", { name: "One sheet" }).click();
  await page.getByRole("group", { name: "Sheet shortcuts" }).getByRole("button", { name: "S3" }).click();
  await expect(page.getByRole("heading", { name: "Sheet 3 of 4" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("checks a full browser can't store stay while the page is open, and are stored once there is room", async ({ page }) => {
  await page.goto("/?examples=cut");
  const count = page.locator("[data-card='0'] .sheetCount");
  await expect(count).toHaveText("0 / 4 done");
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
    Object.assign(window, { makeRoom: () => (Storage.prototype.setItem = real) });
  });
  await page.locator("[data-card='0'] .mark").first().click();
  await expect(count).toHaveText("1 / 4 done");
  await expect(page.locator(".gStatus")).toContainText("Progress lasts for this session");
  await page.getByRole("button", { name: "Open cut guide" }).click();
  await expect(page.locator(".gStatus")).toContainText("1 of");
  await page.evaluate(() => (window as unknown as { makeRoom(): void }).makeRoom());
  await page.locator(".gNext").click();
  await expect(page.locator(".gStatus")).toContainText("Progress stays in this browser");
  await page.reload();
  await expect(count).toHaveText("1 / 4 done");
});

test("browsing never writes over a check another tab just made", async ({ page }) => {
  await page.goto("/?examples=cut");
  const count = page.locator("[data-card='0'] .sheetCount");
  await page.locator("[data-card='0'] .mark").first().click();
  await expect(count).toHaveText("1 / 4 done");
  // The other tab's check is stored, but its event has not arrived here.
  const stored = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => /^cabinet-guide:.*(?<!-interval)$/.test(key))!);
  const [key, text] = await stored();
  const other = { ...JSON.parse(text), done: ["0-0", "0-1"] };
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify(other)]);
  await page.locator("[data-card='2'] .sheetOpen").click();
  await expect(page.locator(".gStatus")).toContainText("2 of");
  expect(JSON.parse((await stored())[1]).done.sort()).toEqual(["0-0", "0-1"]);
});

test("a tap before the checklist has loaded still counts", async ({ page }) => {
  await page.addInitScript(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async (...args) => {
      await new Promise((done) => setTimeout(done, 1500));
      return digest(...args);
    };
  });
  await page.goto("/?examples=cut");
  await page.locator("[data-card='0'] .mark").first().click();
  await expect(page.locator("[data-card='0'] .sheetCount")).toHaveText("1 / 4 done");
  await page.reload();
  await expect(page.locator("[data-card='0'] .sheetCount")).toHaveText("1 / 4 done");
});

test("choosing a piece on the drawing ends auto-play, and auto-play stops cleanly after a picked piece", async ({ page }) => {
  await page.goto("/?examples=cut");
  await page.locator("[data-card='0'] .sheetOpen").click();
  const play = page.locator(".gPlay");
  await play.click();
  await expect(play).toHaveAttribute("aria-pressed", "true");
  await page.locator('.gDrawing [data-pick="2A"]').click();
  await expect(play).toHaveAttribute("aria-pressed", "false");

  // With sheet 1 finished, a picked piece on it runs on to sheet 2, which has no such piece to look up.
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  for (let n = 1; n <= 4; n++) {
    await page.locator("[data-card='0'] .mark").first().click();
    await expect(page.locator("[data-card='0'] .sheetCount")).toHaveText(n < 4 ? `${n} / 4 done` : "Complete");
  }
  await page.getByRole("button", { name: "Big cuts" }).click();
  await page.locator('[data-card="0"] [data-big="2A"]').click();
  await page.locator("[data-card='0']").getByRole("button", { name: "Cut up 2A" }).click();
  await page.locator(".gSecs input").fill("1");
  await play.click();
  await expect(page.getByLabel("Choose sheet")).toHaveValue("1");
  await expect(page.locator(".gCount")).toHaveText(/^Cut 6 of/);
  await play.click();
  await expect(play).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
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
  await expect(page.locator("[data-card='0'] [data-grain]")).toHaveCount(1);
  const guide = page;
  await expect(guide.locator(".help")).toContainText("Grain runs along the 96 side. No piece is turned.");
  await expect(guide.locator("[data-card='0'] [data-grain]")).toHaveCount(1);
  await guide.getByRole("button", { name: "Big cuts" }).click();
  await expect(guide.locator("[data-card='0'] [data-grain]")).toHaveCount(1);
  await guide.locator("[data-card='0'] .sheetOpen").click();
  await expect(guide.locator(".gSheetSize")).toHaveText("96 × 48 · grain along 96");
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
  await expect(page.locator("[data-card='0'] [data-panel]")).toHaveCount(4);
  await expect(page.locator(".help")).toContainText("4 of 4 pieces are turned. Set the grain direction");
  await expect(page.locator("[data-grain]")).toHaveCount(0);
  // A shared plan prints its sheets, without the controls and help.
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-card='0'] .tray svg")).toBeVisible();
  await expect(page.getByRole("button", { name: "Done" })).toBeHidden();
  await expect(page.locator(".help details")).toBeHidden();
  await expect(page.locator(".help")).toContainText("Confirm units");
  await page.emulateMedia({ media: "screen" });
  // SVG strokes have no fill area. Click the center of the actual rendered line.
  const path = page.locator('[data-card="0"] [data-line="1"] .hitLine');
  await path.evaluate((node) => node.closest("svg")!.scrollIntoView({ block: "center" }));
  const rect = (await path.boundingBox())!;
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect(page.locator("[data-card='0'] .lineInfo")).toContainText("Vertical");
  await expect(page.locator("[data-card='0'] .lineInfo")).toContainText("10 from left · 12 long");
  await expect(page.locator("[data-card='0'] .lineInfo")).toContainText("30.25 × 12 → 10 × 12 + 20.125 × 12");
  await page.locator("[data-card='0'] .history summary").click();
  await expect(page.locator("[data-card='0'] .readLine")).toHaveCount(3);
  await page.locator("[data-card='0'] .readLine").last().click();
  await expect(page.locator("[data-card='0'] .lineInfo")).toContainText("Cut 03");
  await expect(page.locator(".gPlayer")).toHaveCount(0);
  await page.locator('[data-card="0"] [data-panel="S01-03"]').click();
  // One drawing of the whole sheet: the blade, the measured section and both results.
  await expect(page.locator(".gCount")).toHaveText("Cut 3 of 3");
  await expect(page.locator(".gDrawing .gBlade")).toHaveCount(1);
  await expect(page.locator(".gDrawing .gTag")).toHaveText("10");
  await expect(page.locator(".gMeasure strong")).toHaveText("10");
  await expect(page.getByText("Same setting")).toBeVisible();
  await expect(page.locator(".gChips .gChip.part")).toHaveCount(2);
  await expect(page.locator(".gChips")).toContainText("10 × 12");
  await expect(page.locator(".gDrawing .gFree")).toHaveCount(2);
  await expect(page.locator(".gDrawing .gDone")).toHaveCount(0);
  await expect(page.locator(".gDrawing .picked")).toHaveAttribute("data-panel", "S01-03");
  await expect(page.locator(".gState")).toContainText("Cut 02 comes first");
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.locator(".gPlayer")).toHaveClass(/wide/);
  await page.locator('.gDrawing [data-panel="S01-01"]').click();
  await expect(page.locator(".gCount")).toHaveText("Cut 1 of 3");
  await expect(page.locator(".gDrawing .gFree")).toHaveCount(0);
  // Cut done records it and moves on. Back and Undo reverse it.
  await page.locator(".gMark").click();
  await expect(page.locator(".gCount")).toHaveText("Cut 2 of 3");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".gCount")).toHaveText("Cut 1 of 3");
  await expect(page.locator(".gState")).toContainText("Cut done");
  await page.locator(".gState").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".gState")).toContainText("Not cut yet");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".gCount")).toHaveText("Cut 2 of 3");
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await expect(page.locator(".gPlayer")).not.toHaveClass(/wide/);
  await page.locator(".gSecs input").fill("1");
  await page.locator(".gPlay").click();
  await expect(page.locator(".gCount")).toHaveText("Cut 3 of 3");
  await expect(page.locator(".gPlay")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".gNext")).toBeDisabled();
  await page.getByRole("button", { name: "Parts list" }).click();
  await expect(page.locator("main img")).toHaveCount(0);
  await page.getByRole("button", { name: "All sheets", exact: true }).click();
  await expect(page.locator("[data-card='0'] .mark")).toHaveAccessibleName("Mark sheet 1 cut 1 done");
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
