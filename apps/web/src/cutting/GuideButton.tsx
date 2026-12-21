import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "./plan";

/** Opens the cut guide for a plan generated from the project's current pieces. */
export function GuideButton(props: {
  projectId: string;
  snapshot: Snapshot;
  saved?: { id: string; progressId?: string };
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!open) return;
    const modal = dialog.current!;
    const child = frame.current!;
    function send(event: MessageEvent) {
      if (
        event.origin !== location.origin ||
        event.source !== child.contentWindow ||
        event.data !== "cut-guide-ready"
      )
        return;
      child.contentWindow?.postMessage(
        { type: "cut-plan", projectId: props.projectId, snapshot: props.snapshot, progressId: props.saved?.id },
        location.origin,
      );
    }
    window.addEventListener("message", send);
    // Keep progress under the current guide ID. Only migrate a previous checklist once.
    const saved = props.saved;
    if (saved?.progressId) {
      try {
        for (const suffix of ["", "-interval"]) {
          const previous = localStorage.getItem("cabinet-guide:" + saved.progressId + suffix);
          const current = "cabinet-guide:" + saved.id + suffix;
          if (previous && !localStorage.getItem(current)) localStorage.setItem(current, previous);
        }
      } catch {
        // Storage is optional on shared devices.
      }
    }
    modal.showModal();
    child.src = "/?cutlist#local";
    return () => window.removeEventListener("message", send);
  }, [open]);
  return (
    <>
      <button className="studio-action print:hidden" type="button" onClick={() => setOpen(true)}>
        Open cut guide
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-label="Cut guide"
          onClose={() => setOpen(false)}
          className="m-auto h-dvh w-screen max-h-none max-w-none bg-ply p-0 text-ink"
        >
          <div className="flex h-full flex-col">
            <button type="button" className="min-h-11 self-start px-4" onClick={() => dialog.current?.close()}>
              ← Back to cut list
            </button>
            <iframe
              ref={frame}
              className="w-full min-h-0 flex-1 border-0"
              title="Sheet cutting instructions"
              allowFullScreen
            />
          </div>
        </dialog>
      )}
    </>
  );
}
