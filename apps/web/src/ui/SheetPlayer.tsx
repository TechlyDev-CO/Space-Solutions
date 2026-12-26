import { useEffect, useId, useState, useRef } from "react";
import { cn } from "cn";
import { PHASE_LABEL, cutLength, phaseOf } from "../cutting/metrics";
import { btnQuiet, focusRing } from "./cls";
import { useReducedMotion } from "./motion";
import "./sheet-player.css";
import { useBigPieces } from "./BigPieces";

/** Plain shape; a `CutSheet` from `@cabinet-studio/cutlist` plus `trimIn` satisfies it. */
export interface SheetPlayerSheet {
  lengthIn: number;
  widthIn: number;
  trimIn: number;
  placements: Array<{ id: string; label: string; xIn: number; yIn: number; lengthIn: number; widthIn: number }>;
  cuts: Array<{ kind: "through" | "part"; x1: number; y1: number; x2: number; y2: number; label: string }>;
}

const SPEEDS = [0.5, 1, 2, 4];
const TOL = 0.00001;
type Cut = SheetPlayerSheet["cuts"][number];

/** A part is cut once every edge sits on the sheet edge (trim included) or on a finished cut line. */
function isCut(p: SheetPlayerSheet["placements"][number], s: SheetPlayerSheet, done: Cut[], kerf: number): boolean {
  if (done.some((c) => c.kind === "part")) return done.some((c) => c.x1 === p.xIn && c.y1 === p.yIn);
  const { xIn: x0, yIn: y0 } = p;
  const x1 = x0 + p.lengthIn,
    y1 = y0 + p.widthIn;
  const edge = (vertical: boolean, at: number, from: number, to: number, max: number) =>
    at <= s.trimIn + TOL ||
    at >= max - s.trimIn - TOL ||
    done.some((c) => {
      const near = at - (vertical ? c.x1 : c.y1);
      const isStart = vertical ? at === x0 : at === y0;
      const edgeAt = isStart && Math.abs(near - kerf) <= TOL ? at - kerf : at;
      const same = vertical
        ? Math.abs(c.x1 - edgeAt) <= TOL && Math.abs(c.x2 - edgeAt) <= TOL
        : Math.abs(c.y1 - edgeAt) <= TOL && Math.abs(c.y2 - edgeAt) <= TOL;
      const lo = vertical ? Math.min(c.y1, c.y2) : Math.min(c.x1, c.x2);
      const hi = vertical ? Math.max(c.y1, c.y2) : Math.max(c.x1, c.x2);
      return same && lo <= from + TOL && hi >= to - TOL;
    });
  return (
    edge(true, x0, y0, y1, s.lengthIn) &&
    edge(true, x1, y0, y1, s.lengthIn) &&
    edge(false, y0, x0, x1, s.widthIn) &&
    edge(false, y1, x0, x1, s.widthIn)
  );
}

interface SheetPlayerProps {
  sheet: SheetPlayerSheet;
  name?: string;
  kerf?: number;
  metric?: boolean;
  /** Draw grain lines along the sheet's length. */
  grain?: boolean;
  /** Changing this number after the first draw rewinds the sheet and plays it. */
  startSignal?: number;
}

/** Draws a sheet of any size with trim and parts, then plays the cut lines one by one. */
export function SheetPlayer({
  sheet,
  name = "Sheet",
  kerf = 0,
  metric = false,
  grain = false,
  startSignal = 0,
}: SheetPlayerProps) {
  const reduced = useReducedMotion();
  const total = sheet.cuts.length;
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const hatch = useId();

  const layout = JSON.stringify([sheet, kerf]);
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [layout]);
  const seen = useRef(startSignal);
  useEffect(() => {
    if (startSignal === seen.current) return;
    seen.current = startSignal;
    setStep(0);
    setPlaying(true);
  }, [startSignal]);
  useEffect(() => {
    if (!playing) return;
    if (step >= total) return setPlaying(false);
    const id = setTimeout(() => setStep((n) => n + 1), (reduced ? 600 : 900) / speed);
    return () => clearTimeout(id);
  }, [playing, step, total, speed, reduced, startSignal]);

  useEffect(() => {
    const list = ref.current;
    const active = list?.querySelector('[aria-current="step"]');
    if (!list || !active) return;
    const item = active.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
    else if (item.top < box.top) list.scrollTop += item.top - box.top;
  }, [step]);
  const ref = useRef<HTMLOListElement>(null);
  const done = sheet.cuts.slice(0, step);
  const cur = step > 0 ? sheet.cuts[step - 1] : null;
  const upNext = step < total ? sheet.cuts[step] : null;
  const shown = cur ?? upNext;
  const { lengthIn: L, widthIn: W, trimIn: t } = sheet;
  const fmt = (n: number) => (metric ? Number((n * 25.4).toFixed(3)) + " mm" : Number(n.toFixed(6)) + "″");
  const describe = (c: Cut) =>
    c.kind === "part"
      ? c.label + " · " + fmt(c.x2 - c.x1) + " × " + fmt(c.y2 - c.y1)
      : c.x1 === c.x2
        ? "Vertical at " + fmt(c.x1) + " from left · " + fmt(c.y1) + " to " + fmt(c.y2) + " from top"
        : "Horizontal at " + fmt(c.y1) + " from top · " + fmt(c.x1) + " to " + fmt(c.x2) + " from left";
  const stage = (c: Cut) => {
    if (c.kind === "part") return c.label;
    return (phaseOf(c, sheet) === "big" ? "Full span" : "Branch") + " · " + fmt(cutLength(c)) + " long";
  };
  const status =
    total === 0 ? "No cuts for this sheet" : cur ? `Cut ${step} of ${total}: ${stage(cur)}` : `${total} cuts ready`;
  const big = useBigPieces(sheet, kerf, fmt, (to) => {
    setPlaying(false);
    setStep(to);
  });

  const fs = Math.max(1.2, Math.min(L, W) / 24);
  const phase = shown ? phaseOf(shown, sheet) : null;
  const finished = total > 0 && step >= total;

  return (
    <figure className="cut-player m-0 flex flex-col gap-3 rounded-card border border-edge bg-ply p-3">
      <div className="sp-now print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {phase ? (
            <span className="sp-badge" data-phase={phase}>
              {PHASE_LABEL[phase]}
              {!cur && " · up next"}
            </span>
          ) : (
            <span />
          )}
          <span role="status" className="sp-mono text-sm font-medium">
            {status}
          </span>
        </div>
        {shown ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="m-0 text-xl font-semibold leading-tight">
              {shown.kind === "part" ? shown.label : shown.label || "Cut"}
            </p>
            <p className="sp-mono m-0 text-base">
              {shown.kind === "part"
                ? fmt(shown.x2 - shown.x1) + " × " + fmt(shown.y2 - shown.y1)
                : fmt(cutLength(shown))}
            </p>
          </div>
        ) : null}
        {shown ? (
          <p className="m-0 text-sm text-mute">
            {shown.kind === "part" ? "Cut this part out along its outline." : describe(shown)}
          </p>
        ) : null}
        {finished ? <p className="m-0 text-sm font-medium">End of sheet preview.</p> : null}
        <div className="sp-bar" aria-hidden="true">
          <span style={{ width: total ? `${(100 * step) / total}%` : 0 }} />
        </div>
        <div className="sp-controls">
          <button
            type="button"
            className={cn(btnQuiet, "px-2")}
            onClick={() => setStep((n) => Math.max(0, n - 1))}
            disabled={step === 0}
          >
            Back
          </button>
          <button
            type="button"
            className={cn("sp-play inline-flex items-center justify-center gap-2", focusRing)}
            aria-pressed={playing}
            onClick={() => {
              if (step >= total) setStep(0);
              setPlaying((p) => !p);
            }}
            disabled={total === 0}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            className={cn(btnQuiet, "px-2")}
            onClick={() => setStep((n) => Math.min(total, n + 1))}
            disabled={step >= total}
          >
            Next cut
          </button>
        </div>
        <label className="flex items-center justify-between gap-2 text-[15px] text-mute">
          Speed
          <select
            className={cn("min-h-11 rounded-full border border-edge bg-panel px-3 text-ink", focusRing)}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="sp-layout flex flex-col gap-3">
        <div className="min-w-0">
          <svg
            viewBox={`-1 -1 ${L + 2} ${W + 2}`}
            role="img"
            aria-label={`${name}, ${fmt(L)} by ${fmt(W)}, trim ${fmt(t)}, ${sheet.placements.length} parts`}
            className="block h-auto w-full"
          >
            {grain ? (
              <defs>
                <pattern id={hatch} width={L} height={Math.max(2, W / 24)} patternUnits="userSpaceOnUse">
                  <line x1={0} y1={0} x2={L} y2={0} stroke="var(--ink)" strokeOpacity={0.12} strokeWidth={0.12} />
                </pattern>
              </defs>
            ) : null}
            <rect
              x={0}
              y={0}
              width={L}
              height={W}
              fill="light-dark(#efd9b4,#6b5638)"
              stroke="light-dark(#c9ad80,#8a7150)"
              strokeWidth={0.4}
            />
            {grain ? <rect data-grain="" x={0} y={0} width={L} height={W} fill={`url(#${hatch})`} /> : null}
            <rect
              x={t}
              y={t}
              width={Math.max(0, L - 2 * t)}
              height={Math.max(0, W - 2 * t)}
              fill="none"
              stroke="var(--mute)"
              strokeWidth={0.3}
              strokeDasharray="1.2 1.2"
            />
            {sheet.placements.map((p) => {
              const cut = step >= total && total > 0 ? true : isCut(p, sheet, done, kerf);
              return (
                <g key={p.id}>
                  <rect
                    x={p.xIn}
                    y={p.yIn}
                    width={p.lengthIn}
                    height={p.widthIn}
                    fill={cut && step > 0 ? "var(--saw-soft)" : "light-dark(#fff8ec,#3b3120)"}
                    stroke="light-dark(#b8925a,#c49a5c)"
                    strokeWidth={0.3}
                    style={{ transition: reduced ? "none" : "fill .4s" }}
                  />
                  {p.lengthIn > fs * 4 && p.widthIn > fs * 1.6 && (
                    <text
                      x={p.xIn + p.lengthIn / 2}
                      y={p.yIn + p.widthIn / 2}
                      fontSize={Math.min(fs, p.lengthIn / (0.65 * p.label.length + 1))}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="var(--ink)"
                    >
                      {p.label}
                    </text>
                  )}
                </g>
              );
            })}
            {done.map((c, i) => {
              const latest = i === step - 1;
              const color = latest ? "var(--copper, var(--saw))" : "var(--saw)";
              if (c.kind === "part")
                return (
                  <rect
                    key={i}
                    x={c.x1}
                    y={c.y1}
                    width={c.x2 - c.x1}
                    height={c.y2 - c.y1}
                    stroke={color}
                    strokeWidth={latest ? 0.65 : 0.25}
                    fill="none"
                  />
                );
              const len = Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
              const live = latest && !reduced;
              return (
                <line
                  key={i}
                  x1={c.x1}
                  y1={c.y1}
                  x2={c.x2}
                  y2={c.y2}
                  stroke={color}
                  strokeWidth={live ? 0.7 : 0.35}
                  {...(live
                    ? {
                        strokeDasharray: len,
                        style: { ["--ss-len" as string]: len, animation: `ss-draw ${0.9 / speed}s linear both` },
                      }
                    : {})}
                />
              );
            })}
            {big.outline}
          </svg>
          {big.list}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="m-0 text-base font-semibold">Cut queue · Preview</h4>
            <span className="text-[13px] text-mute">
              {sheet.cuts[0]?.kind === "part" ? "CNC outlines" : "Saw order"}
            </span>
          </div>
          <ol className="cut-steps sp-queue overflow-auto rounded-card bg-panel" ref={ref}>
            {sheet.cuts.map((c, i) => {
              const p = phaseOf(c, sheet);
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-current={step === i + 1 ? "step" : undefined}
                    className={cn(i < step - 1 && "sp-done", focusRing)}
                    onClick={() => {
                      setPlaying(false);
                      setStep(i + 1);
                    }}
                  >
                    <strong className="sp-mono">{i + 1}</strong>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="sp-badge w-fit" data-phase={p}>
                        {PHASE_LABEL[p]}
                      </span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{describe(c)}</span>
                    </span>
                    <span className="sp-mono text-[13px]">{c.kind === "part" ? "" : fmt(cutLength(c))}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <p className="m-0 text-sm text-mute">
        {sheet.cuts[0]?.kind === "part"
          ? "CNC part order · Rectangles show outlines only. Verify toolpaths in CAM."
          : "Trim first. Coordinates use the original sheet’s top left. Keep the blade on the right or below the marked edge. Check stock and grain before cutting."}
      </p>
      <details>
        <summary>Piece labels and sizes</summary>
        {sheet.placements.map((p) => (
          <p key={p.id}>
            {p.label} · {fmt(p.lengthIn)} × {fmt(p.widthIn)}
          </p>
        ))}
      </details>
    </figure>
  );
}
