import { useEffect, useRef, useState } from "react";
import { btnQuiet } from "../ui/cls";
import { GUIDE_SRC, useGuideFrame, type GuideSource } from "./frame";
import type { GuideSpot } from "./player";

/** The cut guide over the whole window. It resumes, or opens at one place when `at` names it. */
export function GuideDialog({ at, onClose, ...source }: GuideSource & { at?: GuideSpot; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  useGuideFrame(frame, source, { resume: !at, at }, (message) => {
    if (message.type === "cut-close") dialog.current?.close();
  });
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-label="Cut guide"
      onClose={onClose}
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
          src={GUIDE_SRC}
          className="min-h-0 w-full flex-1 border-0"
          title="Sheet cutting instructions"
          allow="fullscreen"
        />
      </div>
    </dialog>
  );
}

/** Opens the cut guide for a plan generated from the project's current pieces. */
export function GuideButton({ recalculated, ...source }: GuideSource & { recalculated?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-saw px-8 text-lg font-semibold text-on-saw hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink print:hidden"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
          <path d="M7 4.5v15l12-7.5z" />
        </svg>
        {recalculated ? "Open recalculated guide" : "Open cut guide"}
      </button>
      {open && <GuideDialog {...source} onClose={() => setOpen(false)} />}
    </>
  );
}
