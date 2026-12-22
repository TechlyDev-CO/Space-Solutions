import type { JobBook, JobDetails } from "./book";
import type { JobPart } from "@cabinet-studio/shop";

type Write = () => Promise<void>;
export type SaveStatus = { pending: boolean; error?: string };

interface Writers {
  project: (id: string, parts: JobPart[] | null, details?: JobDetails, expectedSite?: JobDetails["site"]) => Promise<void>;
  catalog: (book: JobBook) => Promise<void>;
}

/** Serialize writes per open shop. Keep failed snapshots until a successful retry or a newer edit. */
export function shopSaves(initial: JobBook, writers: Writers, report: (status: SaveStatus) => void) {
  let observed = initial;
  const savedParts = { ...initial.parts };
  const savedDetails = { ...initial.details };
  const pending = new Map<string, Write>();
  const failed = new Map<string, string>();
  let tail = Promise.resolve();

  function notify() {
    report({ pending: pending.size > 0, error: failed.values().next().value });
  }

  function schedule(key: string, write: Write) {
    pending.set(key, write);
    failed.delete(key);
    notify();
    tail = tail.then(async () => {
      if (pending.get(key) !== write) return;
      try {
        await write();
        if (pending.get(key) === write) pending.delete(key);
      } catch (error) {
        if (pending.get(key) === write)
          failed.set(key, error instanceof Error ? error.message : "The shop could not be saved.");
      }
      notify();
    });
  }

  function retry() {
    for (const key of failed.keys()) schedule(key, pending.get(key)!);
  }

  function update(book: JobBook) {
    if (observed === book) return;
    const previous = observed;
    observed = book;
    for (const id of new Set([...Object.keys(book.parts), ...Object.keys(book.details)])) {
      const parts = book.parts[id];
      const details = book.details[id];
      if (parts === previous.parts[id] && details === previous.details[id]) continue;
      schedule("project:" + id, async () => {
        // Compare at execution time. A previous write may have failed while this edit was queued.
        await writers.project(id, savedParts[id] === parts ? null : parts, details, savedDetails[id]?.site);
        if (details) savedDetails[id] = details;
        savedParts[id] = parts;
      });
    }
    if (previous.materials !== book.materials || previous.materialMap !== book.materialMap)
      schedule("catalog", () => writers.catalog(book));
    retry();
  }

  return {
    update,
    retry,
    layer(key: string, write: Write) {
      schedule("settings:" + key, write);
      retry();
    },
    async flush() {
      while (true) {
        const queued = tail;
        await queued;
        if (tail === queued) return pending.size === 0;
      }
    },
  };
}
