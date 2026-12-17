import { contains, intersects, sameBox, type Box } from "./units.js";

export interface PackedRect extends Box {
  id: string;
  rotated: boolean;
}

interface Piece {
  id: string;
  w: number;
  h: number;
  canRotate: boolean;
}

/**
 * MaxRects, best short side, one sheet.
 * Free rectangles may overlap. A placement is the free rectangle with the
 * smaller leftover short side. Ties keep the earlier free rectangle.
 */
class Sheet {
  readonly free: Box[] = [];
  readonly placed: PackedRect[] = [];

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.free.push({ x: 0, y: 0, w, h });
  }

  score(piece: Piece): number | null {
    return this.choose(piece)?.score ?? null;
  }

  place(piece: Piece): PackedRect | null {
    const choice = this.choose(piece);
    if (!choice) return null;
    const rect: PackedRect = { ...choice.box, id: piece.id, rotated: choice.rotated };
    const next: Box[] = [];
    for (const free of this.free) {
      if (!intersects(free, rect)) next.push(free);
      else next.push(...splitAround(free, rect));
    }
    this.free.splice(0, this.free.length, ...prune(next));
    this.placed.push(rect);
    return rect;
  }

  private choose(piece: Piece): { score: number; box: Box; rotated: boolean } | null {
    let best: { score: number; box: Box; rotated: boolean } | null = null;
    const options: Array<{ w: number; h: number; rotated: boolean }> = [
      { w: piece.w, h: piece.h, rotated: false },
    ];
    if (piece.canRotate && piece.w !== piece.h) options.push({ w: piece.h, h: piece.w, rotated: true });
    for (const free of this.free) {
      for (const option of options) {
        if (option.w > free.w || option.h > free.h) continue;
        const score = Math.min(free.w - option.w, free.h - option.h);
        if (!best || score < best.score) {
          best = {
            score,
            rotated: option.rotated,
            box: { x: free.x, y: free.y, w: option.w, h: option.h },
          };
        }
      }
    }
    return best;
  }
}

function splitAround(free: Box, placed: Box): Box[] {
  const out: Box[] = [];
  if (placed.x > free.x) out.push({ x: free.x, y: free.y, w: placed.x - free.x, h: free.h });
  if (placed.x + placed.w < free.x + free.w) {
    out.push({
      x: placed.x + placed.w,
      y: free.y,
      w: free.x + free.w - (placed.x + placed.w),
      h: free.h,
    });
  }
  if (placed.y + placed.h < free.y + free.h) {
    out.push({
      x: free.x,
      y: placed.y + placed.h,
      w: free.w,
      h: free.y + free.h - (placed.y + placed.h),
    });
  }
  if (placed.y > free.y) out.push({ x: free.x, y: free.y, w: free.w, h: placed.y - free.y });
  return out.filter((box) => box.w > 0 && box.h > 0);
}

function prune(boxes: Box[]): Box[] {
  const drop = new Set<number>();
  for (let i = 0; i < boxes.length; i++) {
    for (let j = 0; j < boxes.length; j++) {
      if (i === j) continue;
      if (!contains(boxes[j], boxes[i])) continue;
      if (!sameBox(boxes[i], boxes[j]) || j < i) drop.add(i);
    }
  }
  return boxes.filter((_, index) => !drop.has(index));
}

export function packMaxRects(
  pieces: Piece[],
  binW: number,
  binH: number,
  limit: number,
): { sheets: PackedRect[][]; unplaced: string[] } {
  const ordered = pieces.slice().sort((a, b) => b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const sheets: Sheet[] = [];
  const unplaced: string[] = [];
  for (const piece of ordered) {
    let best: { score: number; sheet: Sheet } | null = null;
    for (const sheet of sheets) {
      const score = sheet.score(piece);
      if (score !== null && (!best || score < best.score)) best = { score, sheet };
    }
    if (best) {
      best.sheet.place(piece);
      continue;
    }
    if (sheets.length >= limit) {
      unplaced.push(piece.id);
      continue;
    }
    const opened = new Sheet(binW, binH);
    if (!opened.place(piece)) {
      unplaced.push(piece.id);
      continue;
    }
    sheets.push(opened);
  }
  return { sheets: sheets.map((sheet) => sheet.placed), unplaced };
}
