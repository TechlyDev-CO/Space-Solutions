import { useEffect, useRef, useState } from "react";
import { GUIDE_SRC, useGuideFrame, type GuideSource } from "./frame";
import { GuideDialog } from "./GuideButton";
import type { GuideSpot } from "./player";
import { planId } from "./progress";

/**
 * The guide's own sheets, as part of the page: ready cuts, measurements, checks, big cuts and zoom. It is the same
 * code and the same checklist as the full guide, so neither can show something the other does not.
 */
export function GuideSheets({ view = "sheets", hidden, ...source }: GuideSource & { view?: "sheets" | "parts"; hidden?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(0);
  const [at, setAt] = useState<GuideSpot>();
  const [plan, setPlan] = useState("");
  const [again, setAgain] = useState(0);
  const { snapshot, projectId, saved } = source;

  useGuideFrame(frame, source, { embed: true }, (message) => {
    // A hidden frame has no height. Keep the last one so nothing jumps when it shows again.
    if (message.type === "cut-height" && message.height) setHeight(message.height);
    if (message.type === "cut-open") setAt(message.at);
  });

  // The frame starts over only when what it draws changes, not on every render here.
  useEffect(() => {
    let gone = false;
    void planId(saved?.id ?? projectId, snapshot).then((id) => {
      if (!gone) setPlan([id, saved?.id, snapshot.metric, snapshot.grain, snapshot.title].join());
    });
    return () => {
      gone = true;
    };
  }, [projectId, snapshot.sheets, snapshot.kerf, snapshot.trim, snapshot.metric, snapshot.grain, snapshot.title, saved?.id]);

  // Until this version has its own checks it shows the ones from the version before, which may still be in use.
  useEffect(() => {
    if (!saved?.progressId) return;
    const previous = "cabinet-guide:" + saved.progressId;
    const update = (event: StorageEvent) => {
      if (event.key === previous && !localStorage.getItem("cabinet-guide:" + saved.id)) setAgain((n) => n + 1);
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [saved?.id, saved?.progressId]);

  const ready = height > 0;
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "cut-view", view }, location.origin);
  }, [view, ready, plan, again]);

  return (
    <div hidden={hidden} className="guide-sheets">
      {!ready ? (
        <p role="status" className="py-8 text-center text-mute">
          Drawing the sheets…
        </p>
      ) : null}
      {plan ? (
        <iframe
          key={plan + again}
          ref={frame}
          src={GUIDE_SRC}
          title="Sheet layouts"
          className="block w-full border-0"
          style={{ height, colorScheme: "light" }}
        />
      ) : null}
      {at ? <GuideDialog {...source} at={at} onClose={() => setAt(undefined)} /> : null}
    </div>
  );
}
