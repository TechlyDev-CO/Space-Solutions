import { useEffect, useState } from "react";
import type { SavedGuide } from "../book";
import { makePlan, type Snapshot } from "./plan";
import { loadGuide } from "./saved";

// Only load the current project's binding. Never persist a decrypted workbook in the job book.
export function useWorkbook(source?: SavedGuide) {
  const [loaded, setLoaded] = useState<{ source: SavedGuide; plan?: Snapshot }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setLoaded(undefined);
    if (source?.materialKey) {
      loadGuide(source.id, source.key)
        .then((plan) => {
          if (!current) return;
          makePlan(plan);
          setLoaded({ source, plan });
        })
        .catch(() => {
          if (current) setLoaded({ source });
        });
    }
    return () => {
      current = false;
    };
  }, [source, attempt]);
  if (!source?.materialKey) return { state: "none" as const };
  if (loaded?.source !== source) return { state: "loading" as const };
  if (!loaded.plan) return { state: "error" as const, retry: () => retry((n) => n + 1) };
  return { state: "ready" as const, plan: loaded.plan };
}
