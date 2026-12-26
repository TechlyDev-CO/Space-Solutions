import { readyForHandoff } from "./installation";
import type { JobDetails } from "../book";

export const stages = { all: "All jobs", design: "Design", review: "Review", install: "Install", done: "Complete" };
export function stageFor(details?: JobDetails, status?: string, siteSaved = true): keyof typeof stages {
  if (details?.site?.complete === true) return siteSaved && readyForHandoff(details.site) ? "done" : "install";
  if (details?.site?.date || details?.site?.notes?.length || details?.site?.checked?.length || status === "accepted")
    return "install";
  return status === "sent" ? "review" : "design";
}

// Decorative examples belong to the local sample workspace only.
const samples: Record<string, string> = {
  "sample-kitchen": "pantry",
  "builders-kitchen": "office",
  "builders-bath": "mudroom",
  "homes-loft": "wardrobe",
};
export function sampleImage(id: string) {
  return Object.hasOwn(samples, id) ? "/studio/" + samples[id] + ".webp" : undefined;
}
