import type { CutSheet } from "@cabinet-studio/cutlist";

export interface Snapshot {
  version: 1;
  title: string;
  kerf: number;
  trim: number;
  metric: boolean;
  sheets: CutSheet[];
  // Optional part codes for matching a printed cut list, indexed by placement.
  codes?: string[][];
  offcutCodes?: Record<string, string>[];
  pdf?: string;
  excel?: string;
}

// [top, left, length, width] in hundredths of an inch, preserving fractional units.
type Rect = [number, number, number, number];
type Output = { kind: "keep" | "off" | "part" | "trim"; ref: string; rect: Rect | null; tag?: string };
const close = (a: number, b: number) => Math.abs(a - b) < 0.00005;
const num = (n: number) => String(n).padStart(2, "0");

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error("Invalid cut plan");
}

// Replay the solver's actual through cuts. A panel becomes selectable at the exact
// step that frees its rectangle, even when both outputs are finished panels.
export function makePlan(snapshot: Snapshot) {
  const { version, title, kerf, trim, metric } = snapshot;
  requireValid(version === 1 && typeof title === "string" && typeof metric === "boolean");
  requireValid(Number.isFinite(kerf) && kerf >= 0 && Number.isFinite(trim) && trim >= 0);
  requireValid(Array.isArray(snapshot.sheets) && snapshot.sheets.length);
  const codes = new Map<string, string>();
  const sheets = snapshot.sheets.map((sheet, i) => {
    const length = (sheet.lengthIn - 2 * trim) * 100,
      width = (sheet.widthIn - 2 * trim) * 100;
    requireValid(length > 0 && width > 0 && sheet.cuts.length && sheet.placements.length);
    const parts = sheet.placements.map((p, j) => {
      requireValid(typeof p.label === "string" && [p.xIn, p.yIn, p.lengthIn, p.widthIn].every(Number.isFinite));
      const rect: Rect = [(p.yIn - trim) * 100, (p.xIn - trim) * 100, p.lengthIn * 100, p.widthIn * 100];
      requireValid(rect[2] > 0 && rect[3] > 0);
      const key = JSON.stringify([p.label, ...(p.rotated ? [p.widthIn, p.lengthIn] : [p.lengthIn, p.widthIn])]);
      if (!codes.has(key)) codes.set(key, "P" + num(codes.size + 1));
      const tag = snapshot.codes?.[i]?.[j] ?? codes.get(key)!;
      requireValid(typeof tag === "string" && /^P[0-9]+$/.test(tag));
      return { id: "S" + num(i + 1) + "-" + num(j + 1), tag, rect, label: p.label, rot: p.rotated, step: 0 };
    });
    let offcuts = 0;
    const pending = new Map<string, Rect>([["Stock", [0, 0, length, width]]]);
    const cuts = sheet.cuts.map((c, index) => {
      const step = index + 1;
      requireValid(c.kind === "through" && [c.x1, c.y1, c.x2, c.y2].every(Number.isFinite));
      const vertical = c.x1 === c.x2;
      requireValid(vertical !== (c.y1 === c.y2));
      const pos = ((vertical ? c.x1 : c.y1) - trim) * 100;
      const start = ((vertical ? c.y1 : c.x1) - trim) * 100;
      const end = ((vertical ? c.y2 : c.x2) - trim) * 100;
      const input = [...pending].find(([, [top, left, l, w]]) =>
        vertical
          ? close(top, start) && close(top + w, end) && left < pos && pos < left + l
          : close(left, start) && close(left + l, end) && top < pos && pos < top + w,
      );
      requireValid(input);
      const [ref, rect] = input;
      pending.delete(ref);
      const [top, left, l, w] = rect;
      const value = pos - (vertical ? left : top);
      const after = pos + kerf * 100;
      const results: Rect[] = vertical
        ? [
            [top, left, value, w],
            [top, after, left + l - after, w],
          ]
        : [
            [top, left, l, value],
            [after, left, l, top + w - after],
          ];
      const out = results.map((r, k): Output => {
        if (r[2] < 0.00005 || r[3] < 0.00005) return { kind: "trim", ref: "", rect: null };
        const part = parts.find((p) => !p.step && p.rect.every((v, n) => close(v, r[n])));
        if (part) {
          part.step = step;
          return { kind: "part", ref: part.id, tag: part.tag, rect: r };
        }
        const ref = step + (k ? "B" : "A");
        pending.set(ref, r);
        return { kind: "keep", ref, rect: r };
      });
      return { step, ref, rect, axis: vertical ? "y" : "x", value, out };
    });
    requireValid(parts.every((p) => p.step));
    for (const cut of cuts)
      for (const o of cut.out) {
        if (o.kind === "keep" && pending.has(o.ref)) {
          o.kind = "off";
          const code = snapshot.offcutCodes?.[i]?.[o.ref] ?? "R" + num(i + 1) + "-" + num(++offcuts);
          requireValid(typeof code === "string" && /^R[0-9]+-[0-9]+$/.test(code));
          o.ref = code;
        }
      }
    const util = parts.reduce((sum, p) => sum + p.rect[2] * p.rect[3], 0) / (length * width);
    return { num: i + 1, parts, cuts, util };
  });
  return { title, kerf, trim, metric, sheets };
}
