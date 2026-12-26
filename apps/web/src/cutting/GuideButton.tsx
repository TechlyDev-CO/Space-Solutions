import { useEffect, useRef, useState } from "react";
import { btnQuiet } from "../ui/cls";
import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";
import { carryProgress } from "./progress";

/** Opens the cut guide for a plan generated from the project's current pieces. */
export function GuideButton(props: {
  projectId: string;
  snapshot: Snapshot;
  recalculated?: boolean;
  saved?: Pick<SavedGuide, "id" | "progressId" | "recut">;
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
      try {
        if (props.saved) carryProgress(props.saved, localStorage);
      } catch {
        // Storage is optional on shared devices.
      }
      child.contentWindow?.postMessage(
        { type: "cut-plan", projectId: props.projectId, snapshot: props.snapshot, progressId: props.saved?.id },
        location.origin,
      );
    }
    window.addEventListener("message", send);
    modal.showModal();
    child.src = "/?cutlist#local";
    return () => window.removeEventListener("message", send);
  }, [open]);
  return (
    <>
      <button
        className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-saw px-8 text-lg font-semibold text-on-saw hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink print:hidden"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
        {props.recalculated ? "Open recalculated guide" : "Open cut guide"}
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-label="Cut guide"
          onClose={() => setOpen(false)}
          className="m-auto h-dvh w-screen max-h-none max-w-none bg-bg p-0 text-ink"
        >
          <div className="flex h-full flex-col">
            <div className="flex items-center border-b border-line bg-panel px-3 py-2">
              <button type="button" className={btnQuiet} onClick={() => dialog.current?.close()}>
                <span aria-hidden="true">←</span> Back to cut list
              </button>
            </div>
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
