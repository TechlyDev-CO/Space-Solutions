import { beforeEach, expect, test } from "vitest";
import { carryProgress, doneBySheet, planId, previousProgress } from "./progress";

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
};
const old = "cabinet-guide:old",
  current = "cabinet-guide:new";
const read = () => JSON.parse(store.get(current)!);
beforeEach(() => {
  store.clear();
  store.set(old, JSON.stringify({ done: ["0-3", "1-0", "11-0", "11-1"], sheet: 11, step: 2 }));
  store.set(old + "-interval", "8");
});

test("a new version of the same plan keeps every tick and the timer", () => {
  carryProgress({ id: "new", progressId: "old" }, storage);
  expect(read()).toEqual({ done: ["0-3", "1-0", "11-0", "11-1"], sheet: 11, step: 2 });
  expect(store.get(current + "-interval")).toBe("8");
});

test("a sheet laid out again starts clean, without touching the others", () => {
  carryProgress({ id: "new", progressId: "old", recut: [12] }, storage);
  // Ticks belong to cuts of the old layout. Sheet 2 must not match "12".
  expect(read()).toEqual({ done: ["0-3", "1-0"], sheet: 11, step: 0 });
});

test("ticks already made on the current plan are never replaced", () => {
  store.set(current, JSON.stringify({ done: ["11-4"], sheet: 11, step: 5 }));
  carryProgress({ id: "new", progressId: "old", recut: [12] }, storage);
  expect(read().done).toEqual(["11-4"]);
});

test("no earlier plan, or unreadable progress, leaves nothing behind", () => {
  carryProgress({ id: "new" }, storage);
  store.set(old, "not json");
  carryProgress({ id: "new", progressId: "old", recut: [12] }, storage);
  expect(store.has(current)).toBe(false);
});

test("previewing the revised layout does not freeze checks or the timer from the old guide", () => {
  const saved = { id: "new", progressId: "old", recut: [12] };
  const preview = previousProgress(saved, storage);
  expect(JSON.parse(preview.checklist!)).toEqual({ done: ["0-3", "1-0"], sheet: 11, step: 0 });
  expect(preview.interval).toBe("8");
  expect(store.has(current)).toBe(false);
  expect(store.has(current + "-interval")).toBe(false);

  store.set(old, JSON.stringify({ done: ["1-0", "11-0"], sheet: 1, step: 1 }));
  store.set(old + "-interval", "12");
  carryProgress(saved, storage);
  expect(read()).toEqual({ done: ["1-0"], sheet: 1, step: 1 });
  expect(store.get(current + "-interval")).toBe("12");
});

test("the sheet overview counts checks without starting a checklist", () => {
  const saved = { id: "new", progressId: "old", recut: [12] } as Parameters<typeof doneBySheet>[1];
  expect(doneBySheet("new", saved, 12, storage)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(store.has(current)).toBe(false);
  store.set(current, JSON.stringify({ done: ["11-4", "11-4", "40-0"] }));
  expect(doneBySheet("new", saved, 12, storage)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  store.set(current, "not json");
  expect(doneBySheet("new", saved, 2, storage)).toEqual([0, 0]);
  expect(doneBySheet("other", undefined, 2, storage)).toEqual([0, 0]);
});

test("a plan keeps its id until its layout or project changes", async () => {
  const plan = { version: 1, title: "A", sheets: [], kerf: 0.125, trim: 0, metric: false } as unknown as Parameters<typeof planId>[1];
  const id = await planId("job", plan);
  expect(await planId("job", { ...plan, title: "B", metric: true })).toBe(id);
  expect(await planId("job", { ...plan, kerf: 0.1 })).not.toBe(id);
  expect(await planId("another", plan)).not.toBe(id);
});
