import { useEffect, useRef, useState } from "react";
import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";
import { carryProgress } from "./progress";

/** Opens the cut guide for a plan generated from the project's current pieces. */
export function GuideButton(props: {
  projectId: string;
  snapshot: Snapshot;
  className?: string;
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
      child.contentWindow?.postMessage(
        { type: "cut-plan", projectId: props.projectId, snapshot: props.snapshot, progressId: props.saved?.id },
        location.origin,
      );
    }
    window.addEventListener("message", send);
    // Keep progress under the current guide ID. Only migrate a previous checklist once.
    try {
      if (props.saved) carryProgress(props.saved, localStorage);
    } catch {
      // Storage is optional on shared devices.
    }
    modal.showModal();
    child.src = "/?cutlist#local";
    return () => window.removeEventListener("message", send);
  }, [open]);
  return (
    <>
      <button
        className={
          props.className ??
          "inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-saw px-8 text-lg font-semibold text-on-saw hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink print:hidden"
        }
        type="button"
        aria-label="Start cutting: open cut guide"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
        Start cutting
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
