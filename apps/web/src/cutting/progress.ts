import type { SavedGuide } from "../book";

/** Ticks are stored per plan ID. Bring them along once when a new version of a saved plan replaces the last one. */
export function carryProgress(
  saved: Pick<SavedGuide, "id" | "progressId" | "recut">,
  storage: Pick<Storage, "getItem" | "setItem">,
) {
  if (!saved.progressId) return;
  const from = "cabinet-guide:" + saved.progressId,
    to = "cabinet-guide:" + saved.id;
  const seconds = storage.getItem(from + "-interval");
  if (seconds && !storage.getItem(to + "-interval")) storage.setItem(to + "-interval", seconds);
  const previous = storage.getItem(from);
  if (!previous || storage.getItem(to)) return;
  if (!saved.recut?.length) return storage.setItem(to, previous);
  // A tick names a cut by its number. On a sheet laid out again that number is a different cut.
  try {
    const { done, sheet, step } = JSON.parse(previous);
    const replaced = (index: unknown) => saved.recut!.includes(Number(index) + 1);
    storage.setItem(
      to,
      JSON.stringify({
        done: done.filter((tick: string) => !replaced(tick.split("-")[0])),
        sheet,
        step: replaced(sheet) ? 0 : step,
      }),
    );
  } catch {
    // Unreadable progress is no progress.
  }
}
