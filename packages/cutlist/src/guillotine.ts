import type { Box } from "./units.js";

export interface GuillotinePiece {
  id: string;
  w: number;
  h: number;
  canRotate: boolean;
}

interface Placed extends Box {
  id: string;
  rotated: boolean;
}

interface Column {
  x: number;
  w: number;
  used: number;
  parts: Placed[];
}

interface Shelf {
  y: number;
  h: number;
  used: number;
  columns: Column[];
}

interface Board {
  shelves: Shelf[];
}

/**
 * Shelf packing is a 2-stage guillotine. A third stage stacks a later piece
 * in a column when the widths match and the shelf still has height.
 * `across` packs along the sheet length; `along` swaps the axes first.
 */
export interface UnitCut {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

export function packGuillotine(
  pieces: GuillotinePiece[],
  binW: number,
  binH: number,
  limit: number,
  stages: 2 | 3,
  sort: "area" | "long" | "short",
): { sheets: Placed[][]; cuts: UnitCut[][]; unplaced: string[] } {
  const across = packAxis(pieces, binW, binH, limit, stages, sort, false);
  const grainLocked = pieces.some((piece) => !piece.canRotate);
  const along = grainLocked ? null : packAxis(pieces, binH, binW, limit, stages, sort, true);
  const winner = along ? prefer(across, along) : across;
  const cuts = winner.boards.map((board) =>
    winner.swapped ? board.cuts.map(swapCut) : board.cuts,
  );
  const sheets = winner.boards.map((board) => (winner.swapped ? board.placed.map(swapPlaced) : board.placed));
  return { sheets, cuts, unplaced: winner.unplaced };
}

function packAxis(
  pieces: GuillotinePiece[],
  binW: number,
  binH: number,
  limit: number,
  stages: 2 | 3,
  sort: "area" | "long" | "short",
  swapped: boolean,
): { boards: Array<{ placed: Placed[]; cuts: UnitCut[] }>; unplaced: string[]; swapped: boolean } {
  const ordered = pieces.slice().sort((a, b) => rank(b, sort) - rank(a, sort));
  const boards: Board[] = [];
  const unplaced: string[] = [];

  for (const piece of ordered) {
    const options = orientations(piece);
    let placed = false;
    for (const board of boards) {
      if (putOnBoard(board, piece.id, options, binW, binH, stages)) {
        placed = true;
        break;
      }
    }
    if (placed) continue;
    if (boards.length >= limit) {
      unplaced.push(piece.id);
      continue;
    }
    const board: Board = { shelves: [] };
    if (!putOnBoard(board, piece.id, options, binW, binH, stages)) {
      unplaced.push(piece.id);
      continue;
    }
    boards.push(board);
  }

  return {
    unplaced,
    swapped,
    boards: boards.map((board) => ({
      placed: board.shelves.flatMap((shelf) => shelf.columns.flatMap((column) => column.parts)),
      cuts: cutsForBoard(board, binW, binH),
    })),
  };
}

function prefer(
  across: { boards: Array<{ placed: Placed[]; cuts: UnitCut[] }>; unplaced: string[]; swapped: boolean },
  along: { boards: Array<{ placed: Placed[]; cuts: UnitCut[] }>; unplaced: string[]; swapped: boolean },
) {
  if (across.unplaced.length !== along.unplaced.length) {
    return across.unplaced.length < along.unplaced.length ? across : along;
  }
  return across.boards.length <= along.boards.length ? across : along;
}

function swapPlaced(part: Placed): Placed {
  return { id: part.id, rotated: !part.rotated, x: part.y, y: part.x, w: part.h, h: part.w };
}

function swapCut(cut: UnitCut): UnitCut {
  return { label: cut.label, x1: cut.y1, y1: cut.x1, x2: cut.y2, y2: cut.x2 };
}

function cutsForBoard(board: Board, binW: number, binH: number): UnitCut[] {
  const cuts: UnitCut[] = [];
  board.shelves.forEach((shelf, index) => {
    const at = shelf.y + shelf.h;
    const separates = index < board.shelves.length - 1 || at < binH;
    if (separates && at > 0 && at < binH) {
      cuts.push({ x1: 0, y1: at, x2: binW, y2: at, label: "Rip" });
    }
    shelf.columns.forEach((column) => {
      const x = column.x + column.w;
      if (x < binW) {
        cuts.push({ x1: x, y1: shelf.y, x2: x, y2: shelf.y + shelf.h, label: "Crosscut" });
      }
      let y = shelf.y;
      for (let partIndex = 0; partIndex < column.parts.length - 1; partIndex++) {
        y += column.parts[partIndex].h;
        cuts.push({
          x1: column.x,
          y1: y,
          x2: column.x + column.w,
          y2: y,
          label: "Stack cut",
        });
      }
      if (column.used < shelf.h) {
        cuts.push({
          x1: column.x,
          y1: shelf.y + column.used,
          x2: column.x + column.w,
          y2: shelf.y + column.used,
          label: "Trim",
        });
      }
    });
  });
  return cuts;
}

function rank(piece: GuillotinePiece, sort: "area" | "long" | "short"): number {
  if (sort === "long") return Math.max(piece.w, piece.h);
  if (sort === "short") return Math.min(piece.w, piece.h);
  return piece.w * piece.h;
}

function orientations(piece: GuillotinePiece): Array<{ w: number; h: number; rotated: boolean }> {
  const options = [{ w: piece.w, h: piece.h, rotated: false }];
  if (piece.canRotate && piece.w !== piece.h) options.push({ w: piece.h, h: piece.w, rotated: true });
  return options;
}

function putOnBoard(
  board: Board,
  id: string,
  options: Array<{ w: number; h: number; rotated: boolean }>,
  binW: number,
  binH: number,
  stages: 2 | 3,
): boolean {
  if (stages === 3) {
    for (const shelf of board.shelves) {
      for (const column of shelf.columns) {
        for (const option of options) {
          if (option.w !== column.w) continue;
          if (column.used + option.h > shelf.h) continue;
          column.parts.push({
            id,
            rotated: option.rotated,
            x: column.x,
            y: shelf.y + column.used,
            w: option.w,
            h: option.h,
          });
          column.used += option.h;
          return true;
        }
      }
    }
  }

  let best: { shelf: Shelf; option: { w: number; h: number; rotated: boolean }; leftover: number } | null = null;
  for (const shelf of board.shelves) {
    for (const option of options) {
      if (option.h > shelf.h) continue;
      if (shelf.used + option.w > binW) continue;
      const leftover = binW - (shelf.used + option.w);
      if (!best || leftover < best.leftover) best = { shelf, option, leftover };
    }
  }
  if (best) {
    addColumn(best.shelf, id, best.option);
    return true;
  }

  const usedY = board.shelves.reduce((sum, shelf) => sum + shelf.h, 0);
  for (const option of options) {
    if (option.w > binW || usedY + option.h > binH) continue;
    const shelf: Shelf = { y: usedY, h: option.h, used: 0, columns: [] };
    addColumn(shelf, id, option);
    board.shelves.push(shelf);
    return true;
  }
  return false;
}

function addColumn(shelf: Shelf, id: string, option: { w: number; h: number; rotated: boolean }) {
  const column: Column = { x: shelf.used, w: option.w, used: option.h, parts: [] };
  column.parts.push({
    id,
    rotated: option.rotated,
    x: column.x,
    y: shelf.y,
    w: option.w,
    h: option.h,
  });
  shelf.used += option.w;
  shelf.columns.push(column);
}
