import type { CutSheet } from "@cabinet-studio/cutlist";

export interface Snapshot {
  version: 1;
  title: string;
  kerf: number;
  trim: number;
  metric: boolean;
  /** The sheets have a grain along their length, and no piece was turned across it. */
  grain?: boolean;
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
  const { version, title, kerf, trim, metric, grain = false } = snapshot;
  requireValid(version === 1 && typeof title === "string" && typeof metric === "boolean" && typeof grain === "boolean");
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
    const scheduled = sequence(cuts, parts);
    return { num: i + 1, parts, ...scheduled, pieces: workPieces(scheduled.cuts), util };
  });
  return { title, kerf, trim, metric, grain, sheets };
}

// The solver visits each strip depth first. Preview the same physical sequence
// as the guide without reordering its source data (used for saved checklists).
export function playbackCuts(sheet: CutSheet, kerf: number, trim: number) {
  if (!sheet.cuts.length || sheet.cuts[0].kind === "part") return sheet.cuts;
  try {
    const plan = makePlan({ version: 1, title: "", metric: false, kerf, trim, sheets: [sheet] });
    return plan.sheets[0].sourceOrder.map((index) => sheet.cuts[index]);
  } catch {
    // Don't animate an unverified through cut or lose access to the project.
    return null;
  }
}

type ThroughCut = { step: number; ref: string; axis: string; value: number; rect: Rect; out: Output[] };

// Topological ordering within one physical sheet. Finish full-span breakdowns,
// then keep identical settings together before moving to shorter cuts.
function sequence(cuts: ThroughCut[], parts: { step: number }[]) {
  const available = [cuts[0]];
  const children = new Map<number, ThroughCut[]>();
  for (const cut of cuts.slice(1)) {
    const parent = parseInt(cut.ref, 10);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(cut);
  }
  const span = (cut: ThroughCut) => cut.rect[cut.axis === "x" ? 2 : 3];
  const full = (cut: ThroughCut) => close(span(cut), span(cuts[0]));
  const ordered: ThroughCut[] = [];
  while (available.length) {
    const last = ordered.at(-1);
    const same = (cut: ThroughCut) => last?.axis === cut.axis && close(last.value, cut.value);
    available.sort(
      (a, b) =>
        Number(full(b)) - Number(full(a)) ||
        Number(same(b)) - Number(same(a)) ||
        (close(span(a), span(b)) ? 0 : span(b) - span(a)) ||
        (close(a.value, b.value) ? 0 : b.value - a.value) ||
        a.step - b.step,
    );
    const next = available.shift()!;
    ordered.push(next);
    available.push(...(children.get(next.step) ?? []));
  }
  requireValid(ordered.length === cuts.length);
  const sourceOrder = ordered.map((c) => c.step - 1);
  const renumber = new Map(ordered.map((c, i) => [c.step, i + 1]));
  for (const p of parts) p.step = renumber.get(p.step)!;
  for (const [index, c] of ordered.entries()) {
    c.step = index + 1;
    if (c.ref !== "Stock") c.ref = renumber.get(parseInt(c.ref, 10))! + c.ref.slice(-1);
    c.out.forEach((o, k) => {
      if (o.kind === "keep") o.ref = c.step + (k ? "B" : "A");
    });
  }
  return { cuts: ordered, sourceOrder };
}

/** A piece that comes off one cut and goes back on the saw for another. */
export interface WorkPiece {
  ref: string;
  rect: Rect;
  /** Step that frees it, then every later step made inside it. */
  made: number;
  cuts: number[];
  parts: string[];
  /** Left by the opening full-span cuts, before any branch: the big pieces to carry away and break down. */
  big: boolean;
}

function workPieces(cuts: ThroughCut[]): WorkPiece[] {
  const span = (cut: ThroughCut) => cut.rect[cut.axis === "x" ? 2 : 3];
  const branch = cuts.findIndex((c) => c.axis !== cuts[0].axis || !close(span(c), span(cuts[0])));
  const opening = branch < 0 ? cuts.length : branch;
  const byInput = new Map(cuts.map((c) => [c.ref, c]));
  const inside = (ref: string): ThroughCut[] => {
    const cut = byInput.get(ref);
    return cut ? [cut, ...cut.out.flatMap((o) => (o.kind === "keep" ? inside(o.ref) : []))] : [];
  };
  return cuts.flatMap((cut) =>
    cut.out.flatMap((o) => {
      if (o.kind !== "keep") return [];
      const later = inside(o.ref).sort((a, b) => a.step - b.step);
      return {
        ref: o.ref,
        rect: o.rect!,
        made: cut.step,
        cuts: later.map((c) => c.step),
        parts: later.flatMap((c) => c.out.flatMap((v) => (v.kind === "part" ? [v.ref] : []))),
        big: cut.step <= opening && later[0].step > opening,
      };
    }),
  );
}
