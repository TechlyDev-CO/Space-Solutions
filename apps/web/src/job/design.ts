import { LAYOUT_MODEL } from "../ask/model";
import type { JobPart } from "@cabinet-studio/shop";

export interface RunDesign {
  width: number;
  height: number;
  depth: number;
  roomDepth: number;
  count: number;
  shelves: number;
  doors: boolean;
  thickness: number;
}
export interface Finish {
  name: string;
  color: string;
}
export interface Scene {
  run: RunDesign;
  box: Finish;
  front: Finish;
}
export interface Panel {
  label: string;
  section: "doors" | "horizontals" | "verticals" | "other";
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  lengthIn: number;
  widthIn: number;
}

// Inches. Origin at the left wall, floor and back wall. Positive z faces the viewer.
export function checkRun(r: RunDesign): string {
  if (![r.width, r.height, r.depth, r.roomDepth, r.thickness].every((n) => Number.isFinite(n) && n > 0 && n <= 1200))
    return "Enter positive dimensions up to 1,200 inches.";
  if (
    !Number.isInteger(r.count) ||
    r.count < 1 ||
    r.count > 24 ||
    !Number.isInteger(r.shelves) ||
    r.shelves < 0 ||
    r.shelves > 12 ||
    typeof r.doors !== "boolean"
  )
    return "Choose 1–24 cabinets and 0–12 shelves per cabinet.";
  if (
    (r.doors && r.height <= 1 / 8) ||
    r.depth <= r.thickness ||
    r.roomDepth <= r.depth + r.thickness ||
    r.height <= (2 + r.shelves) * r.thickness
  )
    return "Check the room depth, shelf spacing and board thickness.";
  if (r.width / r.count <= r.thickness * 2 + 0.25 || !Number.isInteger(r.width * 16))
    return "Use a run width in 1/16-inch increments and allow room for both side panels.";
  return "";
}

export function widths(r: RunDesign) {
  // Distribute fractional inches without losing the remainder.
  const boundary = (i: number) => Math.round((i * r.width * 16) / r.count) / 16;
  return Array.from({ length: r.count }, (_, i) => boundary(i + 1) - boundary(i));
}

export function panels(r: RunDesign): Panel[] {
  const error = checkRun(r);
  if (error) throw new Error(error);
  const items: Panel[] = [];
  const { height: h, thickness: t, depth: d } = r;
  let left = 0;
  widths(r).forEach((w, i) => {
    const add = (
      name: string,
      section: Panel["section"],
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      lengthIn: number,
      widthIn: number,
    ) =>
      items.push({
        label: "C" + (i + 1) + " · " + name,
        section,
        x: left + x + width / 2,
        y: y + height / 2,
        z: z + depth / 2,
        w: width,
        h: height,
        d: depth,
        lengthIn,
        widthIn,
      });
    add("Back", "other", 0, 0, 0, w, h, t, h, w);
    add("Left", "verticals", 0, 0, t, t, h, d - t, h, d - t);
    add("Right", "verticals", w - t, 0, t, t, h, d - t, h, d - t);
    const inner = w - 2 * t;
    for (let j = 0; j < r.shelves + 2; j++) {
      const label = j === 0 ? "Bottom" : j === r.shelves + 1 ? "Top" : "Shelf " + j;
      add(label, "horizontals", t, (j * (h - t)) / (r.shelves + 1), t, inner, t, d - t, inner, d - t);
    }
    if (r.doors) add("Door", "doors", 1 / 16, 1 / 16, d, w - 1 / 8, h - 1 / 8, t, h - 1 / 8, w - 1 / 8);
    left += w;
  });
  return items;
}

export function cutParts(r: RunDesign): JobPart[] {
  return panels(r).map(({ label, section, lengthIn, widthIn }, i) => ({
    id: "run-" + i,
    label,
    qty: 1,
    lengthIn,
    widthIn,
    grain: true,
    bandLong: section === "doors" ? 2 : section === "other" ? 0 : 1,
    bandShort: section === "doors" ? 2 : 0,
  }));
}

export async function suggestLayout(key: string, brief: string, r: RunDesign) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: LAYOUT_MODEL,
      max_tokens: 600,
      system:
        "Suggest a practical straight run of equal width frameless cabinets in inches. Respect the measured envelope. Each cabinet has fixed shelves and optionally a single overlay door. Flag limitations and any assumptions in your explanation.",
      messages: [{ role: "user", content: JSON.stringify({ brief, measurements: r }) }],
      tool_choice: { type: "tool", name: "layout" },
      tools: [
        {
          name: "layout",
          description: "Suggest a layout inside the measured envelope",
          input_schema: {
            type: "object",
            properties: {
              count: { type: "integer", minimum: 1, maximum: 24 },
              shelves: { type: "integer", minimum: 0, maximum: 12 },
              doors: { type: "boolean" },
              explanation: { type: "string" },
            },
            required: ["count", "shelves", "doors", "explanation"],
          },
        },
      ],
    }),
  });
  if (!response.ok)
    throw new Error("Claude could not generate a layout. Check your API key and credits, or adjust the layout manually.");
  const answer = await response.json();
  const proposal = answer.content?.find((item: { type: string }) => item.type === "tool_use")?.input;
  if (!proposal || typeof proposal.explanation !== "string")
    throw new Error("No usable layout returned. Try a more specific brief.");
  const run = { ...r, count: proposal.count, shelves: proposal.shelves, doors: proposal.doors };
  const error = checkRun(run);
  if (error) throw new Error(error);
  return { run, explanation: String(proposal.explanation) };
}
