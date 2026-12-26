import { expect, test } from "@playwright/test";

test("design lists repeated pictures once", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open project" }).click();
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
  await page.getByRole("button", { name: "Open project" }).click();
  await expect(page.getByRole("heading", { name: "Sample kitchen" })).toBeVisible();
  const side = page.getByRole("listitem").filter({ hasText: "B1-Side-L" });
  await expect(side).toContainText("30 1/2 in × 23 1/4 in");
  await page.getByRole("button", { name: "Next: Cut list" }).click();
  await expect(page.getByRole("heading", { name: "Cut list" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Melamine 3\/4, White/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Melamine 3\/4, Maple/ })).toBeVisible();
  await page.getByRole("button", { name: "Next: Cost & Joist" }).click();
  await expect(page.getByRole("heading", { name: "Cost" })).toBeVisible();
  await expect(page.getByText("Make it")).toBeVisible();
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();
});

test("a cabinet job accepts a typed piece", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("button", { name: "Simple" })).toBeVisible();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Project details" }).click();
  await expect(page.getByText("Quote name")).toBeVisible();
  await page.getByRole("button", { name: "Back to pieces" }).click();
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
  const shelf = page.getByRole("listitem").filter({hasText:"Adjustable (Standard)"}).last();
  await shelf.getByRole("button", {name:"Edit", exact:true}).click();
  await shelf.getByLabel("Long edges banded").selectOption("2");
  await shelf.getByLabel("Keep the grain direction").check();
  await shelf.getByLabel("Name", {exact:true}).fill("Maple shelf");
  await shelf.getByLabel("Name", {exact:true}).blur();
  await page.getByRole("button", {name:"Excel view"}).click();
  await page.getByRole("textbox", { name: "Adjustable (Standard)" }).first().fill("5");
  await page.getByRole("button", {name:"List", exact:true}).click();
  const edited = page.getByRole("listitem").filter({hasText:"Maple shelf"}).last();
  await expect(edited.getByRole("textbox", {name:"Quantity of Maple shelf"})).toHaveValue("5");
  await expect(edited.getByRole("button", {name:/follows the grain/})).toHaveAttribute("aria-pressed","true");
  await expect(edited.getByLabel("Long edges banded")).toHaveValue("2");
  await expect(page.getByRole("button", { name: "Next: Cut list" })).toBeVisible();
});

/** One Anthropic streaming answer, as server-sent events. */
function anthropicStream(blocks: Array<{ type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown }>) {
  const events: Array<[string, unknown]> = [
    ["message_start", { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
  ];
  blocks.forEach((block, index) => {
    if (block.type === "text") {
      events.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }]);
      events.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } }]);
    } else {
      events.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } }]);
      events.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } }]);
    }
    events.push(["content_block_stop", { type: "content_block_stop", index }]);
  });
  const stop = blocks.some((block) => block.type === "tool_use") ? "tool_use" : "end_turn";
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }]);
  events.push(["message_stop", { type: "message_stop" }]);
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
}

const anthropicConnection = JSON.stringify({ provider: "anthropic", key: "test-key", model: "claude-opus-5-5", label: "Anthropic (Claude)", remember: false });

test("ask ai streams, reads an attached file and asks before a change", async ({ page }) => {
  const bodies: string[] = [];
  await page.route("https://api.anthropic.com/v1/messages", async (route) => {
    const body = route.request().postData() ?? "";
    bodies.push(body);
    const headers = route.request().headers();
    expect(headers["x-api-key"]).toBe("test-key");
    const jobId = /Its id is ([^\s.]+)\./.exec(body)?.[1] ?? "";
    const blocks =
      bodies.length === 1
        ? [
            { type: "text" as const, text: "I'll add the shelf from your file." },
            { type: "tool_use" as const, id: "toolu_1", name: "pieces__add", input: { jobId, label: "Test shelf", lengthIn: 30, widthIn: 11, qty: 2, approved: true } },
          ]
        : [{ type: "text" as const, text: "Added 2 test shelves." }];
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: anthropicStream(blocks) });
  });
  await page.addInitScript((value) => sessionStorage.setItem("cabinet-studio-ai:local", value), anthropicConnection);
  await page.goto("/");
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("button", { name: "Ask AI" }).click();
  const panel = page.getByRole("complementary", { name: "Ask AI" });
  await expect(panel).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Attach files" }).click();
  await (await chooser).setFiles({ name: "cutlist.csv", mimeType: "text/csv", buffer: Buffer.from("label,qty,length,width\nTest shelf,2,30,11\n") });
  await expect(panel.getByText("cutlist.csv")).toBeVisible();
  await panel.getByLabel("Message").fill("Add the shelf from this file");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel.getByText("I'll add the shelf from your file.")).toBeVisible();
  expect(bodies[0]).toContain("Test shelf,2,30,11");
  expect(bodies[0]).toContain('"name":"pieces__add"');
  const card = panel.getByRole("article", { name: "Approve add pieces?" });
  await expect(card).toBeVisible();
  await expect(card.getByText(/label: Test shelf/)).toBeVisible();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText("Added 2 test shelves.")).toBeVisible();
  expect(bodies[1]).toContain("The person approved pieces.add.");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Test shelf").first()).toBeVisible();
});

test("ask ai without a connection offers to connect", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("button", { name: "Ask AI" }).click();
  const panel = page.getByRole("complementary", { name: "Ask AI" });
  await expect(panel.getByLabel("Message")).toHaveCount(0);
  await panel.getByRole("button", { name: "Connect your AI" }).click();
  await expect(page.getByRole("dialog", { name: "Connect your AI" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  const wide = (page.viewportSize()?.width ?? 0) >= 1000;
  if (wide) await expect(page.getByRole("button", { name: "Next: Cut list" })).toBeVisible();
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("complementary", { name: "Ask AI" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next: Cut list" })).toBeVisible();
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
  await page.getByRole("button", { name: /Open Sample from MCP/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "MCP-Shelf" })).toContainText("34 1/2 in × 24 in");
  await page.getByRole("tab", { name: "Design" }).click();
  await expect(page.getByRole("article").getByText("Floor plan", { exact: true })).toBeVisible();
});

test("the shop opens the price book, a backup, and every setting", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Expert", exact: true }).click();
  if ((page.viewportSize()?.width ?? 0) < 780) await page.locator("#site-menu").getByRole("button", { name: "Materials & rates" }).click();
  else await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "Materials & rates" }).click();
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
