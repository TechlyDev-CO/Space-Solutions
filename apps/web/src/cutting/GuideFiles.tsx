import Download from "lucide-react/icons/download";
import { btnFile } from "../ui/cls";
import type { Snapshot } from "./plan";
import { bytes } from "./saved";

const FILES = [
  { key: "pdf", label: "PDF", ext: "pdf", type: "application/pdf" },
  { key: "excel", label: "Excel", ext: "xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
] as const;

/** The documents saved with a cut guide, exactly as they were made. */
export function GuideFiles({ snapshot }: { snapshot: Snapshot }) {
  return FILES.map(({ key, label, ext, type }) => {
    const content = snapshot[key];
    if (!content) return null;
    return (
      <button
        key={key}
        type="button"
        className={btnFile}
        aria-label={`Download ${label}`}
        onClick={() => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([bytes(content)], { type }));
          link.download = `${snapshot.title} - Cutlist.${ext}`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }}
      >
        <Download aria-hidden="true" />
        {label}
      </button>
    );
  });
}
