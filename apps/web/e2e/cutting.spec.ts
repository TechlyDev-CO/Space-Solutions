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
  await page.locator('#card0 [data-panel="S01-03"]').click();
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
