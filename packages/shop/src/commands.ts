import { colladaToJobParts, importCollada, priceColladaHardware, type HardwarePrice } from "./cvcollada.js";
import { isCvCustomCsv, parseCvCustomCsv } from "./cvcustom.js";
import { parseCutFile } from "./cvparse.js";
import { cvRowsToJobParts, type SavedMapping } from "./cvmap.js";
import { parseParts, type JobPart } from "./parts.js";

export type CommandEffect = "read" | "write" | "send" | "queue";
export type Permission = "allow" | "ask" | "off";

export interface CommandSpec {
  name: string;
  group: string;
  effect: CommandEffect;
  description: string;
}

/** Every app action. The UI and the MCP server both call these names. */
export const COMMANDS: CommandSpec[] = [
  { name: "jobs.list", group: "read", effect: "read", description: "List the jobs in this shop." },
  { name: "jobs.get", group: "read", effect: "read", description: "Read one job, its pieces, and its total." },
  { name: "jobs.create", group: "jobs", effect: "write", description: "Create a job." },
  { name: "jobs.update", group: "jobs", effect: "write", description: "Rename a job or change its customer." },
  { name: "materials.list", group: "read", effect: "read", description: "List materials, colors, and sheet sizes." },
  { name: "materials.upsert", group: "materials", effect: "write", description: "Add or rename a material." },
  { name: "materials.add_color", group: "materials", effect: "write", description: "Add a color to a material." },
  { name: "materials.add_sheet", group: "materials", effect: "write", description: "Add a sheet size to a material." },
  { name: "materials.set_price", group: "materials", effect: "write", description: "Set the price of one color and sheet size. Blank clears it." },
  { name: "settings.list", group: "read", effect: "read", description: "List setting values stored on this session." },
  { name: "settings.get", group: "read", effect: "read", description: "Read one setting." },
  { name: "settings.set", group: "settings", effect: "write", description: "Set one setting for this session." },
  { name: "settings.reset", group: "settings", effect: "write", description: "Clear one setting so the shop default returns." },
  { name: "settings.lock", group: "settings", effect: "write", description: "Lock or unlock a setting." },
  { name: "cutlist.run", group: "read", effect: "read", description: "Describe the pieces that would be packed. The screen runs the optimizer." },
  { name: "cutlist.use_sheet", group: "jobs", effect: "write", description: "Pick a sheet size for one material group on a job." },
  { name: "price.get", group: "read", effect: "read", description: "Read the last price stored on a job." },
  { name: "files.list", group: "read", effect: "read", description: "List files stored on a job. Bytes stay out until storage is approved." },
  { name: "pieces.add", group: "pieces", effect: "write", description: "Add a piece to a job." },
  { name: "pieces.update", group: "pieces", effect: "write", description: "Change a piece." },
  { name: "pieces.remove", group: "pieces", effect: "write", description: "Remove a piece." },
  { name: "import.file", group: "pieces", effect: "write", description: "Import a CSV of pieces." },
  { name: "import.cabinet_vision", group: "pieces", effect: "write", description: "Read a Cabinet Vision CUT file, custom CSV, or Collada .dae. A .cvj is refused." },
  { name: "job.use_material", group: "jobs", effect: "write", description: "Choose the box or front material for a job." },
  { name: "pricebook.import", group: "materials", effect: "write", description: "Preview supplier prices. Nothing is saved until applied." },
  { name: "quote.create", group: "quotes", effect: "write", description: "Store a customer total for a job." },
  { name: "quote.send", group: "quotes", effect: "send", description: "Send a quote. An agent is asked first, even when sending is allowed." },
  { name: "design.run_step", group: "design", effect: "queue", description: "Queue a design step on the paired PC." },
  { name: "render.scene", group: "design", effect: "queue", description: "Queue a picture on the paired PC. It does not render in the cloud." },
  { name: "cad.export", group: "design", effect: "queue", description: "Queue a CAD export on the paired PC." },
  { name: "files.version", group: "design", effect: "write", description: "Record a file version title. The bytes are not stored here." },
  { name: "devices.list", group: "read", effect: "read", description: "List paired shop PCs." },
  { name: "queue.cancel", group: "devices", effect: "write", description: "Cancel a job that was queued to a paired PC." },
];

export type CommandName = (typeof COMMANDS)[number]["name"];

const QUEUED = new Set(["design.run_step", "render.scene", "cad.export"]);

export interface SessionMaterial {
  id: string;
  name: string;
  colors: Array<{ id: string; name: string }>;
  sheets: Array<{ id: string; lengthIn: number; widthIn: number }>;
  prices: Record<string, number | null>;
}

export interface SessionJob {
  id: string;
  name: string;
  customer: string;
  parts: JobPart[];
  boxMaterialId: string;
  sheetPick: Record<string, string>;
  price: number | null;
  files: string[];
}

export interface ActivityEntry {
  who: string;
  command: string;
  result: string;
}

export interface QueuedWork {
  jobId: string;
  id: string;
  command: string;
  status: "queued" | "cancelled";
  note: string;
}

export interface ShopSession {
  jobs: SessionJob[];
  materials: SessionMaterial[];
  settings: Record<string, unknown>;
  locks: string[];
  devices: Array<{ id: string; name: string; online: boolean }>;
  queue: QueuedWork[];
  quotes: Array<{ jobId: string; status: "draft" | "sent" }>;
  activity: ActivityEntry[];
  permissions: Record<string, Permission>;
}

export interface CommandResult {
  session: ShopSession;
  ok: boolean;
  result: unknown;
  /** Set when an agent must be approved before the command runs. */
  pending?: { command: CommandName; args: Record<string, unknown> };
}

export function emptySession(): ShopSession {
  const permissions: Record<string, Permission> = {};
  for (const command of COMMANDS) {
    permissions[command.group] = command.effect === "read" ? "allow" : "ask";
  }
  return {
    jobs: [],
    materials: [],
    settings: {},
    locks: [],
    devices: [],
    queue: [],
    quotes: [],
    activity: [],
    permissions,
  };
}

export function commandSpec(name: string): CommandSpec | undefined {
  return COMMANDS.find((command) => command.name === name);
}

/** Throws when a screen names a command that is not in the catalog. */
export function checkCommand(name: CommandName, _args: Record<string, unknown>): CommandName {
  if (!commandSpec(name)) throw new Error(`Unknown command ${name}`);
  return name;
}

const str = (description: string) => ({ type: "string" as const, description });
const numArg = (description: string) => ({ type: "number" as const, description });

/** Arguments each command reads. The app and the MCP server share this list. */
const TOOL_FIELDS: Record<string, { properties: Record<string, { type?: "string" | "number" | "boolean" | "object"; description: string }>; required?: string[] }> = {
  "jobs.get": { properties: { jobId: str("Job id from jobs.list") }, required: ["jobId"] },
  "jobs.create": { properties: { name: str("Job name"), customer: str("Customer name"), id: str("Optional id") } },
  "jobs.update": { properties: { jobId: str("Job id"), name: str("New name"), customer: str("New customer") }, required: ["jobId"] },
  "materials.upsert": { properties: { id: str("Material id, blank to add one"), name: str("Material name") } },
  "materials.add_color": { properties: { materialId: str("Material id"), name: str("Color name"), colorId: str("Optional color id") }, required: ["materialId", "name"] },
  "materials.add_sheet": { properties: { materialId: str("Material id"), lengthIn: numArg("Length in inches"), widthIn: numArg("Width in inches"), sheetId: str("Optional sheet id") }, required: ["materialId", "lengthIn", "widthIn"] },
  "materials.set_price": { properties: { materialId: str("Material id"), colorId: str("Color id"), sheetId: str("Sheet id"), price: numArg("Dollars per sheet. Omit to clear the price.") }, required: ["materialId", "colorId", "sheetId"] },
  "settings.get": { properties: { key: str("Setting key, such as stock.kerfIn") }, required: ["key"] },
  "settings.set": { properties: { key: str("Setting key, such as stock.kerfIn"), value: { description: "New value. Use a number for sizes and prices, true or false for a switch, text for a choice, and a list for cams.types, such as fixed for fixed shelves." } }, required: ["key", "value"] },
  "settings.reset": { properties: { key: str("Setting key") }, required: ["key"] },
  "settings.lock": { properties: { key: str("Setting key"), locked: { type: "boolean", description: "False unlocks it" } }, required: ["key"] },
  "cutlist.run": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "cutlist.use_sheet": { properties: { jobId: str("Job id"), group: str("Material group"), sheetId: str("Sheet id") }, required: ["jobId", "group", "sheetId"] },
  "price.get": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "files.list": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "pieces.add": { properties: { jobId: str("Job id"), label: str("Piece name"), lengthIn: numArg("Length in inches"), widthIn: numArg("Width in inches"), qty: numArg("How many"), grain: { type: "boolean", description: "True when the grain cannot turn" }, bandLong: numArg("Banded long edges, 0 to 2"), bandShort: numArg("Banded short edges, 0 to 2") }, required: ["jobId", "lengthIn", "widthIn", "qty"] },
  "pieces.update": { properties: { jobId: str("Job id"), partId: str("Piece id"), label: str("Piece name"), lengthIn: numArg("Length in inches"), widthIn: numArg("Width in inches"), qty: numArg("How many") }, required: ["jobId", "partId", "lengthIn", "widthIn"] },
  "pieces.remove": { properties: { jobId: str("Job id"), partId: str("Piece id") }, required: ["jobId", "partId"] },
  "import.file": { properties: { jobId: str("Job id"), text: str("CSV text with a header row") }, required: ["jobId", "text"] },
  "import.cabinet_vision": { properties: { jobId: str("Job id"), filename: str("File name. A .cvj is refused. A .dae is the Collada export."), text: str("File text"), units: str("in or mm, for a CUT file"), map: { type: "object", description: "Material map. CUT keys are Cabinet Vision names. Collada keys are part code and thickness, such as PT@0.75, or a report material name." }, partitions: str("Collada only: keep, neighbor, or group."), sections: { type: "object", description: "Collada only: section id to the name the user typed." } }, required: ["jobId", "filename", "text"] },
  "job.use_material": { properties: { jobId: str("Job id"), materialId: str("Material id") }, required: ["jobId", "materialId"] },
  "quote.create": { properties: { jobId: str("Job id"), total: numArg("Customer total in dollars") }, required: ["jobId"] },
  "quote.send": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "design.run_step": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "render.scene": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "cad.export": { properties: { jobId: str("Job id") }, required: ["jobId"] },
  "files.version": { properties: { jobId: str("Job id"), title: str("Version title. The file bytes are not stored.") }, required: ["jobId", "title"] },
  "queue.cancel": { properties: { id: str("Queued job id") }, required: ["id"] },
};

export function commandTools() {
  return COMMANDS.map((command) => {
    const fields = TOOL_FIELDS[command.name];
    return {
      name: command.name,
      description: command.description,
      inputSchema: {
        type: "object",
        properties: {
          who: str("you for a person, or the agent name"),
          ...(fields?.properties ?? {}),
        },
        ...(fields?.required ? { required: fields.required } : {}),
      },
    };
  });
}

function clone(session: ShopSession): ShopSession {
  return structuredClone(session);
}

function fail(session: ShopSession, message: string): CommandResult {
  return { session, ok: false, result: { error: message } };
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// Parser IDs identify rows within a file. Each appended copy needs its own
// persistent key so later edits and removals target only that copy.
function appendParts(job: SessionJob, parts: JobPart[]) {
  for (const part of parts) job.parts.push({ ...part, id: crypto.randomUUID() });
}

function apply(session: ShopSession, name: CommandName, args: Record<string, unknown>, who: string): CommandResult {
  const next = clone(session);
  const job = () => next.jobs.find((item) => item.id === text(args.jobId));
  if (name === "jobs.list") return done(next, who, name, next.jobs.map((item) => ({ id: item.id, name: item.name })));
  if (name === "jobs.get") {
    const found = job();
    return found ? done(next, who, name, found) : fail(next, "That job was not found.");
  }
  if (name === "jobs.create") {
    const created: SessionJob = {
      id: text(args.id) || `job-${next.jobs.length + 1}`,
      name: text(args.name) || "New job",
      customer: text(args.customer),
      parts: [],
      boxMaterialId: "",
      sheetPick: {},
      price: null,
      files: [],
    };
    next.jobs.push(created);
    return done(next, who, name, created);
  }
  if (name === "jobs.update") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    if (text(args.name)) found.name = text(args.name);
    if (typeof args.customer === "string") found.customer = text(args.customer);
    return done(next, who, name, found);
  }
  if (name === "materials.list") return done(next, who, name, next.materials);
  if (name === "materials.upsert") {
    const id = text(args.id) || `mat-${next.materials.length + 1}`;
    const existing = next.materials.find((item) => item.id === id);
    if (existing) {
      if (text(args.name)) existing.name = text(args.name);
      return done(next, who, name, existing);
    }
    const created: SessionMaterial = { id, name: text(args.name) || "Material", colors: [], sheets: [], prices: {} };
    next.materials.push(created);
    return done(next, who, name, created);
  }
  if (name === "materials.add_color" || name === "materials.add_sheet") {
    const material = next.materials.find((item) => item.id === text(args.materialId));
    if (!material) return fail(next, "That material was not found.");
    if (name === "materials.add_color") material.colors.push({ id: text(args.colorId) || `color-${material.colors.length + 1}`, name: text(args.name) || "Color" });
    else material.sheets.push({ id: text(args.sheetId) || `sheet-${material.sheets.length + 1}`, lengthIn: num(args.lengthIn) ?? 96, widthIn: num(args.widthIn) ?? 48 });
    return done(next, who, name, material);
  }
  if (name === "materials.set_price") {
    const material = next.materials.find((item) => item.id === text(args.materialId));
    if (!material) return fail(next, "That material was not found.");
    const key = `${text(args.colorId)}:${text(args.sheetId)}`;
    material.prices[key] = args.price == null || args.price === "" ? null : num(args.price);
    return done(next, who, name, { key, price: material.prices[key] });
  }
  if (name === "settings.list") return done(next, who, name, next.settings);
  if (name === "settings.get") return done(next, who, name, { key: text(args.key), value: next.settings[text(args.key)] ?? null });
  if (name === "settings.set") {
    const key = text(args.key);
    if (!/^[a-z]+\.[A-Za-z]+$/.test(key)) return fail(next, "A setting key looks like stock.kerfIn.");
    next.settings[key] = args.value;
    return done(next, who, name, { key, value: args.value });
  }
  if (name === "settings.reset") {
    delete next.settings[text(args.key)];
    return done(next, who, name, { key: text(args.key), value: null });
  }
  if (name === "settings.lock") {
    const key = text(args.key);
    next.locks = args.locked === false ? next.locks.filter((item) => item !== key) : [...new Set([...next.locks, key])];
    return done(next, who, name, { key, locked: next.locks.includes(key) });
  }
  if (name === "pieces.add" || name === "pieces.update" || name === "pieces.remove") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    if (name === "pieces.remove") {
      found.parts = found.parts.filter((part) => part.id !== text(args.partId));
      return done(next, who, name, { count: found.parts.length });
    }
    const lengthIn = num(args.lengthIn);
    const widthIn = num(args.widthIn);
    const qty = num(args.qty) ?? 1;
    if (lengthIn == null || widthIn == null || lengthIn <= 0 || widthIn <= 0 || qty < 1 || !Number.isInteger(qty)) {
      return fail(next, "A piece needs a length, a width, and a quantity.");
    }
    if (name === "pieces.update") {
      const part = found.parts.find((item) => item.id === text(args.partId));
      if (!part) return fail(next, "That piece was not found.");
      part.label = text(args.label) || part.label;
      part.lengthIn = lengthIn;
      part.widthIn = widthIn;
      part.qty = qty;
      return done(next, who, name, part);
    }
    const id = text(args.partId) || crypto.randomUUID();
    if (found.parts.some(part => part.id === id)) return fail(next, "That piece ID is already in use.");
    const part: JobPart = {
      id,
      label: text(args.label) || "Piece",
      lengthIn,
      widthIn,
      qty,
      grain: args.grain === true,
      bandLong: num(args.bandLong) ?? 0,
      bandShort: num(args.bandShort) ?? 0,
    };
    found.parts.push(part);
    return done(next, who, name, part);
  }
  if (name === "import.file") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    const parsed = parseParts(text(args.text));
    appendParts(found, parsed.parts);
    return done(next, who, name, { added: parsed.parts.length, errors: parsed.errors });
  }
  if (name === "import.cabinet_vision") {
    const filename = text(args.filename).toLowerCase();
    if (filename.endsWith(".cvj")) {
      return fail(next, "A .cvj holds the parametric job, not the parts. Drop the Collada export (.dae) or a CUT file.");
    }
    const map = (args.map ?? {}) as Record<string, SavedMapping>;
    if (filename.endsWith(".dae")) {
      const mode = text(args.partitions);
      const collada = importCollada(text(args.text), {
        partitions: mode === "neighbor" || mode === "group" ? mode : "keep",
        sectionNames: (args.sections ?? {}) as Record<string, string>,
      });
      const converted = colladaToJobParts(collada, map);
      const priced = priceColladaHardware(collada, (args.prices ?? []) as HardwarePrice[]);
      const found = job();
      if (found && converted.unmapped.length === 0) appendParts(found, converted.parts);
      return done(next, who, name, {
        pieces: collada.pieces.length,
        added: found && converted.unmapped.length === 0 ? converted.parts.length : 0,
        unmapped: converted.unmapped,
        hardware: priced,
        errors: collada.errors,
      });
    }
    const body = text(args.text);
    const parsed = isCvCustomCsv(body)
      ? parseCvCustomCsv(body)
      : parseCutFile(body, { units: args.units === "mm" ? "mm" : "in" });
    const converted = cvRowsToJobParts(parsed.rows, map);
    const found = job();
    if (found && converted.unmappedNames.length === 0) appendParts(found, converted.parts);
    return done(next, who, name, {
      rows: parsed.rows.length,
      added: found && converted.unmappedNames.length === 0 ? converted.parts.length : 0,
      unmapped: converted.unmappedNames,
      errors: parsed.errors,
    });
  }
  if (name === "job.use_material") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    found.boxMaterialId = text(args.materialId);
    return done(next, who, name, { boxMaterialId: found.boxMaterialId });
  }
  if (name === "cutlist.use_sheet") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    found.sheetPick[text(args.group)] = text(args.sheetId);
    return done(next, who, name, found.sheetPick);
  }
  if (name === "cutlist.run" || name === "price.get") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    return done(next, who, name, name === "price.get" ? { price: found.price } : { parts: found.parts.length });
  }
  if (name === "files.list") {
    const found = job();
    return done(next, who, name, found ? found.files : []);
  }
  if (name === "files.version") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    found.files.push(text(args.title) || "Version");
    return done(next, who, name, found.files);
  }
  if (name === "pricebook.import") return done(next, who, name, { preview: true, saved: false });
  if (name === "quote.create") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    found.price = num(args.total);
    next.quotes.push({ jobId: found.id, status: "draft" });
    return done(next, who, name, { total: found.price });
  }
  if (name === "quote.send") {
    const found = job();
    if (!found) return fail(next, "That job was not found.");
    const quote = next.quotes.find((item) => item.jobId === found.id);
    if (quote) quote.status = "sent";
    else next.quotes.push({ jobId: found.id, status: "sent" });
    return done(next, who, name, { status: "sent" });
  }
  if (QUEUED.has(name)) {
    const target = job();
    if (!target) return fail(next, "That job was not found.");
    const queued: QueuedWork = {
      jobId: target.id,
      id: `q-${next.queue.length + 1}`,
      command: name,
      status: "queued",
      note: "Queued to Studio PC (paired). This does not run in the cloud.",
    };
    next.queue.push(queued);
    return done(next, who, name, queued);
  }
  if (name === "devices.list") return done(next, who, name, next.devices);
  if (name === "queue.cancel") {
    const item = next.queue.find((work) => work.id === text(args.id));
    if (!item) return fail(next, "That queued job was not found.");
    item.status = "cancelled";
    return done(next, who, name, item);
  }
  return fail(next, "That command is not available.");
}

function done(session: ShopSession, who: string, command: string, result: unknown): CommandResult {
  session.activity.push({ who, command, result: "ok" });
  return { session, ok: true, result };
}

/**
 * One path for a person, the Ask drawer, and an agent.
 * "you" is not limited. Reads are always allowed. An agent is asked before a send, and before a write when the group is ask. Off refuses.
 */
export function callCommand(
  session: ShopSession,
  name: string,
  args: Record<string, unknown> = {},
  who = "agent",
): CommandResult {
  const spec = commandSpec(name);
  if (!spec) return fail(session, `Unknown command ${name}.`);
  const person = who === "you";
  const group = session.permissions[spec.group] ?? "ask";
  if (!person && spec.effect !== "read") {
    if (group === "off") return fail(session, `${spec.group} is off for agents.`);
    if ((spec.effect === "send" || group === "ask") && args.approved !== true) {
      return { session, ok: false, result: { waiting: true }, pending: { command: spec.name as CommandName, args } };
    }
  }
  const clean = { ...args };
  delete clean.approved;
  return apply(session, spec.name as CommandName, clean, who);
}
