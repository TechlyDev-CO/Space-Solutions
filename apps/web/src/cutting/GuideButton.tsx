import { useEffect, useRef, useState } from "react";
import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";

type Source = { projectId: string; snapshot: Snapshot } | { saved: SavedGuide };

// Only a well-formed plan ID and key can become a guide address.
export function savedGuideSrc(guide: SavedGuide) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(guide.id) && /^[A-Za-z0-9_-]{43}$/.test(guide.key)
    ? "/?cutlist#" + guide.id + "." + guide.key
    : null;
}

export function GuideButton(props: Source) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = "saved" in props ? savedGuideSrc(props.saved) : "/?cutlist#local";
  useEffect(() => {
    if (!open || !src) return;
    const modal = dialog.current!;
    const child = frame.current!;
    function send(event: MessageEvent) {
      if (
        "saved" in props ||
        event.origin !== location.origin ||
        event.source !== child.contentWindow ||
        event.data !== "cut-guide-ready"
      )
        return;
      child.contentWindow?.postMessage(
        { type: "cut-plan", projectId: props.projectId, snapshot: props.snapshot },
        location.origin,
      );
    }
    window.addEventListener("message", send);
    if ("saved" in props && props.saved.progressId) {
      // A revoked address may still have the operator's checklist on this device.
      try {
        for (const suffix of ["", "-interval"]) {
          const old = localStorage.getItem("cabinet-guide:" + props.saved.progressId + suffix);
          const next = "cabinet-guide:" + props.saved.id + suffix;
          if (old && !localStorage.getItem(next)) localStorage.setItem(next, old);
        }
      } catch {
        /* Storage is optional. */
      }
    }
    modal.showModal();
    child.src = src;
    return () => window.removeEventListener("message", send);
  }, [open]);
  if (!src) return null;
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
              {"saved" in props ? "← Back to project" : "← Back to cut list"}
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
