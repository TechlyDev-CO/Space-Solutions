import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import Alert from "lucide-react/icons/triangle-alert";
import Check from "lucide-react/icons/check";
import CheckCircle from "lucide-react/icons/circle-check";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Expand from "lucide-react/icons/expand";
import Part from "lucide-react/icons/rectangle-horizontal";
import Offcut from "lucide-react/icons/square-dashed";
import Pause from "lucide-react/icons/pause";
import Play from "lucide-react/icons/play";
import Restart from "lucide-react/icons/rotate-ccw";
import Scissors from "lucide-react/icons/scissors";
import Close from "lucide-react/icons/x";
import { sizes, stockOf, two, type PlanCut } from "./checklist";
import { StepDrawing } from "./StepDrawing";
import { validSeconds, type Guide } from "./useGuide";

const KINDS = { part: "Final size", keep: "Cut again later", off: "Offcut", trim: "Edge trim" };
const ICONS = { part: Part, keep: Scissors, off: Offcut, trim: Alert };

/** One cut at a time, for the saw: where to measure, what the cut makes and a check when it is done. */
export function CutPlayer({ guide: source, onFinished }: { guide: Guide; onFinished: () => void }) {
  const { plan, work, sheet: i, step: j, picked, seconds } = source;
  const { f, dim } = sizes(plan);
  const sheet = plan.sheets[i];
  const cut = sheet.cuts[j];
  const root = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState("top");
  const latest = useRef(source);
  latest.current = source;

  const next = work.upcoming([i, j], picked);
  const before = work.previous([i, j], picked);
  const overall = plan.sheets.slice(0, i).reduce((n, s) => n + s.cuts.length, 0) + j + 1;
  const state = work.state(i, j);
  const timer = useTimer(source, latest);
  // Going to a cut by hand, from the drawing or anywhere else here, ends auto-play.
  const guide: Guide = { ...source, go: (...to) => (timer.stop(), source.go(...to)) };
  const [wide, toggleWide] = useWide(root);

  const turn = (to: typeof next) => {
    timer.stop();
    guide.turn(to);
  };
  const cutDone = () => {
    timer.stop();
    guide.mark(i, j, true, true);
    const to = work.mark(i, j).upcoming([i, j], picked, true);
    if (to) return guide.turn(to);
    if (wide) toggleWide();
    onFinished();
  };

  // Arrow keys step through the guide unless a field or dialog has the keyboard.
  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (event) => {
    if (event.key === "Escape" && wide && !document.fullscreenElement) toggleWide();
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest("input, select, textarea, dialog, [role=radiogroup], [role=tablist]")) return;
    if (event.key === "ArrowRight") turn(next);
    if (event.key === "ArrowLeft") turn(before);
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  const jumpTo = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    let at = Math.max(0, Math.min(work.total - 1, Math.floor(((event.clientX - box.left) / box.width) * work.total)));
    for (const [n, s] of plan.sheets.entries()) {
      if (at < s.cuts.length) return guide.go(n, at);
      at -= s.cuts.length;
    }
  };

  // Which big piece this cut is part of, and how far along it is.
  const whole = picked ? work.piece(i, picked) : sheet.pieces.find((p) => p.big && p.cuts.includes(cut.step));
  const last = sheet.cuts[j - 1];
  const same = !!last && last.axis === cut.axis && Math.abs(last.value - cut.value) < 0.00005;
  const trim = cut.out[1].kind === "trim";

  return (
    <div className="cut-guide">
      <div className={"gPlayer" + (wide ? " wide" : "")} ref={root}>
        <div className="gTop">
          <div className="gWhere">
            <b className="gCount">
              Cut {overall} of {work.total}
            </b>
            <span>
              <select aria-label="Choose sheet" value={i} onChange={(e) => guide.go(+e.target.value)}>
                {plan.sheets.map((s, n) => (
                  <option key={n} value={n}>
                    Sheet {s.num} of {plan.sheets.length}
                  </option>
                ))}
              </select>
              <span className="gSheetSize">
                {dim(stockOf(sheet))}
                {plan.grain ? " · grain along " + f(stockOf(sheet)[2]) : ""}
              </span>
            </span>
          </div>
          <div className="gTools">
            <button
              type="button"
              className="gIcon gPlay"
              aria-pressed={timer.running}
              aria-label={timer.running ? "Pause auto-play" : timer.paused ? "Resume auto-play" : "Auto-play every few seconds"}
              title={timer.running ? "Pause auto-play" : "Auto-play every few seconds"}
              disabled={!next || !timer.valid}
              onClick={timer.running ? timer.pause : timer.start}
            >
              {timer.running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            </button>
            <label className="gSecs" title="Seconds per cut">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={3600}
                required
                aria-label="Seconds per cut for auto-play"
                value={timer.text}
                onFocus={timer.pause}
                onChange={(e) => timer.type(e.target.value)}
                onBlur={() => timer.type(String(seconds))}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              s
            </label>
            <button
              type="button"
              className="gIcon"
              title="Start over"
              aria-label="Start over"
              onClick={() => {
                if (work.done.size && !confirm(`Start over? This clears ${work.done.size} checked cuts in this browser.`)) return;
                timer.stop();
                guide.restart();
              }}
            >
              <Restart aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gIcon"
              aria-pressed={wide}
              title={wide ? "Exit full screen" : "Full screen"}
              aria-label={wide ? "Exit full screen" : "Full screen"}
              onClick={toggleWide}
            >
              {wide ? <Close aria-hidden="true" /> : <Expand aria-hidden="true" />}
            </button>
          </div>
        </div>
        <Track guide={guide} overall={overall} onClick={jumpTo}>
          <div className="timebar" aria-hidden="true" data-on={timer.running || timer.paused}>
            <div ref={timer.bar} />
          </div>
        </Track>
        <div className="gBody">
          <div className="gStage">
            <StepDrawing guide={guide} onEdge={setEdge} />
            {j === 0 ? (
              <div className="gBanner">
                <b>New sheet</b> · {dim(stockOf(sheet))} · {sheet.cuts.length} cuts · {sheet.parts.length} panels
              </div>
            ) : null}
          </div>
          <div className="gInfo">
            {whole ? (
              <div className={"gWhole" + (picked ? " on" : "")}>
                <span>
                  {picked ? "Cutting up " : "Part of "}
                  <b>{whole.ref}</b> · {dim(whole.rect)} · {whole.cuts.indexOf(cut.step) + 1} of {whole.cuts.length}
                </span>
                {picked ? (
                  <button type="button" onClick={() => guide.go(i, j)}>
                    All cuts
                  </button>
                ) : null}
              </div>
            ) : null}
            <p className="gPanel">
              {cut.ref === "Stock" ? "Sheet " : "Panel "}
              <b>{dim(cut.rect)}</b>
              {cut.ref === "Stock" ? null : <small>{cut.ref}</small>}
            </p>
            <div className="gMeasure" aria-live="polite">
              <span>Cut at</span>
              <strong>{f(cut.value)}</strong>
              {same ? <em>Same setting</em> : null}
            </div>
            <p className={"gHint" + (trim ? " caution" : "")}>
              {trim ? "Edge trim is narrower than the blade. Check support and clearance. " : ""}
              Measure from the {edge} edge, in {plan.metric ? "millimeters" : "inches"}.
            </p>
            <div className="gChips">
              {cut.out.map((out, n) => (
                <Result key={n} guide={guide} out={out} />
              ))}
            </div>
            <div className="gState" data-status={state}>
              {state === "Done" ? (
                <>
                  <span>
                    <Check aria-hidden="true" />
                    Cut done
                  </span>
                  <button type="button" onClick={() => (timer.stop(), guide.mark(i, j, false, true))}>
                    Undo
                  </button>
                </>
              ) : state === "Waiting" ? (
                <>
                  <span>Cut {two(work.depends(i, j) + 1)} comes first</span>
                  <button type="button" onClick={() => guide.go(i, work.depends(i, j))}>
                    Go to it
                  </button>
                </>
              ) : (
                <span>Not cut yet</span>
              )}
            </div>
          </div>
        </div>
        {/* Back and Next only turn the page. Looking ahead must never count as cutting. */}
        <div className="gNav">
          <button type="button" className="gBack" disabled={!before} onClick={() => turn(before)}>
            <ChevronLeft aria-hidden="true" />
            Back
          </button>
          <button type="button" className="gNext" disabled={!next} onClick={() => turn(next)}>
            Next
            <ChevronRight aria-hidden="true" />
          </button>
          <button type="button" className="action gMark" disabled={state !== "Ready"} onClick={cutDone}>
            <Check aria-hidden="true" />
            Cut done
          </button>
        </div>
      </div>
    </div>
  );
}

function Result({ guide, out }: { guide: Guide; out: PlanCut["out"][number] }) {
  const { plan, work, sheet: i, step } = guide;
  const part = out.kind === "part" ? plan.sheets[i].parts.find((p) => p.id === out.ref) : undefined;
  const done = !!part && work.checked(i, step);
  const Icon = done ? CheckCircle : ICONS[out.kind];
  // The name goes on the piece at the saw, so it comes first and stays when the line is cut short.
  const name = part
    ? part.tag + "/" + part.id.split("-").at(-1) + (part.label ? " " + part.label : "")
    : out.kind === "trim"
      ? "Check clearance"
      : out.ref;
  const body = (
    <>
      <Icon aria-hidden="true" />
      <span>
        <b>{out.rect ? sizes(plan).dim(out.rect) : "No remainder"}</b>
        <small>
          {name} · {done ? "Done" : KINDS[out.kind]}
        </small>
      </span>
    </>
  );
  const className = `gChip ${out.kind}${done ? " done" : ""}`;
  if (out.kind !== "keep") return <div className={className}>{body}</div>;
  const { cuts } = work.piece(i, out.ref);
  return (
    <button
      type="button"
      className={className}
      title={`Cut up ${out.ref} next`}
      onClick={() => guide.go(i, (cuts.find((n) => !work.checked(i, n - 1)) ?? cuts[0]) - 1, { picked: out.ref })}
    >
      {body}
    </button>
  );
}

/** Solid is what was cut. The lighter bar under it is the cut on screen. */
function Track({ guide: { plan, work }, overall, onClick, children }: { guide: Guide; overall: number; onClick: (event: MouseEvent<HTMLDivElement>) => void; children: ReactNode }) {
  const pct = (n: number) => (100 * n) / work.total + "%";
  const runs: [number, number][] = [];
  const ends: number[] = [];
  let n = 0;
  for (const [i, sheet] of plan.sheets.entries()) {
    for (const j of sheet.cuts.keys()) {
      if (work.checked(i, j)) {
        const run = runs.at(-1);
        if (run?.[1] === n) run[1]++;
        else runs.push([n, n + 1]);
      }
      n++;
    }
    if (n < work.total) ends.push(n);
  }
  return (
    <div className="gTrack" title="Jump to a point in the plan" onClick={onClick}>
      <div className="gFill" style={{ transform: `scaleX(${overall / work.total})` }} />
      {runs.map(([a, b]) => (
        <span key={a} className="gCut" style={{ left: pct(a), width: pct(b - a) }} />
      ))}
      {ends.map((end) => (
        <i key={end} style={{ left: pct(end) }} />
      ))}
      {children}
    </div>
  );
}

/** Turns to the next cut every few seconds, without marking any. Pausing keeps the time left on this cut. */
function useTimer(guide: Guide, latest: RefObject<Guide>) {
  const { seconds } = guide;
  const bar = useRef<HTMLDivElement>(null);
  const clock = useRef({ id: 0, ends: 0, left: 0, sweep: null as Animation | null });
  const [mode, setMode] = useState<"off" | "running" | "paused">("off");
  const [typed, setTyped] = useState<string>();
  const text = typed ?? String(seconds);

  const stop = () => {
    clearTimeout(clock.current.id);
    clock.current.sweep?.cancel();
    clock.current = { id: 0, ends: 0, left: 0, sweep: null };
    setMode("off");
  };
  const pause = () => {
    const now = clock.current;
    if (!now.id) return;
    clearTimeout(now.id);
    now.id = 0;
    now.left = Math.max(1, now.ends - performance.now());
    now.sweep?.pause();
    setMode("paused");
  };
  const start = () => {
    const now = clock.current;
    if (now.id || document.hidden) return;
    const every = latest.current.seconds * 1000;
    const duration = now.left || every;
    now.left = 0;
    now.ends = performance.now() + duration;
    now.sweep?.cancel();
    now.sweep = bar.current?.animate([{ transform: `scaleX(${1 - duration / every})` }, { transform: "scaleX(1)" }], { duration, fill: "forwards" }) ?? null;
    now.id = window.setTimeout(() => {
      now.id = 0;
      const { work, sheet, step, picked, turn } = latest.current;
      const to = work.upcoming([sheet, step], picked);
      turn(to);
      if (to && work.upcoming(to, work.keeps(picked, sheet, to))) start();
      else stop();
    }, duration);
    setMode("running");
  };
  useEffect(() => {
    const hide = () => document.hidden && pause();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      clearTimeout(clock.current.id);
    };
  }, []);
  return {
    bar,
    text,
    start,
    pause,
    stop,
    running: mode === "running",
    paused: mode === "paused",
    valid: validSeconds(Number(text)),
    type(value: string) {
      const n = Number(value);
      if (n !== seconds) stop();
      if (validSeconds(n)) {
        guide.setSeconds(n);
        setTyped(undefined);
      } else setTyped(value);
    },
  };
}

/** Full screen keeps only what the saw needs. Where the browser has none, such as a phone, it fills the window. */
function useWide(root: RefObject<HTMLDivElement | null>): [boolean, () => void] {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const left = () => !document.fullscreenElement && setWide(false);
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, []);
  useEffect(() => {
    if (!wide) return;
    document.documentElement.classList.add("viewing");
    return () => document.documentElement.classList.remove("viewing");
  }, [wide]);
  return [
    wide,
    () => {
      setWide(!wide);
      if (wide && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (!wide && document.fullscreenEnabled) void root.current?.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
    },
  ];
}
