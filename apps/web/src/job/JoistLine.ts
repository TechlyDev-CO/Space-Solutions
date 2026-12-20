import type { MaterialEstimate } from "@cabinet-studio/shop";

/** Joist's own sign-in page. Cabinet Studio never talks to Joist: this is only a link. */
export const JOIST_URL = "https://pro.joistapp.com/login";
export const REFERENCE_MAX = 40;

export interface JoistLine {
  /** Short item name for the estimate line. */
  name: string;
  /** Customer-facing text. Never holds costs, markup or a breakdown. */
  description: string;
  quantity: "1";
  /** Plain decimal ("1234.50"): safe to paste into a numeric field. */
  rate: string;
  /** The same amount as a number, for display. */
  total: number;
  /** True when the rate already includes sales tax, so Joist must not add it again. */
  taxIncluded: boolean;
}

/** One line of text: collapses whitespace, drops control characters. */
export function cleanName(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * The single customer-facing line for a manual Joist entry, or null until the price is final.
 * Uses estimate.total only. A partial total, the cost, or any breakdown line never reaches it.
 */
export function joistLine(projectName: string, estimate: MaterialEstimate): JoistLine | null {
  const total = estimate.total;
  if (total == null || !Number.isFinite(total) || total <= 0) return null;
  if (!estimate.complete || estimate.missing.length > 0) return null;
  const cents = Math.round(total * 100) / 100;
  const project = cleanName(projectName);
  const tax = estimate.lines.find((line) => line.id === "tax")?.amount ?? 0;
  const taxIncluded = tax > 0;
  const subject = project ? `Custom cabinetry for ${project}` : "Custom cabinetry";
  return {
    name: project ? `Custom cabinetry: ${project}` : "Custom cabinetry",
    description: `${subject}. Total as quoted${taxIncluded ? ", sales tax included" : ""}.`,
    quantity: "1",
    rate: cents.toFixed(2),
    total: cents,
    taxIncluded,
  };
}

/** What the parent should store while the person types: no control characters, capped length. */
export function typedReference(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, "").slice(0, REFERENCE_MAX);
}

/** The final form of a reference: trimmed, without a leading "#" (the UI adds that). */
export function cleanReference(value: string): string {
  return typedReference(value).replace(/\s+/g, " ").trim().replace(/^#+\s*/, "");
}

interface ClipboardLike {
  writeText?: (text: string) => Promise<void>;
}

/** True only when the browser confirmed the copy. False means: select the text for the person. */
export async function copyToClipboard(
  text: string,
  clipboard: ClipboardLike | undefined = typeof navigator === "undefined" ? undefined : navigator.clipboard,
): Promise<boolean> {
  if (!clipboard?.writeText) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
