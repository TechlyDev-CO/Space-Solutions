import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({ baseURL: "http://127.0.0.1:4175" });
test("project manager limits designers, publishes a protected file, and retires its link", async ({
  page,
  context,
}) => {
  const jwt = ["{}", JSON.stringify({ sub: "owner", exp: Math.floor(Date.now() / 1000) + 3600 }), "test"]
    .map((s) => Buffer.from(s).toString("base64url"))
    .join(".");
  const summary = {
    manage: true,
    publish: true,
    version: 0,
    mode: "private",
    people: [{ id: "designer", role: "member", included: false, share: false }],
    links: [] as { token: string; label: string; kind: string; expires: string; locked: boolean }[],
    history: [],
    offers: [{ id: "8", name: "Original estimate" }],
  };
  const photo = "data:image/jpeg;base64," + (await page.screenshot({ type: "jpeg" })).toString("base64");
  let publication: { snapshot: unknown; passphrase: string; lifetime: number; files: boolean };
  const pass = "twelve sample characters";
  await context.route("**/auth/**", (r) =>
    r.fulfill({
      json: r.request().url().includes("/auth/token")
        ? { token: jwt }
        : {
            user: { id: "owner", email: "owner@example.test" },
            session: { id: "test", userId: "owner", expiresAt: new Date(Date.now() + 3600000).toISOString() },
          },
    }),
  );
  await context.route("**/rest/**", async (r) => {
    const req = r.request(),
      table = new URL(req.url()).pathname.split("/").at(-1)!;
    const row = { id: 1, business_id: 1, settings: {}, locks: [] };
    const rows: Record<string, unknown> = {
      businesses: [{ ...row, name: "Shop", owner_id: "owner" }],
      clients: [{ ...row, name: "Client" }],
      projects: [{ ...row, name: "Alcove", client_id: 1 }],
      documents: [{ id: 7, project_id: 1, kind: "render", title: "Oak preview", image: photo }],
      quotes: [
        {
          id: 8,
          project_id: 1,
          status: "sent",
          token: "internal",
          snapshot: {
            quote: { projectName: "Original estimate", totalCents: 15000, lines: [] },
            documents: [],
            scene: {
              run: {
                width: 72,
                height: 34,
                depth: 24,
                roomDepth: 100,
                count: 2,
                shelves: 1,
                doors: true,
                thickness: 0.75,
              },
              box: { name: "White", color: "#ffffff" },
              front: { name: "Oak", color: "#bca986" },
            },
          },
        },
      ],
      access_summary: summary,
    };
    if (table === "set_project_access") {
      expect(req.postDataJSON()).toEqual({
        pid: 1,
        prior: 0,
        audience: "selected",
        people: [{ id: "designer", share: false }],
      });
      summary.mode = "selected";
      summary.version++;
      summary.people[0].included = true;
      return r.fulfill({ status: 204 });
    }
    if (table === "share_resource") {
      if (req.postDataJSON().category === "existing_quote") {
        expect(req.postDataJSON().snapshot).toEqual({ quoteId: "8" });
        summary.offers = [];
        return r.fulfill({ json: randomUUID() });
      }
      publication = req.postDataJSON();
      expect(publication.passphrase).toEqual(pass);
      expect(publication.lifetime).toBe(7);
      expect(publication.files).toBe(false);
      const token = randomUUID();
      summary.links.push({ token, label: "Oak preview", kind: "image", expires: "2030-01-01", locked: true });
      return r.fulfill({ json: token });
    }
    if (table === "open_resource") {
      const body = req.postDataJSON();
      return r.fulfill({
        json:
          body.tok !== summary.links[0]?.token
            ? null
            : body.passphrase === pass
              ? { kind: "image", snapshot: publication.snapshot, comments: false, downloads: false }
              : { locked: true },
      });
    }
    if (table === "change_link") {
      const { current_token, regenerate } = req.postDataJSON();
      expect(current_token).toBe(summary.links[0].token);
      if (regenerate) summary.links[0].token = randomUUID();
      else summary.links = [];
      return r.fulfill({ json: current_token });
    }
    return r.fulfill({ json: rows[table] ?? [] });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Open Alcove/ }).click();
  const manage = page.getByRole("button", { name: "Manage access" });
  await manage.click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByLabel("Project access")).toHaveValue("private");
  await modal.getByLabel("Project access").selectOption("selected");
  await modal.getByLabel("designer", { exact: true }).check();
  await modal.getByRole("button", { name: "Save changes" }).click();
  await expect(modal.getByRole("status")).toContainText("saved");
  await modal.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Files" }).click();
  await page.getByRole("button", { name: "Share image" }).click();
  await modal.getByText("Preview what they’ll see").click();
  await expect(modal.getByRole("img")).toBeVisible();
  expect(await modal.getByRole("img").evaluate((node) => node.closest("form") === null)).toBe(true);
  await modal.getByLabel("Require a password").check();
  await modal.getByLabel("Link password").fill(pass);
  await modal.getByRole("button", { name: "Create shared link" }).click();
  const address = await modal.getByRole("link").getAttribute("href");
  expect(address).not.toContain(pass);
  const guest = await context.newPage();
  await guest.goto(address!);
  await expect(guest.getByRole("img")).toHaveCount(0);
  await guest.getByLabel("Link password").fill(pass);
  await guest.getByRole("button", { name: "Open link" }).click();
  await expect(guest.getByRole("img")).toBeVisible();
  await expect(guest.getByLabel("Link password")).toHaveCount(0);
  await expect(guest.getByRole("link", { name: /Download/ })).toHaveCount(0);
  await modal.getByRole("button", { name: "Done" }).click();
  await manage.click();
  await modal.getByRole("button", { name: "Links" }).click();
  page.on("dialog", (d) => d.accept());
  await modal.getByRole("button", { name: "Regenerate link" }).click();
  await expect(modal.getByRole("status")).toContainText("Old link disabled");
  await guest.reload();
  await expect(guest.getByRole("alert")).toContainText("unavailable");
  await modal.getByRole("button", { name: "Revoke link" }).click();
  await expect(modal.getByRole("status")).toContainText("revoked");
  await expect(modal.getByText(/No active links/)).toBeVisible();
  await guest.close();

  await modal.getByRole("button", { name: /Reissue quote #8/ }).click();
  const preview = page.getByRole("dialog", { name: "Share outside the project" });
  await preview.getByText("Preview what they’ll see").click();
  await expect(preview.getByText("$150.00")).toBeVisible();
  await preview.getByRole("button", { name: "3D walkthrough" }).click();
  await expect(preview.getByLabel("Walk left or right")).toBeVisible();
  const save = preview.getByRole("button", { name: "Save view" });
  await expect(save).toHaveCount(0);
  await preview.getByLabel("Show download buttons").check();
  await expect(save).toHaveAttribute("type", "button");
  expect(await save.evaluate((node) => node.closest("form") === null)).toBe(true);
  await save.click();
  await expect(preview).toBeVisible();
  expect(summary.offers).toHaveLength(1);
  await preview.getByRole("button", { name: "Create shared link" }).click();
  await page.getByRole("dialog", { name: "Link created" }).getByRole("button", { name: "Done" }).click();
  await expect(modal.getByRole("button", { name: /Reissue quote #8/ })).toHaveCount(0);
});

test("a filtered sample deletion stops the reset before any replacements are created", async ({ page }) => {
  const writes: string[] = [];
  await page.route("**/auth/**", (r) => r.fulfill({ json: null }));
  await page.route("**/rest/**", (r) => {
    const req = r.request();
    if (req.method() !== "GET") writes.push(req.method());
    if (req.method() === "DELETE") {
      const query = new URL(req.url()).searchParams;
      expect(query.get("business_id")).toBe("eq.1");
      expect(query.get("id")).toBe("eq.5");
      expect(query.get("select")).toBe("id");
    }
    return r.fulfill({ json: req.method() === "GET" ? [{ id: 5, name: "Sample kitchen" }] : [] });
  });
  await page.goto("/");
  const failure = await page.evaluate(async (path) => {
    const { resetSample } = await import(path);
    return resetSample("1").then(
      () => "",
      (error: Error) => error.message,
    );
  }, "/src/api.ts");
  expect(failure).toContain("no longer have permission");
  expect(writes).toEqual(["DELETE"]);
});
