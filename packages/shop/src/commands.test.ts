import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { breakdownCsv, spreadsheetXml } from "./output.js";
import { callCommand, COMMANDS, commandTools, emptySession } from "./commands.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("commands", () => {
  it("adds a piece for a person and refuses a bad one", () => {
    let session = emptySession();
    session = callCommand(session, "jobs.create", { id: "k", name: "Kitchen" }, "you").session;
    const added = callCommand(session, "pieces.add", { jobId: "k", label: "shelf", lengthIn: 30, widthIn: 14, qty: 4 }, "you");
    expect(added.ok).toBe(true);
    expect(added.session.jobs[0].parts).toHaveLength(1);
    const bad = callCommand(added.session, "pieces.add", { jobId: "k", label: "x", lengthIn: 0, widthIn: 1, qty: 1 }, "you");
    expect(bad.ok).toBe(false);
  });

  it("preserves surviving IDs and never duplicates caller-supplied IDs", () => {
    let session = callCommand(emptySession(), "jobs.create", { id: "k" }, "you").session;
    const piece = { jobId: "k", lengthIn: 30, widthIn: 14, qty: 1 };
    for (const partId of ["part-1", "part-2", "part-3"]) {
      session = callCommand(session, "pieces.add", { ...piece, partId }, "you").session;
    }
    session = callCommand(session, "pieces.remove", { jobId: "k", partId: "part-1" }, "you").session;
    session = callCommand(session, "pieces.add", { ...piece, approved: true }, "claude").session;
    const ids = session.jobs[0].parts.map(part => part.id);
    expect(ids.slice(0, 2)).toEqual(["part-2", "part-3"]);
    expect(new Set(ids).size).toBe(3);
    expect(callCommand(session, "pieces.add", { ...piece, partId: "part-2" }, "you").ok).toBe(false);
  });

  it("asks before an agent writes, and always asks before a quote is sent", () => {
    let session = emptySession();
    session = callCommand(session, "jobs.create", { id: "k" }, "you").session;
    const asked = callCommand(session, "pieces.add", { jobId: "k", label: "rail", lengthIn: 18, widthIn: 4, qty: 2 }, "claude");
    expect(asked.pending?.command).toBe("pieces.add");
    expect(asked.session.jobs[0].parts).toHaveLength(0);
    const approved = callCommand(session, "pieces.add", { ...asked.pending!.args, approved: true }, "claude");
    expect(approved.session.jobs[0].parts).toHaveLength(1);
    const send = callCommand(approved.session, "quote.send", { jobId: "k" }, "you");
    expect(send.ok).toBe(true);
    const agentSend = callCommand(approved.session, "quote.send", { jobId: "k" }, "claude");
    expect(agentSend.pending?.command).toBe("quote.send");
    expect(agentSend.session.quotes.every((quote) => quote.status !== "sent")).toBe(true);
  });

  it("queues a render and refuses a cvj", () => {
    let session = emptySession();
    session = callCommand(session, "jobs.create", { id: "k" }, "you").session;
    const render = callCommand(session, "render.scene", { jobId: "k" }, "you");
    expect(render.ok).toBe(true);
    expect(render.session.queue[0].note).toMatch(/paired/);
    const cvj = callCommand(session, "import.cabinet_vision", { jobId: "k", filename: "job.cvj", text: "" }, "you");
    expect(cvj.ok).toBe(false);
    expect(String((cvj.result as { error: string }).error)).toMatch(/\.cvj/);
  });

  it("turns a group off for agents", () => {
    let session = emptySession();
    session.permissions.pieces = "off";
    session = callCommand(session, "jobs.create", { id: "k" }, "you").session;
    const refused = callCommand(session, "pieces.add", { jobId: "k", label: "a", lengthIn: 1, widthIn: 1, qty: 1, approved: true }, "claude");
    expect(refused.ok).toBe(false);
  });

  it("lists the same tools the MCP server exposes", () => {
    const tools = commandTools();
    expect(tools.map((tool) => tool.name)).toEqual(COMMANDS.map((command) => command.name));
    const add = tools.find((tool) => tool.name === "pieces.add");
    expect(add?.inputSchema.required).toContain("jobId");
    expect(add?.inputSchema.properties).toHaveProperty("lengthIn");
    const mcp = readFileSync(join(root, "tools/mcp-server.mjs"), "utf8");
    expect(mcp).toContain("commandTools");
    const listed = execFileSync(process.execPath, ["--experimental-strip-types", "tools/mcp-smoke.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(listed.trim().split("\n")).toEqual(COMMANDS.map((command) => command.name));
  });

  it("requires every screen action the job uses to be a command", () => {
    const files = [
      "apps/web/src/job/PiecesStep.tsx",
      "apps/web/src/job/ImportPanel.tsx",
      "apps/web/src/job/CutStep.tsx",
      "apps/web/src/job/SendStep.tsx",
      "apps/web/src/job/JobFlow.tsx",
      "apps/web/src/job/MaterialsScreen.tsx",
      "apps/web/src/expert.tsx",
    ].map((file) => readFileSync(join(root, file), "utf8")).join("\n");
    const used = [...files.matchAll(/checkCommand\("([^"]+)"/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(5);
    for (const name of used) expect(COMMANDS.map((command) => command.name)).toContain(name);
    for (const required of ["pieces.add", "pieces.remove", "materials.set_price", "settings.set", "quote.send", "cutlist.run", "import.file"]) {
      expect(used).toContain(required);
    }
  });
});

describe("exports", () => {
  it("leaves a missing amount blank in the csv and the workbook", () => {
    const csv = breakdownCsv([{ label: "Tax", amount: null, source: "Quote" }]);
    expect(csv).toContain("Tax,,Quote");
    const xml = spreadsheetXml("Quote", [["Tax", ""]]);
    expect(xml).toContain('ss:Type="String"');
    expect(xml).not.toContain(">0<");
  });
});
