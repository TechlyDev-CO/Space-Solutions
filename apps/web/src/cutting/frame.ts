import { useEffect, useRef, type RefObject } from "react";
import type { SavedGuide } from "../book";
import type { Snapshot } from "./plan";
import type { GuideSpot } from "./player";
import { carryProgress, previousProgress, type InheritedProgress } from "./progress";

/** The plan a page hands to the guide it holds. */
export interface GuideSource {
  projectId: string;
  snapshot: Snapshot;
  saved?: Pick<SavedGuide, "id" | "progressId" | "recut">;
}

export interface PlanMessage {
  type: "cut-plan";
  projectId: string;
  snapshot: Snapshot;
  progressId?: string;
  inherited?: InheritedProgress;
  layouts?: boolean;
  revised?: number[];
  embed?: boolean;
  at?: GuideSpot;
}

type FrameMessage =
  | "cut-guide-ready"
  | { type: "cut-height"; height: number }
  | { type: "cut-open"; at: GuideSpot }
  | { type: "cut-close" };

/** Resume claims the previous version's checks. Looking at the sheets, or opening one from there, only reads them. */
function planMessage({ projectId, snapshot, saved }: GuideSource, how: { resume?: boolean; embed?: boolean; at?: GuideSpot }): PlanMessage {
  let inherited: InheritedProgress | undefined;
  try {
    if (saved && how.resume) carryProgress(saved, localStorage);
    else if (saved) inherited = previousProgress(saved, localStorage);
  } catch {
    // Storage is optional on shared devices.
  }
  return {
    type: "cut-plan",
    projectId,
    snapshot,
    progressId: saved?.id,
    revised: saved?.recut,
    inherited,
    layouts: !how.resume,
    embed: how.embed,
    at: how.at,
  };
}

/** Answers a guide frame when it asks for its plan, and passes on everything else it says. */
export function useGuideFrame(
  frame: RefObject<HTMLIFrameElement | null>,
  source: GuideSource,
  how: { resume?: boolean; embed?: boolean; at?: GuideSpot },
  onMessage: (message: Exclude<FrameMessage, string>) => void,
) {
  const live = useRef({ source, how, onMessage });
  live.current = { source, how, onMessage };
  useEffect(() => {
    function receive(event: MessageEvent<FrameMessage>) {
      const child = frame.current?.contentWindow;
      if (!child || event.origin !== location.origin || event.source !== child) return;
      if (event.data === "cut-guide-ready") child.postMessage(planMessage(live.current.source, live.current.how), location.origin);
      else if (typeof event.data === "object") live.current.onMessage(event.data);
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frame]);
}

export const GUIDE_SRC = "/?cutlist#local";
