import { test, expect, type Page } from "@playwright/test";

async function start(page: Page, mode: RegExp) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("button", { name: mode }).click();
  await page.getByLabel("Project name").fill("Library wall");
  await page.getByLabel("Client name").fill("Sample client");
  await page.getByRole("button", { name: "Create project" }).click();
}

test("import to multi-sheet cut plan, rates and a client-only quote", async ({ page }) => {
  await start(page, /^Import Cabinet Vision/);
  const input = page.getByLabel("Cabinet export");
  await input.setInputFiles({
    name: "parts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("part,length,width,qty\nShelf,80,30,3\nBad,4,0,1"),
  });
  await expect(page.getByText(/Row 3 needs/)).toBeVisible();
  await input.setInputFiles({
    name: "parts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("part,length,width,qty\nShelf,80,30,3"),
  });
  await page.getByRole("button", { name: "Next: Cut list" }).click();
  await expect(page.getByText("Imported from parts.csv")).toBeVisible();
  await expect(page.frameLocator('iframe[title="Sheet layouts"]').locator(".sheetgrid article")).toHaveCount(3);
  await page.getByRole("button", { name: "One sheet" }).click();
  const sheet = page.getByLabel("Sheet number");
  await expect(sheet.locator("option")).toHaveCount(3);
  await sheet.selectOption("2");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("Sheet 3 of 3")).toBeVisible();
  await expect(page.getByText(/per sheet\./).last()).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Next cut", exact: true }).click();
  await expect(page.getByText(/Cut 1 of/)).toBeVisible();
  await page.getByRole("button", { name: "Next: Cost & Joist" }).click();
  await expect(page.getByText(/Partial total/)).toBeVisible();
  for (const [label, rate] of [
    ["Labor ($/hour)", "40"],
    ["Minutes per cut", "2"],
    ["Minutes per piece", "3"],
    ["Markup on cost", "25"],
    ["Discount (%)", "0"],
    ["Booking deposit (%)", "50"],
    ["Sales tax (%)", "0"],
  ]) {
    if (label === "Discount (%)") {
      await page.getByRole("button", { name: /Enter missing rates/ }).click();
      await expect(page.getByLabel(label)).toBeFocused();
      await expect(page.getByLabel("Booking deposit (%)")).toHaveAttribute("placeholder", "Optional");
    }
    const field = page.getByLabel(label);
    await field.fill(rate);
    await field.blur();
  }
  await expect(page.getByText(/Deposit \(50%\):/)).toBeVisible();
  await expect(page.getByText(/Suggested sale/)).toBeVisible();
  await page.getByText("Cost per piece").click();
  await expect(page.getByRole("cell", { name: "Shelf", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Design" }).click();
  await page
    .locator('input[name="image"]')
    .setInputFiles({ name: "View.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.getByRole("button", { name: "Save image" }).click();
  await expect(page.getByRole("article").getByText("View.png", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Client quote" }).click();
  await page.getByLabel("Include View.png").check();
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Quote PDF" }).click();
  const bytes = await (await pdf).createReadStream();
  let body = "";
  for await (const chunk of bytes) body += chunk;
  expect(body).toContain("Cabinets:");
  expect(body).toContain("Deposit");
  expect(body).not.toMatch(/labor|markup|sheets|buying/i);
  await page.getByRole("button", { name: "Create client link" }).click();
  const link = page.locator('a[href*="?quote="]');
  await expect(link).toBeVisible();
  await page.goto((await link.getAttribute("href"))!);
  await expect(page.getByRole("heading", { name: "Library wall" })).toBeVisible();
  await expect(page.getByRole("img", { name: "View.png" })).toBeVisible();
  await expect(page.getByText(/labor|markup|sheets|buying|parts\.csv/i)).toHaveCount(0);
  await expect(page.getByText(/Deposit \(50%\):/)).toBeVisible();
  await page.getByLabel("Your name").fill("Test");
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Accepted by Test.")).toBeVisible();
});

test("AI suggests a layout inside measured bounds and waits for review", async ({ page }) => {
  const layout = { count: 3, shelves: 4, doors: false, explanation: "Three even bays" };
  await page.route("https://api.anthropic.com/v1/messages", async (route) => {
    const request = JSON.parse(route.request().postData() ?? "{}") as { tools?: Array<{ name: string }> };
    // The AI SDK asks either through a "json" tool or through a structured text answer.
    const viaTool = request.tools?.some((tool) => tool.name === "json");
    await route.fulfill({
      json: {
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: viaTool
          ? [{ type: "tool_use", id: "toolu_1", name: "json", input: layout }]
          : [{ type: "text", text: JSON.stringify(layout) }],
        stop_reason: viaTool ? "tool_use" : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    });
  });
  await page.addInitScript(() =>
    sessionStorage.setItem(
      "cabinet-studio-ai:local",
      JSON.stringify({ provider: "anthropic", key: "test-only", model: "claude-opus-5-5", label: "Anthropic (Claude)", remember: false }),
    ),
  );
  await start(page, /^Design cabinets/);
  await page.getByRole("button", { name: "Preview my layout" }).click();
  await expect(page.getByText(/Enter positive dimensions/)).toBeVisible();
  for (const [label, n] of [
    ["Run width", "90"],
    ["Case height", "72"],
    ["Case depth", "16"],
    ["Room depth", "132"],
    ["What should fit", "Books"],
  ])
    await page.getByLabel(label).fill(n);
  await page.getByRole("button", { name: "Suggest layout with AI" }).click();
  await expect(page.getByText("Three even bays")).toBeVisible();
  await expect(page.getByText("90″ run")).toBeAttached();
  await expect(page.getByText(/0 pieces · 0 sheets/)).toBeVisible();
  await page.getByRole("button", { name: "Create 27 pieces" }).click();
  await page.reload();
  await page.getByRole("button", { name: /Open Library wall/ }).click();
  await expect(page.getByText(/27 pieces ·/)).toBeVisible();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByText("90″ run")).toBeAttached();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export for Cabinet Studio Desktop" }).click();
  const stream = await (await download).createReadStream();
  let raw = "";
  for await (const chunk of stream) raw += chunk;
  expect(JSON.parse(raw).panels).toHaveLength(27);
  expect(raw).not.toContain("test-only");
  await page.getByRole("button", { name: "Create view-only link" }).click();
  const link = await page.locator('a[href*="?view="]').getAttribute("href");
  const guest = await page.context().newPage();
  await guest.goto(link!);
  await expect(guest.getByText("90″ run")).toBeAttached();
  await expect(guest.getByText(/price|labor|markup|sample client/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Revoke link" }).click();
  await guest.reload();
  await expect(guest.getByText(/view is unavailable/)).toBeVisible();
  await guest.close();
  await page.getByRole("tab", { name: "Pieces" }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await expect(page.getByText(/no longer match the layout/)).toBeVisible();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByText("90″ run")).toHaveCount(0);
  await page.getByRole("button", { name: "Keep pieces only" }).click();
  await expect(page.getByText(/26 pieces ·/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("oversized parts block sharing", async ({ page }) => {
  await start(page, /^Import Cabinet Vision/);
  await page.getByLabel("Cabinet export").setInputFiles({
    name: "parts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("part,length,width,qty\nOversize,122,60,1"),
  });
  await page.getByRole("tab", { name: "Cost & Joist" }).click();
  await expect(page.getByText(/Fit every piece/)).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Client quote" }).click();
  await expect(page.getByRole("button", { name: "Create client link" })).toBeDisabled();
});

test("Cabinet Vision CUT separates panel quantities from hardware", async ({ page }) => {
  await start(page, /^Import Cabinet Vision/);
  const row = (hardware: boolean) => {
    const fields = Array(46).fill("0");
    Object.assign(fields, {
      0: "J100",
      1: "1",
      2: "2",
      3: "7",
      4: hardware ? "4" : "2",
      5: hardware ? "0" : "23.25",
      7: hardware ? "0" : "30",
      9: hardware ? "0" : "0.75",
      11: "P1",
      12: hardware ? "Hinge 110" : "Side",
      13: "M1",
      14: hardware ? "Hinge" : "Sample oak",
      15: "1",
      16: "2",
      17: "1",
      23: hardware ? "4" : "0",
      27: "Base 30",
      31: "Kitchen",
    });
    return fields.join(",");
  };
  await page.getByLabel("CUT source units").selectOption("in");
  await page
    .getByLabel("Cabinet export")
    .setInputFiles({ name: "job.cut", mimeType: "text/plain", buffer: Buffer.from([row(false), row(true)].join("\n")) });
  await expect(page.getByText("1 part row, 1 hardware line.")).toBeVisible();
  await page.getByLabel(/Sample oak/).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add pieces", exact: true }).click();
  await expect(page.getByText(/2 pieces · 1 sheets?/)).toBeVisible();
  await page.getByRole("tab", { name: "Cost & Joist" }).click();
  await expect(page.getByText(/Hinge 110/).first()).toBeVisible();
});

test("detailed renders are reduced to a shareable image", async ({ page }) => {
  await start(page, /^Enter pieces manually/);
  await page.getByRole("tab", { name: "Design" }).click();
  await page.locator('input[name="image"]').evaluate(async (input: HTMLInputElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1000;
    const ctx = canvas.getContext("2d")!;
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    let seed = 17;
    for (let i = 0; i < pixels.data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
    }
    ctx.putImageData(pixels, 0, 0);
    if (canvas.toDataURL("image/jpeg", 0.8).length <= 400000) throw Error("Expected an oversize preview");
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((image) => resolve(image!)));
    const files = new DataTransfer();
    files.items.add(new File([blob], "Detailed.png", { type: "image/png" }));
    input.files = files.files;
  });
  await page.getByRole("button", { name: "Save image" }).click();
  const preview = page.getByRole("article").filter({ hasText: "Detailed.png" }).locator("img");
  await expect(preview).toBeVisible();
  expect((await preview.getAttribute("src"))!.length).toBeLessThanOrEqual(400000);
});
