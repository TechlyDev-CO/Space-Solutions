import type { Material, Settings } from "@cabinet-studio/settings";
import { callCommand, emptySession, type JobPart, type ShopSession } from "@cabinet-studio/shop";

export interface ShopSnapshot {
  projects: Array<{ id: string; name: string; customer: string }>;
  parts: Record<string, JobPart[]>;
  materials: Material[];
  settings: Settings | null;
  locks: string[];
  files: string[];
  openJobId: string;
}

export interface ShopWriteback {
  parts: Record<string, JobPart[]>;
  materials: Material[];
  settingsChanged: Record<string, unknown>;
  settingsCleared: string[];
  locksAdded: string[];
  locksRemoved: string[];
  quotesSent: string[];
  queued: ShopSession["queue"];
  boxMaterial: Record<string, string>;
  files: Array<{ jobId: string; title: string }>;
  renames: Array<{ id: string; name: string }>;
  /** Jobs created in this session. The shop saves them as projects. */
  created: Array<{ id: string; name: string; customer: string }>;
}

/** Dotted keys, so stock.kerfIn matches settings.get. Arrays stay as one value. */
export function flattenSettings(value: unknown, prefix = ""): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return prefix ? { [prefix]: value } : {};
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) Object.assign(out, flattenSettings(child, path));
    else out[path] = child;
  }
  return out;
}

/** The shop the person is looking at, as the session the MCP commands read. */
export function sessionFromShop(shop: ShopSnapshot): ShopSession {
  const session = emptySession();
  session.jobs = shop.projects.map((project) => ({
    id: project.id,
    name: project.name,
    customer: project.customer,
    parts: shop.parts[project.id] ?? [],
    boxMaterialId: "",
    sheetPick: {},
    price: null,
    files: project.id === shop.openJobId ? shop.files : [],
  }));
  session.settings = shop.settings ? flattenSettings(shop.settings) : {};
  session.locks = [...shop.locks];
  session.materials = shop.materials.map((material) => ({
    id: material.id,
    name: material.name,
    colors: material.colors.map((color) => ({ id: color.id, name: color.name })),
    sheets: material.sheets.map((sheet) => ({ id: sheet.id, lengthIn: sheet.lengthIn, widthIn: sheet.widthIn })),
    prices: { ...material.prices },
  }));
  return session;
}

export function partsFromSession(session: ShopSession): Record<string, JobPart[]> {
  return Object.fromEntries(session.jobs.map((job) => [job.id, job.parts]));
}

/** Copy prices Claude set back onto the catalog. A new color keeps a neutral swatch. */
export function materialsFromSession(current: Material[], session: ShopSession): Material[] {
  const mapped = current.map((material) => {
    const live = session.materials.find((item) => item.id === material.id);
    if (!live) return material;
    return {
      ...material,
      name: live.name,
      colors: live.colors.map((color) => ({
        id: color.id,
        name: color.name,
        swatch: material.colors.find((item) => item.id === color.id)?.swatch ?? "#d9d3c7",
      })),
      sheets: live.sheets.map((sheet) => ({
        id: sheet.id,
        lengthIn: sheet.lengthIn,
        widthIn: sheet.widthIn,
        trimIn: material.sheets.find((item) => item.id === sheet.id)?.trimIn ?? 0,
      })),
      prices: { ...live.prices },
    };
  });
  const added = session.materials
    .filter((live) => !current.some((material) => material.id === live.id))
    .map((live) => ({
      id: live.id,
      name: live.name,
      kind: "other" as const,
      thicknessIn: 0,
      grain: false,
      band: { name: "", pricePerFt: null },
      notes: "Added from Ask AI. Thickness is not set.",
      colors: live.colors.map((color) => ({ id: color.id, name: color.name, swatch: "#d9d3c7" })),
      sheets: live.sheets.map((sheet) => ({ id: sheet.id, lengthIn: sheet.lengthIn, widthIn: sheet.widthIn, trimIn: 0 })),
      prices: { ...live.prices },
    }));
  return [...mapped, ...added];
}

/** What changed in the session, so the shop can save it. */
export function writeback(before: ShopSession, after: ShopSession, materials: Material[]): ShopWriteback {
  const settingsChanged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after.settings)) {
    if (JSON.stringify(before.settings[key]) !== JSON.stringify(value)) settingsChanged[key] = value;
  }
  return {
    parts: partsFromSession(after),
    materials: materialsFromSession(materials, after),
    settingsChanged,
    settingsCleared: Object.keys(before.settings).filter((key) => !(key in after.settings)),
    locksAdded: after.locks.filter((key) => !before.locks.includes(key)),
    locksRemoved: before.locks.filter((key) => !after.locks.includes(key)),
    quotesSent: after.quotes.filter((quote) => quote.status === "sent" && !before.quotes.some((item) => item.jobId === quote.jobId && item.status === "sent")).map((quote) => quote.jobId),
    queued: after.queue.filter((item) => item.status==="queued" && !before.queue.some((prev) => prev.id === item.id)),
    boxMaterial: Object.fromEntries(
      after.jobs
        .filter((job) => before.jobs.some((prev) => prev.id === job.id && prev.boxMaterialId !== job.boxMaterialId))
        .map((job) => [job.id, job.boxMaterialId]),
    ),
    files: after.jobs.flatMap((job) => {
      const prev = new Set(before.jobs.find((item) => item.id === job.id)?.files ?? []);
      return job.files.filter((title) => !prev.has(title)).map((title) => ({ jobId: job.id, title }));
    }),
    renames: after.jobs
      .filter((job) => before.jobs.some((prev) => prev.id === job.id && prev.name !== job.name))
      .map((job) => ({ id: job.id, name: job.name })),
    created: after.jobs
      .filter((job) => !before.jobs.some((prev) => prev.id === job.id))
      .map((job) => ({ id: job.id, name: job.name, customer: job.customer })),
  };
}

/**
 * A change Claude proposed through the connector, run now that the person approved it. Same command path and the same
 * writeback as an approval in the chat, against the shop as it is in this tab.
 */
export function applyProposal(
  shop: ShopSnapshot,
  command: string,
  args: Record<string, unknown>,
): { ok: true; change: ShopWriteback } | { ok: false; error: string } {
  const before = sessionFromShop(shop);
  const clean = { ...args };
  delete clean.who;
  const outcome = callCommand(before, command, { ...clean, approved: true }, "claude");
  if (!outcome.ok) {
    const error = (outcome.result as { error?: unknown } | null)?.error;
    return { ok: false, error: typeof error === "string" ? error : "That change couldn't be applied." };
  }
  return { ok: true, change: writeback(before, outcome.session, shop.materials) };
}
