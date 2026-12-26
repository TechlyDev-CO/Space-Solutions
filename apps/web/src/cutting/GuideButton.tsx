import { useEffect, useRef, useState } from "react";
import { btnQuiet } from "../ui/cls";
import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";
import { carryProgress, previousProgress, type InheritedProgress } from "./progress";

/** Opens the cut guide for a plan generated from the project's current pieces. */
export function GuideButton(props: {
  projectId: string;
  snapshot: Snapshot;
  recalculated?: boolean;
  saved?: Pick<SavedGuide, "id" | "progressId" | "recut">;
}) {
  const [open, setOpen] = useState<"resume" | "layouts" | null>(null);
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
      let inherited: InheritedProgress | undefined;
      try {
        if (props.saved) {
          if (open === "layouts") inherited = previousProgress(props.saved, localStorage);
          else carryProgress(props.saved, localStorage);
        }
      } catch {
        // Storage is optional on shared devices.
      }
      child.contentWindow?.postMessage(
        { type: "cut-plan", projectId: props.projectId, snapshot: props.snapshot, progressId: props.saved?.id, inherited },
        location.origin,
      );
    }
    window.addEventListener("message", send);
    modal.showModal();
    child.src = open === "layouts" ? "/?cutlist&layouts#local" : "/?cutlist#local";
    return () => window.removeEventListener("message", send);
  }, [open]);
  return (
    <>
      <button
        className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-saw px-8 text-lg font-semibold text-on-saw hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink print:hidden"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen("resume")}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
        {props.recalculated ? "Open recalculated guide" : "Open cut guide"}
      </button>
      <button
        type="button"
        className={btnQuiet + " print:hidden"}
        aria-haspopup="dialog"
        onClick={() => setOpen("layouts")}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 12h18M11 3v9m4 0v9" />
        </svg>
        See all sheet layouts
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-label="Cut guide"
          onClose={() => setOpen(null)}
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
