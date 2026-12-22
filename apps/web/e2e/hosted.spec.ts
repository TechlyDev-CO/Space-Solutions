import { test, expect } from "@playwright/test";
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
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
  await expect.poll(() => queries.includes("documents id,kind,title,image")).toBe(true);
  await page.getByRole("button", { name: "Type them" }).click();
  await page.getByPlaceholder("6 shelves 14 x 36").fill("6 shelves 14 x 36");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry save" });
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Project details" }).click();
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
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Project details" }).click();
  await expect(page.getByLabel("Phone")).toHaveValue("555");
  await expect(page.getByText(/6 pieces ·/)).toBeVisible();
  await page.getByRole("button", { name: "Back to pieces" }).click();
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

test("hosted render handoff returns a new desktop preview to the open project", async ({ page }) => {
  const jwt = ["{}", JSON.stringify({ sub: "designer", exp: Math.floor(Date.now() / 1000) + 3600 }), "test"]
    .map((text) => Buffer.from(text).toString("base64url"))
    .join(".");
  const preview = "data:image/jpeg;base64," + (await page.screenshot({ type: "jpeg" })).toString("base64");
  const task = {
    id: "work-id",
    projectId: "42",
    shopId: "1",
    shop: "Workshop",
    project: "Office",
    title: "Oak option",
    kind: "render",
    brief: "Use oak",
    member: true,
    assigned: false,
    hasScene: false,
    forMe: false,
    state: "queued",
    ticket: null,
  };
  let resume!: () => void;
  const saving = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let created = false;
  let completed = false;
  await page.route("**/auth/**", (r) =>
    r.fulfill({
      json: r.request().url().includes("/auth/token")
        ? { token: jwt }
        : {
            user: { id: "designer", name: "Designer", email: "user@example.test" },
            session: { id: "test", userId: "designer", expiresAt: new Date(Date.now() + 3600000).toISOString() },
          },
    }),
  );
  await page.route("**/rest/**", async (route) => {
    const req = route.request(),
      name = new URL(req.url()).pathname.split("/").at(-1)!;
    const base = { id: 1, business_id: 1, settings: {}, locks: [] };
    if (name === "access_summary") return route.fulfill({ json: { mode: "company", publish: true, manage: false, links: [], people: [], history: [] } });
    if (name === "request_work") {
      expect(req.postDataJSON()).toEqual({
        pid: 42,
        task_kind: "render",
        heading: "Oak option",
        instructions: "Use oak",
        deadline: null,
        recipient: "",
        drawing: null,
      });
      await saving;
      created = true;
      return route.fulfill({ json: "work-id" });
    }
    const rows: Record<string, unknown[]> = {
      businesses: [{ ...base, name: "Workshop", owner_id: "designer" }],
      clients: [{ ...base, name: "Private contact" }],
      projects: [{ ...base, id: 42, name: "Office", client_id: 1 }],
      memberships: [{ user_id: "designer", role: "owner" }],
      work_inbox: created ? [{ ...task, state: completed ? "done" : "queued" }] : [],
      documents: completed ? [{ id: 73, project_id: 42, kind: "render", title: "Oak option", image: preview }] : [],
    };
    return route.fulfill({ json: rows[name] ?? [] });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Open Office/ }).click();
  await page.getByRole("tab", { name: "Design" }).click();
  await page.getByRole("button", { name: "Request a render" }).click();
  await page.getByLabel("Task title").fill("Oak option");
  await page.getByLabel("Instructions").fill("Use oak");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "New task" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Request render" })).toBeDisabled();
  resume();
  await expect(page.getByText("Use oak")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download connection" }).click();
  const contents = await (await download).createReadStream();
  let config = "";
  for await (const chunk of contents) config += chunk;
  expect(JSON.parse(config)).toEqual({ url: "http://127.0.0.1:4175", key: "test-only" });
  completed = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("button", { name: "View project images" }).click();
  await expect(page.getByRole("checkbox", { name: "Oak option" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Open Office/ }).locator("img")).toHaveAttribute("src", preview);
});

for (const bound of [false, true]) test(bound
  ? "a bound workbook follows the current pieces and retains its exact cut sequence"
  : "an unrelated attachment cannot populate a project cut list", async ({ page }) => {
  const jwt = ["{}", JSON.stringify({ sub: "owner", exp: Math.floor(Date.now() / 1000) + 3600 }), "test"]
    .map((text) => Buffer.from(text).toString("base64url"))
    .join(".");
  const id = randomUUID(),
    key = randomBytes(32),
    nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const plan = {
    version: 1,
    title: "Workbook plan",
    codes: [["P01", "P01", "P01", "P01"]],
    kerf: 0.125,
    trim: 0,
    metric: false,
    sheets: [
      {
        lengthIn: 40.375,
        widthIn: 12,
        placements: [0, 1, 2, 3].map((i) => ({ label: "Shelf", rotated: false, xIn: i * 10.125, yIn: 0, lengthIn: 10, widthIn: 12 })),
        cuts: [10, 20.125, 30.25].map((x) => ({ kind: "through", x1: x, x2: x, y1: 0, y2: 12 })),
      },
    ],
  };
  const packet = Buffer.concat([nonce, cipher.update(JSON.stringify(plan)), cipher.final(), cipher.getAuthTag()]);
  const savedGuide = { id, key: key.toString("base64url"), sheets: 1, panels: 4, cuts: 3, stock: "40.375 × 12" };
  const group = "melamine-34:white";
  const details = { ...emptyChoices(), savedGuide: {...savedGuide, materialKey: bound ? group : undefined},
    ...(bound ? {sheetPick:{[group]:"custom"}, customSheets:{[group]:{lengthIn:40.375,widthIn:12,trimIn:0,cost:null}}} : {}) };
  let failRead = true;
  const saves: Write[] = [];
  await page.route("**/auth/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/auth/token")
        ? { token: jwt }
        : {
            user: { id: "owner", name: "Owner", email: "owner@example.test" },
            session: { id: "test", userId: "owner", expiresAt: new Date(Date.now() + 3600000).toISOString() },
          },
    }),
  );
  await page.route("**/rest/**", async (route) => {
    const request = route.request();
    const table = new URL(request.url()).pathname.split("/").at(-1)!;
    if (table === "read_cut_guide") {
      expect(request.postDataJSON()).toEqual({ tok: id });
      expect(bound).toBe(true);
      if(failRead){ failRead=false; return route.fulfill({ json:null }); }
      return route.fulfill({ json: packet.toString("base64") });
    }
    if (table === "save_cabinet_parts") {
      saves.push(request.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    const base = { id: 1, business_id: 1, settings: {}, locks: [] };
    const tables: Record<string, unknown[]> = {
      businesses: [{ ...base, name: "Shop", owner_id: "owner" }],
      clients: [{ ...base, name: "Customer" }],
      projects: [{ ...base, name: "Workbook job", client_id: 1, job_details: details }],
      parts: bound && new URL(request.url()).searchParams.get("id")==="gt.0" ?
        [{id:1,project_id:1,piece_key:"workbook-P01",label:"P01 Shelf",length_in:10,width_in:12,qty:4,grain:false,band_short:0,band_long:0}] : [],
      memberships: [{ user_id: "owner", role: "owner" }],
    };
    return route.fulfill({ json: tables[table] ?? [] });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Open Workbook job/ }).click({ timeout: 15000 });
  if(bound){
    await page.getByRole("tab",{name:"Cut list"}).click();
    await expect(page.getByRole("button",{name:"Open cut guide"})).toHaveCount(0);
    await page.getByRole("button",{name:"Try again"}).click();
    await expect(page.getByText(/Original layout · Matches/)).toBeVisible();
    await page.getByRole("button",{name:"Open cut guide"}).click();
    const frame=page.frameLocator('iframe[title="Sheet cutting instructions"]');
    await expect(frame.locator("#title")).toHaveText("Workbook plan");
    await expect(frame.locator("#pieceCount")).toHaveText("4");
    await expect(frame.locator("#cutCount")).toHaveText("3");
    await page.getByText("Back to cut list",{exact:false}).click();
    await page.getByRole("tab",{name:"Pieces"}).click();
    await page.getByRole("button",{name:"Type them"}).click();
    await page.getByPlaceholder("6 shelves 14 x 36").fill("1 shelf 10 x 12");
    await page.getByRole("dialog").getByRole("button",{name:"Add",exact:true}).click();
    await page.getByRole("tab",{name:"Cut list"}).click();
    await expect(page.getByText(/Recalculated layout/)).toBeVisible();
    await expect(page.getByText(/^5 pieces ·/).first()).toBeVisible();
    return;
  }
  // No pieces: no cut plan, even though one is attached in the database.
  await expect(page.getByText("panels from another tool")).toHaveCount(0);
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.getByText("Add pieces to see a cut list.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open cut guide" })).toHaveCount(0);
  // Adding pieces makes the plan; adding more updates it; removing them all clears it.
  for (const line of ["2 shelves 14 x 36", "4 sides 23 x 30"]) {
    await page.getByRole("tab", { name: "Pieces" }).click();
    await page.getByRole("button", { name: "Type them" }).click();
    await page.getByPlaceholder("6 shelves 14 x 36").fill(line);
    await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("tab", { name: "Cut list" }).click();
    await expect(page.getByText(line.startsWith("2") ? /^2 pieces ·/ : /^6 pieces ·/).first()).toBeVisible();
  }
  await page.getByRole("tab", { name: "Pieces" }).click();
  while (await page.getByRole("button", { name: "Remove", exact: true }).count())
    await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.getByText("Add pieces to see a cut list.")).toBeVisible();
  // A null pieces value means "unchanged"; require an explicit empty list.
  await expect.poll(() => saves.filter((save) => save.pieces !== null).at(-1)?.pieces).toEqual([]);
});

function emptyChoices() {
  return {
    quoteName: "",
    phone: "",
    address: "",
    boxMaterialId: "",
    boxColorId: "",
    frontsSame: true,
    frontMaterialId: "",
    frontColorId: "",
    pieces: {},
    hardware: [],
    sheetPick: {},
    customSheets: {},
  };
}
