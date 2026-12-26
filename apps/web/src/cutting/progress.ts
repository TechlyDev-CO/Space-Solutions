import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";

type Guide = Pick<SavedGuide, "id" | "progressId" | "recut">;
export type InheritedProgress = { checklist?: string; interval?: string };

/** Read the previous plan without committing its checks just because someone looked at the layouts. */
export function previousProgress(saved: Guide, storage: Pick<Storage, "getItem">): InheritedProgress {
  if (!saved.progressId) return {};
  const from = "cabinet-guide:" + saved.progressId;
  const interval = storage.getItem(from + "-interval") ?? undefined;
  const previous = storage.getItem(from);
  if (!previous) return { interval };
  if (!saved.recut?.length) return { interval, checklist: previous };
  // A tick names a cut by its number. On a sheet laid out again that number is a different cut.
  try {
    const { done, sheet, step } = JSON.parse(previous);
    const replaced = (index: unknown) => saved.recut!.includes(Number(index) + 1);
    return {
      interval,
      checklist: JSON.stringify({
        done: done.filter((tick: string) => !replaced(tick.split("-")[0])),
        sheet,
        step: replaced(sheet) ? 0 : step,
      }),
    };
  } catch {
    return { interval };
  }
}

/** Resume copies each value once. A checklist already saved on this revision always wins. */
export function carryProgress(saved: Guide, storage: Pick<Storage, "getItem" | "setItem">) {
  const { interval, checklist } = previousProgress(saved, storage);
  const to = "cabinet-guide:" + saved.id;
  if (interval && !storage.getItem(to + "-interval")) storage.setItem(to + "-interval", interval);
  if (checklist && !storage.getItem(to)) storage.setItem(to, checklist);
}

/** A plan nobody saved is known by its contents, so the same layout keeps its checklist. */
export async function planId(projectId: string, { sheets, kerf, trim }: Snapshot): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([projectId, sheets, kerf, trim]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return btoa(String.fromCharCode(...digest));
}

/** How many cuts are checked off on each sheet. Only reads: looking at the sheets never starts a checklist. */
export function doneBySheet(id: string, saved: Guide | undefined, sheets: number, storage: Pick<Storage, "getItem">): number[] {
  const counts = Array<number>(sheets).fill(0);
  try {
    const text = storage.getItem("cabinet-guide:" + id) ?? (saved && previousProgress(saved, storage).checklist);
    const { done } = JSON.parse(text ?? "{}");
    for (const tick of new Set<string>(Array.isArray(done) ? done : [])) {
      const sheet = Number(tick.split("-")[0]);
      if (sheet in counts) counts[sheet] += 1;
    }
  } catch {
    // An unreadable checklist counts as none.
  }
  return counts;
}
