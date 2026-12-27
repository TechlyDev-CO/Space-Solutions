import { useEffect, useMemo, useRef, useState } from "react";
import type { SavedGuide } from "../book";
import { restoreChecks, storeChecks, Work, type Place, type Plan } from "./checklist";
import { makePlan, type Snapshot } from "./plan";
import { carryProgress, planId, previousProgress } from "./progress";

export interface GuideSource {
  projectId: string;
  snapshot: Snapshot;
  saved?: Pick<SavedGuide, "id" | "progressId" | "recut">;
}

interface GuideState {
  work: Work;
  sheet: number;
  step: number;
  /** A piece chosen to cut up next. The guide finishes it, then goes back for what that skipped. */
  picked: string;
  /** The finished panel that was tapped to get here. */
  panel: string;
  /** False when this browser didn't keep the last change, so it lasts only while the page is open. */
  stored: boolean;
}

export interface Guide extends GuideState {
  plan: Plan;
  /** Changes with the plan, so what someone opened on one plan is never looked up on another. */
  version: number;
  /** Sheets, counted from 1, whose saved layout was replaced. */
  revised: number[];
  seconds: number;
  /** Continue from the last cut, bringing over the checks of the version before this one. */
  resume(): void;
  /** Show a cut. Without a step, the first one still open on that sheet. */
  go(sheet: number, step?: number, more?: { picked?: string; panel?: string }): void;
  /** Turn to a cut without leaving the picked piece it belongs to. */
  turn(to: Place | null): void;
  mark(sheet: number, step: number, done: boolean, stay?: boolean): void;
  clear(sheet: number): void;
  restart(): void;
  setSeconds(seconds: number): void;
}

export const validSeconds = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3600;
let versions = 0;
const keyOf = (id: string) => "cabinet-guide:" + id;

/**
 * One plan with its checklist. The checks stay in this browser and follow other tabs. Looking at a plan never starts
 * its checklist: until a cut is marked or the guide is opened, the checks of the version before it are only shown.
 */
export function useGuide(source: GuideSource | null | undefined): Guide | null {
  const snapshot = source?.snapshot;
  const saved = source?.saved;
  const plan = useMemo(() => {
    if (!snapshot) return null;
    try {
      return makePlan(snapshot);
    } catch {
      return null;
    }
  }, [snapshot?.sheets, snapshot?.kerf, snapshot?.trim, snapshot?.metric, snapshot?.grain, snapshot?.title]);

  const version = useMemo(() => ++versions, [plan]);
  const fresh = (of: Plan): GuideState => ({ work: new Work(of, new Set()), sheet: 0, step: 0, picked: "", panel: "", stored: true });
  const [state, setState] = useState<GuideState | null>(() => plan && fresh(plan));
  const [seconds, setSeconds] = useState(5);
  const live = useRef(state);
  const id = useRef("");
  /** What someone did before the checklist arrived. Null once it is here. */
  const waiting = useRef<(() => void)[] | null>([]);
  const put = (next: GuideState | null) => {
    live.current = next;
    setState(next);
  };
  // A new plan never shows with the checks of the one before it.
  const current = plan && state?.work.plan === plan ? state : plan && fresh(plan);

  function read(keepPlace = false) {
    if (!plan) return;
    const base = live.current?.work.plan === plan ? live.current : fresh(plan);
    // These checks are nowhere else.
    if (!base.stored) return;
    try {
      const inherited = saved ? previousProgress(saved, localStorage) : {};
      const checks = restoreChecks(plan, localStorage.getItem(keyOf(id.current)) ?? inherited.checklist);
      const every = Number(localStorage.getItem(keyOf(id.current) + "-interval") ?? inherited.interval);
      if (validSeconds(every)) setSeconds(every);
      const work = new Work(plan, checks?.done ?? new Set());
      put(keepPlace || !checks ? { ...base, work } : { ...base, work, sheet: checks.sheet, step: checks.step, picked: "", panel: "" });
    } catch {
      put({ ...base, stored: false });
    }
  }

  useEffect(() => {
    if (!plan || !source) return put(null);
    let gone = false;
    id.current = "";
    waiting.current = [];
    put(fresh(plan));
    setSeconds(5);
    const begin = () => {
      const actions = waiting.current ?? [];
      waiting.current = null;
      for (const act of actions) act();
    };
    void (saved ? Promise.resolve(saved.id) : planId(source.projectId, source.snapshot)).then(
      (found) => {
        if (gone) return;
        id.current = found;
        read();
        begin();
      },
      () => {
        if (gone) return;
        put({ ...fresh(plan), stored: false });
        begin();
      },
    );
    // Another tab changed these checks, or the ones they come from.
    const update = (event: StorageEvent) => {
      if (!id.current) return;
      const inherited = saved?.progressId && keyOf(saved.progressId);
      if (event.key === null || event.key === keyOf(id.current) || (event.key === inherited && !localStorage.getItem(keyOf(id.current)))) read(true);
    };
    window.addEventListener("storage", update);
    return () => {
      gone = true;
      window.removeEventListener("storage", update);
    };
  }, [plan, source?.projectId, saved?.id, saved?.progressId, saved?.recut?.join()]);

  function save(next: GuideState, claim: boolean) {
    try {
      const key = keyOf(id.current);
      const unsaved = !next.stored && next.work.done.size > 0;
      if (id.current && (claim || unsaved || localStorage.getItem(key))) {
        localStorage.setItem(key, storeChecks(next.work.plan, { done: next.work.done, sheet: next.sheet, step: next.step }));
        next = { ...next, stored: true };
      }
      put(next);
    } catch {
      put({ ...next, stored: false });
    }
  }

  if (!plan || !current) return null;
  /** Another tab may have marked a cut a moment ago, so every change starts from the checks as they are stored. */
  const now = (): GuideState => {
    const base = live.current?.work.plan === plan ? live.current : current;
    if (!id.current || !base.stored) return base;
    try {
      const checks = restoreChecks(plan, localStorage.getItem(keyOf(id.current)));
      return checks ? { ...base, work: new Work(plan, checks.done) } : base;
    } catch {
      return base;
    }
  };
  const act = (run: () => void) => (waiting.current ? void waiting.current.push(run) : run());
  const go: Guide["go"] = (sheet, step, { picked = "", panel = "" } = {}) =>
    act(() => {
      const state = now();
      save({ ...state, sheet, step: step ?? state.work.ready(sheet)[0] ?? 0, picked, panel }, false);
    });
  return {
    ...current,
    plan,
    version,
    revised: saved?.recut ?? [],
    seconds,
    go,
    resume: () =>
      act(() => {
        try {
          if (saved) carryProgress(saved, localStorage);
          read();
        } catch {
          put({ ...now(), stored: false });
        }
        // Open on work to do, not on a cut that is already made.
        const { work, sheet, step } = now();
        const next = work.checked(sheet, step) ? work.nextJob(sheet) : null;
        if (next) go(...next);
      }),
    turn: (to) =>
      act(() => {
        if (!to) return;
        const state = now();
        save({ ...state, sheet: to[0], step: to[1], panel: "", picked: state.work.keeps(state.picked, state.sheet, to) }, false);
      }),
    mark: (sheet, step, done, stay) =>
      act(() => {
        const state = now();
        if (done && state.work.state(sheet, step) !== "Ready") return put(state);
        const work = done ? state.work.mark(sheet, step) : state.work.undo(sheet, step);
        save({ ...state, work, ...(stay ? {} : { sheet, step: work.ready(sheet)[0] ?? 0, picked: "", panel: "" }) }, true);
      }),
    clear: (sheet) =>
      act(() => {
        const state = now();
        save({ ...state, work: state.work.clear(sheet), ...(state.sheet === sheet ? { step: 0, picked: "" } : {}) }, true);
      }),
    restart: () => act(() => save({ ...now(), work: new Work(plan, new Set()), sheet: 0, step: 0, picked: "", panel: "" }, true)),
    setSeconds: (n) =>
      act(() => {
        setSeconds(n);
        try {
          if (id.current) localStorage.setItem(keyOf(id.current) + "-interval", String(n));
        } catch {
          // The timer still works for this visit.
        }
      }),
  };
}
