import { test, expect } from "@playwright/test";
import type { JobPart } from "@cabinet-studio/shop";
import type { JobDetails } from "../src/book";

type Write = { pieces: JobPart[] | null; choices: JobDetails };

// Run the actual Amplify client against intercepted HTTP responses. The ordinary preview has no backend.
test.use({ baseURL: "http://127.0.0.1:4175" });
test("hosted edits survive a failed save and reload", async ({ page }) => {
  const jwt = ["{}", JSON.stringify({ sub: "designer", exp: Math.floor(Date.now() / 1000) + 3600 }), "test"]
    .map((text) => Buffer.from(text).toString("base64url"))
    .join(".");
  const saves: Write[] = [];
  let stored: Write | undefined;
  let offline = true;
  const catalogWrites: string[] = [];
  const queries: string[] = [];
  await page.route("**/auth/**", async (route) => {
    const token = route.request().url().includes("/auth/token");
    await route.fulfill({
      json: token
        ? { token: jwt }
        : {
            user: { id: "designer", name: "Designer", email: "user@example.test" },
            session: { id: "test", userId: "designer", expiresAt: new Date(Date.now() + 3600000).toISOString() },
          },
    });
  });
  await page.route("**/rest/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").at(-1)!;
    if (table === "save_cabinet_parts") {
      const body = request.postDataJSON();
      saves.push(body);
      if (offline) return route.fulfill({ status: 400, json: { message: "Simulated failed write" } });
      stored = { ...body, pieces: body.pieces ?? stored?.pieces };
      return route.fulfill({ status: 204 });
    }
    if (table === "businesses" && request.method() !== "GET") catalogWrites.push(request.method());
    queries.push(table + " " + url.searchParams.get("select"));
    const base = { id: 1, business_id: 1, settings: {}, locks: [] };
    const tables: Record<string, unknown[]> = {
      businesses: [{ ...base, name: "Shop", owner_id: "owner" }],
      clients: [{ ...base, name: "Customer" }],
      projects: [{ ...base, name: "Library", client_id: 1, job_details: stored?.choices }],
      memberships: [{ user_id: "designer", role: "member" }],
      parts:
        url.searchParams.get("id") === "gt.0"
          ? (stored?.pieces ?? []).map((part, index) => ({
              id: index + 1,
              piece_key: part.id,
              project_id: 1,
              label: part.label,
              length_in: part.lengthIn,
              width_in: part.widthIn,
              grain: part.grain,
              qty: part.qty,
              band_long: part.bandLong,
              band_short: part.bandShort,
            }))
          : [],
    };
    return route.fulfill({ json: tables[table] ?? [] });
  });
  await page.goto("/");
  const open = page.getByRole("button", { name: /Open Library/ });
  await expect(open).toBeVisible({ timeout: 15000 });
  expect(queries.some((q) => q.includes("image") || q.includes("snapshot"))).toBe(false);
  await open.click();
  await expect.poll(() => queries.includes("documents id,image")).toBe(true);
  await page.getByRole("button", { name: "Next: Pieces" }).click();
  await page.getByRole("button", { name: "Type them" }).click();
  await page.getByPlaceholder("6 shelves 14 x 36").fill("6 shelves 14 x 36");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry save" });
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.getByRole("navigation", { name: "Cabinet job" }).getByRole("button", { name: "Customer" }).click();
  await page.getByLabel("Phone").fill("555");
  await expect.poll(() => saves.length).toBe(2);
  await expect(retry).toBeVisible();
  expect(saves[1].pieces).toEqual(saves[0].pieces);
  offline = false;
  await retry.click();
  await expect.poll(() => stored?.choices.phone).toBe("555");
  await expect(page.locator(".saving")).toHaveCount(0);
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.reload();
  await open.click();
  await expect(page.getByLabel("Phone")).toHaveValue("555");
  await expect(page.getByText(/6 pieces ·/)).toBeVisible();
  await page.getByRole("button", { name: "Next: Pieces" }).click();
  await page.getByRole("button", { name: "Import a file" }).click();
  const fields = Array(46).fill("0");
  Object.assign(fields, {
    0: "J100",
    1: "1",
    2: "2",
    3: "7",
    4: "2",
    5: "23.25",
    7: "30",
    9: "0.75",
    11: "P1",
    12: "Side",
    13: "M1",
    14: "New oak",
    15: "1",
    16: "2",
    17: "1",
    27: "Base 30",
    31: "Kitchen",
  });
  await page.getByLabel("CUT source units").selectOption("in");
  await page
    .getByLabel("Cabinet export")
    .setInputFiles({ name: "job.cut", mimeType: "text/plain", buffer: Buffer.from(fields.join(",")) });
  await page.getByLabel(/New oak/).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add pieces", exact: true }).click();
  await expect.poll(() => stored?.pieces?.length).toBe(2);
  await expect(page.locator(".saving")).toHaveCount(0);
  expect(Object.values(stored!.choices.pieces)).toContainEqual(
    expect.objectContaining({ materialId: "melamine-34", colorId: "white" }),
  );
  expect(catalogWrites).toEqual([]);
});
