import type { JobPart } from "./parts.js";

export interface BackupColor {
  id: string;
  name: string;
  hex: string;
  price: number | null;
}

export interface BackupJob {
  name: string;
  customer: string;
  phone: string;
  address: string;
  parts: JobPart[];
}

export interface BackupImport {
  colors: BackupColor[];
  jobs: BackupJob[];
  errors: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function colorsFrom(settings: unknown): BackupColor[] {
  const root = asRecord(settings);
  const families = Array.isArray(root?.materials) ? root.materials : [];
  const colors: BackupColor[] = [];
  for (const family of families) {
    const row = asRecord(family);
    if (!row) continue;
    const variants = Array.isArray(row.variants) && row.variants.length ? row.variants : [row];
    for (const variant of variants) {
      const color = asRecord(variant);
      if (!color) continue;
      const name = text(color.name) || text(row.name);
      if (!name) continue;
      const price = num(color.cost_sheet) ?? num(color.price) ?? num(row.cost_sheet);
      colors.push({
        id: text(color.id) || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        name,
        hex: text(color.hex) || text(color.swatch) || "#f4f1ea",
        price,
      });
    }
  }
  return colors;
}

function partFrom(raw: unknown, index: number): JobPart | string {
  const row = asRecord(raw);
  if (!row) return "A piece was not an object.";
  const lengthIn = num(row.lengthIn) ?? num(row.length) ?? num(row.l);
  const widthIn = num(row.widthIn) ?? num(row.width) ?? num(row.w);
  const qty = num(row.qty) ?? 1;
  const label = text(row.label) || text(row.name) || text(row.type) || `Piece ${index + 1}`;
  if (lengthIn == null || widthIn == null || lengthIn <= 0 || widthIn <= 0 || qty < 1) {
    return `${label} needs a length, a width, and a quantity.`;
  }
  return {
    id: text(row.id) || `backup-${index + 1}`,
    label,
    lengthIn,
    widthIn,
    qty,
    grain: row.grain === true || row.grain === "yes",
    bandLong: num(row.bandLong) ?? num(row.band_long) ?? 0,
    bandShort: num(row.bandShort) ?? num(row.band_short) ?? 0,
  };
}

/**
 * Read a legacy calculator backup (`app: "cabinet-quote"`) or a single job file.
 * Colors become one Melamine 3/4 catalog. Blank prices stay null.
 */
export function importCabinetQuoteBackup(data: unknown): BackupImport {
  const root = asRecord(data);
  if (!root) return { colors: [], jobs: [], errors: ["That file is not a Cabinet Quote backup."] };
  const jobRows = Array.isArray(root.jobs) ? root.jobs : root.pieces ? [root] : null;
  if (!jobRows || (root.app && root.app !== "cabinet-quote" && !root.pieces)) {
    return { colors: [], jobs: [], errors: ["That file is not a Cabinet Quote backup or job."] };
  }
  const jobs: BackupJob[] = [];
  const errors: string[] = [];
  jobRows.forEach((raw, jobIndex) => {
    const job = asRecord(raw);
    if (!job) {
      errors.push(`Job ${jobIndex + 1} could not be read.`);
      return;
    }
    const parts: JobPart[] = [];
    const pieces = Array.isArray(job.pieces) ? job.pieces : [];
    pieces.forEach((piece, index) => {
      const parsed = partFrom(piece, index);
      if (typeof parsed === "string") errors.push(`${text(job.name) || "Job"}: ${parsed}`);
      else parts.push(parsed);
    });
    jobs.push({
      name: text(job.name) || `Job ${jobIndex + 1}`,
      customer: text(job.customer),
      phone: text(job.phone),
      address: text(job.address),
      parts,
    });
  });
  return { colors: colorsFrom(root.settings), jobs, errors };
}
