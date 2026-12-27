import type { makePlan, WorkPiece } from "./plan";

export type Plan = ReturnType<typeof makePlan>;
export type PlanSheet = Plan["sheets"][number];
export type PlanCut = PlanSheet["cuts"][number];
export type PlanPart = PlanSheet["parts"][number];
export type Rect = PlanPart["rect"];
export type CutState = "Done" | "Ready" | "Waiting";
/** The cut on screen. Sheets and cuts count from 0. */
export type Place = [sheet: number, step: number];
export interface Checks {
  /** "sheet-step" for every cut marked done, in the order this guide cuts them. */
  done: ReadonlySet<string>;
  sheet: number;
  step: number;
}

const id = (sheet: number, step: number) => sheet + "-" + step;

/** Checks are stored against the source sequence, so scheduling the cuts again never moves one to another cut. */
export function restoreChecks({ sheets }: Plan, text: string | null | undefined): Checks | null {
  try {
    const old = JSON.parse(text ?? "null");
    if (!sheets[old?.sheet]?.cuts[old.step] || !Array.isArray(old.done)) return null;
    const source = new Set(old.done);
    return {
      done: new Set(sheets.flatMap((s, i) => s.sourceOrder.flatMap((n, j) => (source.has(id(i, n)) ? [id(i, j)] : [])))),
      sheet: old.sheet,
      step: sheets[old.sheet].sourceOrder.indexOf(old.step),
    };
  } catch {
    return null;
  }
}

export function storeChecks({ sheets }: Plan, { done, sheet, step }: Checks): string {
  const source = [...done].map((item) => {
    const [i, j] = item.split("-").map(Number);
    return id(i, sheets[i].sourceOrder[j]);
  });
  return JSON.stringify({ done: source, sheet, step: sheets[sheet].sourceOrder[step] });
}

/** What a plan's checks mean: which cuts are done, ready, or waiting for another one. */
export class Work {
  readonly total: number;
  constructor(
    readonly plan: Plan,
    readonly done: ReadonlySet<string>,
  ) {
    this.total = plan.sheets.reduce((n, s) => n + s.cuts.length, 0);
  }

  checked(i: number, j: number) {
    return this.done.has(id(i, j));
  }

  count(i: number) {
    return this.plan.sheets[i].cuts.filter((_, j) => this.checked(i, j)).length;
  }

  /** The nearest cut that has to be made first, or -1. */
  depends(i: number, j: number) {
    const { cuts } = this.plan.sheets[i];
    let cut = cuts[j];
    while (cut.ref !== "Stock") {
      const parent = parseInt(cut.ref, 10) - 1;
      if (!this.checked(i, parent)) return parent;
      cut = cuts[parent];
    }
    return -1;
  }

  state(i: number, j: number): CutState {
    if (this.checked(i, j)) return "Done";
    return this.depends(i, j) < 0 ? "Ready" : "Waiting";
  }

  ready(i: number) {
    return this.plan.sheets[i].cuts.map((_, j) => j).filter((j) => this.state(i, j) === "Ready");
  }

  /** The next sheet with a cut to make, looking on from this one. */
  nextJob(from: number): Place | null {
    const { length } = this.plan.sheets;
    for (let n = 0; n < length; n++) {
      const i = (from + n) % length;
      const [j] = this.ready(i);
      if (j !== undefined) return [i, j];
    }
    return null;
  }

  mark(i: number, j: number) {
    return new Work(this.plan, new Set(this.done).add(id(i, j)));
  }

  /** Any later cut whose input no longer exists goes back to waiting too. */
  undo(i: number, j: number) {
    const done = new Set(this.done);
    const next = new Work(this.plan, done);
    done.delete(id(i, j));
    for (let k = j + 1; k < this.plan.sheets[i].cuts.length; k++)
      if (next.checked(i, k) && next.depends(i, k) >= 0) done.delete(id(i, k));
    return next;
  }

  clear(i: number) {
    return new Work(this.plan, new Set([...this.done].filter((item) => !item.startsWith(i + "-"))));
  }

  piece(i: number, ref: string): WorkPiece {
    return this.plan.sheets[i].pieces.find((p) => p.ref === ref)!;
  }

  pieceDone(i: number, piece: WorkPiece) {
    return piece.cuts.every((n) => this.checked(i, n - 1));
  }

  /**
   * The cut after this one. Looking through the plan stops at each cut; working skips the marked ones.
   * With a piece picked to cut up, its cuts come first, then whatever that skipped on the sheet.
   */
  upcoming([sheet, step]: Place, picked: string, working = false): Place | null {
    const { sheets } = this.plan;
    const skip = (i: number, j: number) => working && this.checked(i, j);
    if (picked) {
      const { cuts } = this.piece(sheet, picked);
      const own = cuts.find((n) => n - 1 > step && !skip(sheet, n - 1));
      if (own) return [sheet, own - 1];
      const skipped = sheets[sheet].cuts.findIndex((_, j) => !this.checked(sheet, j) && !cuts.includes(j + 1));
      if (skipped >= 0) return [sheet, skipped];
    }
    for (let i = sheet; i < sheets.length; i++) {
      for (let j = i === sheet ? step + 1 : 0; j < sheets[i].cuts.length; j++) if (!skip(i, j)) return [i, j];
      // Finish what was skipped on this sheet before the next one goes on the saw.
      const left = working && i === sheet ? this.ready(i)[0] : undefined;
      if (left !== undefined) return [i, left];
    }
    return null;
  }

  /** The picked piece, for as long as the cut turned to still belongs to it. */
  keeps(picked: string, from: number, [sheet, step]: Place): string {
    return picked && sheet === from && this.piece(sheet, picked).cuts.includes(step + 1) ? picked : "";
  }

  /** The cut before this one, the way `upcoming` came. */
  previous([sheet, step]: Place, picked: string): Place | null {
    let i = sheet;
    let j = picked ? (this.piece(i, picked).cuts.filter((n) => n - 1 < step).at(-1) ?? step) - 1 : step - 1;
    if (j < 0) {
      i--;
      j = (this.plan.sheets[i]?.cuts.length ?? 0) - 1;
    }
    return this.plan.sheets[i] ? [i, j] : null;
  }

  /**
   * The sheet as it lies at the saw before cut j: what is free, what is waiting for another cut and what is offcut.
   * A cut marked done out of order counts too, unless it needs cut j first.
   */
  sheetAt(i: number, j: number) {
    const sheet = this.plan.sheets[i];
    const free = new Set<string>();
    const after = new Set([j]);
    const offcuts: Rect[] = [];
    const pending = new Map<string, Rect>([["Stock", stockOf(sheet)]]);
    for (const [k, cut] of sheet.cuts.entries()) {
      if (after.has(parseInt(cut.ref, 10) - 1)) after.add(k);
      if (after.has(k) || (k > j && !this.checked(i, k))) continue;
      pending.delete(cut.ref);
      for (const out of cut.out) {
        if (out.kind === "part") free.add(out.ref);
        else if (out.kind === "keep") pending.set(out.ref, out.rect!);
        else if (out.kind === "off") offcuts.push(out.rect!);
      }
    }
    pending.delete(sheet.cuts[j].ref);
    return { free, offcuts, pending };
  }
}

export const stockOf = (sheet: PlanSheet): Rect => sheet.cuts[0].rect;
export const two = (n: number) => String(n).padStart(2, "0");

/** Sizes in the plan's unit, exactly as they are set on the saw. */
export function sizes({ metric }: Pick<Plan, "metric">) {
  const f = (n: number) => String(Number((metric ? n * 0.254 : n / 100).toFixed(metric ? 3 : 6)));
  return {
    f,
    dim: (r: Rect) => f(r[2]) + " × " + f(r[3]),
    compact: (r: Rect) => f(r[2]) + "×" + f(r[3]),
    /** Where to set the fence, how long the cut is and which way it runs. */
    line(cut: PlanCut) {
      const across = cut.axis === "x";
      return {
        length: f(cut.rect[across ? 2 : 3]),
        set: f(cut.value) + " from " + (across ? "top" : "left"),
        way: across ? "Horizontal" : "Vertical",
      };
    },
  };
}

/** Units, kerf and how the pieces lie, to check against the sheets in hand. */
export function planNotice(plan: Plan): string {
  const { f } = sizes(plan);
  const parts = plan.sheets.flatMap((s) => s.parts);
  const turned = parts.filter((p) => p.rot && p.rect[2] !== p.rect[3]).length;
  return [
    (plan.metric ? "Millimeters" : "Inches") + " · Kerf " + f(plan.kerf * 100) + (plan.trim ? " · Trim " + f(plan.trim * 100) + " from each edge first." : "."),
    plan.grain
      ? "Grain runs along the " + f(stockOf(plan.sheets[0])[2]) + " side. No piece is turned."
      : turned
        ? turned + " of " + parts.length + " pieces are turned. Set the grain direction on the cut list if your sheet has one."
        : "",
    "Confirm units, material and thickness before cutting.",
  ]
    .filter(Boolean)
    .join(" ");
}
