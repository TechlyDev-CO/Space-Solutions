import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "./plan";

export function GuideButton({ projectId, snapshot }: { projectId: string; snapshot: Snapshot }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!open) return;
    const modal = dialog.current!;
    const child = frame.current!;
    function send(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== child.contentWindow || event.data !== "cut-guide-ready")
        return;
      child.contentWindow?.postMessage({ type: "cut-plan", projectId, snapshot }, location.origin);
    }
    window.addEventListener("message", send);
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
            <button className="min-h-11 self-start px-4" type="button" onClick={() => dialog.current?.close()}>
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
