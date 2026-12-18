import { test, expect } from "@playwright/test";
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";

test("the job opens its panel saw guide in place and retains checks", async ({ page }) => {
  await page.goto("/?examples=cut");
  const open = page.getByRole("button", { name: "Open cut guide" });
  await open.click();
  const guide = page.frameLocator('iframe[title="Sheet cutting instructions"]');
  await expect(guide.locator("article")).toHaveCount(4);
  await guide.locator("#card0 .mark").first().click();
  await expect(guide.locator("#card0 .sheetCount")).toContainText("1 / 4 done");
  await guide.locator("#card0 .sheetOpen").click();
  await expect(guide.locator("#cut")).toHaveValue("1");
  await page.getByText("Back to cut list", { exact: false }).click();
  await open.click();
  await expect(guide.locator("#status")).toContainText("1 of");
  await page.getByText("Back to cut list", { exact: false }).click();
  await page.getByLabel("Cutting method").selectOption("cnc");
  await expect(open).toHaveCount(0);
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
          rotated: false,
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
  await expect(page.locator("#saw .blade")).toHaveAttribute("stroke", "#bd352a");
  await expect(page.locator("#setup")).toHaveText("Repeat setting");
  await expect(page.locator("#outputs")).toContainText("10 × 12");
  await expect(page.locator("#cut")).toHaveValue("2");
  await expect(page.locator("#cutState")).toHaveText("Needs cut 02");
  await expect(page.locator("#check")).toBeDisabled();
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.locator("#player")).toHaveClass(/wide/);
  await page.locator('#drawing [data-panel="S01-01"]').click();
  await expect(page.locator("#cut")).toHaveValue("0");
  await page.locator("#check").check();
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await page.locator("#seconds").fill("1");
  await page.locator("#play").click();
  await expect(page.locator("#cut")).toHaveValue("1");
  await page.locator('#drawing [data-panel="S01-04"]').click();
  await expect(page.locator("#cut")).toHaveValue("2");
  await expect(page.locator("#play")).toHaveAttribute("aria-pressed", "false");
  await page.locator("#parts").click();
  await expect(page.locator("#content img")).toHaveCount(0);
  await page.locator("#sheets").click();
  await expect(page.locator("#card0 .mark")).toHaveAccessibleName("Mark sheet 1 cut 2 done");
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
