import { useEffect, useState, useRef } from "react";
import { cn } from "cn";
import { btnQuiet, focusRing } from "./cls";
import { useReducedMotion } from "./motion";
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
/** Uneven, so the lines read as wood grain and not as cuts. */
const GRAIN = [0.04, 0.11, 0.15, 0.24, 0.31, 0.36, 0.46, 0.52, 0.59, 0.68, 0.72, 0.81, 0.88, 0.95];
type Cut = SheetPlayerSheet["cuts"][number];

/** A part is cut once every edge sits on the sheet edge (trim included) or on a finished cut line. */
function isCut(p: SheetPlayerSheet["placements"][number], s: SheetPlayerSheet, done: Cut[], kerf:number): boolean {
  if(done.some(c=>c.kind==="part")) return done.some(c=>c.x1===p.xIn && c.y1===p.yIn);
  const { xIn: x0, yIn: y0 } = p;
  const x1 = x0 + p.lengthIn, y1 = y0 + p.widthIn;
  const edge = (vertical: boolean, at: number, from: number, to: number, max: number) =>
    at <= s.trimIn + TOL || at >= max - s.trimIn - TOL ||
    done.some((c) => {
      const near = at - (vertical ? c.x1 : c.y1);
      const isStart=vertical ? at===x0 : at===y0;
      const edgeAt = isStart && Math.abs(near-kerf)<=TOL ? at-kerf : at;
      const same = vertical ? Math.abs(c.x1 - edgeAt) <= TOL && Math.abs(c.x2 - edgeAt) <= TOL : Math.abs(c.y1 - edgeAt) <= TOL && Math.abs(c.y2 - edgeAt) <= TOL;
      const lo = vertical ? Math.min(c.y1, c.y2) : Math.min(c.x1, c.x2);
      const hi = vertical ? Math.max(c.y1, c.y2) : Math.max(c.x1, c.x2);
      return same && lo <= from + TOL && hi >= to - TOL;
    });
  return edge(true, x0, y0, y1, s.lengthIn) && edge(true, x1, y0, y1, s.lengthIn) && edge(false, y0, x0, x1, s.widthIn) && edge(false, y1, x0, x1, s.widthIn);
}

/** Draws a sheet of any size with trim and parts, then plays the cut lines one by one. */
export function SheetPlayer({ sheet, name = "Sheet", kerf=0, metric=false, grain=false }: { sheet: SheetPlayerSheet; name?: string; kerf?:number; metric?:boolean; grain?:boolean }) {
  const reduced = useReducedMotion();
  const total = sheet.cuts.length;
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const layout = JSON.stringify([sheet,kerf]);
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [layout]);
  useEffect(() => {
    if (!playing) return;
    if (step >= total) return setPlaying(false);
    const id = setTimeout(() => setStep((n) => n + 1), (reduced ? 600 : 900) / speed);
    return () => clearTimeout(id);
  }, [playing, step, total, speed, reduced]);

  useEffect(()=>{
    const list=ref.current;
    const active=list?.querySelector('[aria-current="step"]');
    if(!list || !active) return;
    const item=active.getBoundingClientRect();
    const box=list.getBoundingClientRect();
    if(item.bottom>box.bottom) list.scrollTop+=item.bottom-box.bottom;
    else if(item.top<box.top) list.scrollTop+=item.top-box.top;
  },[step]);
  const ref = useRef<HTMLOListElement>(null);
  const done = sheet.cuts.slice(0, step);
  const cur = step > 0 ? sheet.cuts[step - 1] : null;
  const { lengthIn: L, widthIn: W, trimIn: t } = sheet;
  const fmt = (n: number) => metric ? Number((n*25.4).toFixed(3))+" mm" : Number(n.toFixed(6))+"″";
  const describe = (c:Cut) => c.kind==="part" ? c.label+" · "+fmt(c.x2-c.x1)+" × "+fmt(c.y2-c.y1) :
    c.x1===c.x2 ? "Vertical at "+fmt(c.x1)+" from left · "+fmt(c.y1)+" to "+fmt(c.y2)+" from top" :
    "Horizontal at "+fmt(c.y1)+" from top · "+fmt(c.x1)+" to "+fmt(c.x2)+" from left";
  const stage = (c: Cut) => {
    if (c.kind === "part") return c.label;
    const horizontal = c.y1 === c.y2;
    const span = Math.abs(horizontal ? c.x2 - c.x1 : c.y2 - c.y1);
    const full = Math.abs(span - ((horizontal ? L : W) - 2 * t)) < TOL;
    return (full ? "Full span" : "Branch") + " · " + fmt(span) + " long";
  };
  const status = total === 0 ? "No cuts for this sheet" : cur ? `Cut ${step} of ${total}: ${stage(cur)}` : `${total} cuts ready`;
  const fs = Math.max(1.2, Math.min(L, W) / 24);
  const big = useBigPieces(sheet, kerf, fmt, (to) => { setPlaying(false); setStep(to); });

  return (
    <figure className="cut-player m-0 rounded-card border border-edge bg-ply p-3">
      <svg viewBox={`-1 -1 ${L + 2} ${W + 2}`} role="img" aria-label={`${name}, ${fmt(L)} by ${fmt(W)}, trim ${fmt(t)}, ${sheet.placements.length} parts`} className="block h-auto w-full">
        <rect x={0} y={0} width={L} height={W} fill="light-dark(#efd9b4,#6b5638)" stroke="light-dark(#c9ad80,#8a7150)" strokeWidth={0.4} />
        <rect x={t} y={t} width={Math.max(0, L - 2 * t)} height={Math.max(0, W - 2 * t)} fill="none" stroke="var(--mute)" strokeWidth={0.3} strokeDasharray="1.2 1.2" />
        {sheet.placements.map((p) => {
          const cut = step >= total && total > 0 ? true : isCut(p, sheet, done,kerf);
          return (
            <g key={p.id}>
              <rect x={p.xIn} y={p.yIn} width={p.lengthIn} height={p.widthIn} fill={cut && step > 0 ? "var(--saw-soft)" : "light-dark(#fff8ec,#3b3120)"} stroke="light-dark(#b8925a,#c49a5c)" strokeWidth={0.3} style={{ transition: reduced ? "none" : "fill .4s" }} />
              {p.lengthIn > fs * 4 && p.widthIn > fs * 1.6 && (
                <text x={p.xIn + p.lengthIn / 2} y={p.yIn + p.widthIn / 2} fontSize={Math.min(fs,p.lengthIn/(.65*p.label.length+1))} textAnchor="middle" dominantBaseline="middle" fill="var(--ink)">{p.label}</text>
              )}
            </g>
          );
        })}
        {grain && <path data-grain="" d={GRAIN.map((y) => `M0 ${y * W}h${L}`).join("")} stroke="var(--ink)" strokeWidth={0.12} opacity={0.35} pointerEvents="none" />}
        {done.map((c, i) => {
          if(c.kind==="part") return <rect key={i} x={c.x1} y={c.y1} width={c.x2-c.x1} height={c.y2-c.y1} stroke="var(--saw)" strokeWidth={i===step-1 ? .65:.25} fill="none"/>;
          const len = Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
          const live = i === step - 1 && !reduced;
          return (
            <line key={i} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="var(--saw)" strokeWidth={live ? 0.7 : 0.35}
              {...(live ? { strokeDasharray: len, style: { ["--ss-len" as string]: len, animation: `ss-draw ${0.9 / speed}s linear both` } } : {})} />
          );
        })}
        {big.outline}
      </svg>
      {big.list}
      <figcaption className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btnQuiet} onClick={() => setStep((n) => Math.max(0, n - 1))} disabled={step === 0}>Back</button>
        <button type="button" className={cn(btnQuiet, "min-w-24")} aria-pressed={playing} onClick={() => { if (step >= total) setStep(0); setPlaying((p) => !p); }} disabled={total === 0}>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className={btnQuiet} onClick={() => setStep((n) => Math.min(total, n + 1))} disabled={step >= total}>Next cut</button>
        <label className="flex items-center gap-2 text-[15px] text-mute">
          Speed
          <select className={cn("min-h-11 rounded-full border border-edge bg-panel px-3 text-ink", focusRing)} value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
          </select>
        </label>
        <span role="status" className="ml-auto text-[15px] font-medium">{status}</span>
      </figcaption>
      <p className="my-3 text-sm">{sheet.cuts[0]?.kind==="part" ? "CNC part order · Rectangles show outlines only. Verify toolpaths in CAM." :
        "Trim first. Coordinates use the original sheet’s top left. Keep the blade on the right or below the marked edge. Check stock and grain before cutting."}</p>
      <ol className="cut-steps" ref={ref}>
        {sheet.cuts.map((c,i)=><li key={i}><button aria-current={step===i+1 ? "step" : undefined} onClick={()=>{setPlaying(false);setStep(i+1);}}>
          <strong>{i+1}</strong> {describe(c)}
        </button></li>)}
      </ol>
      <details className="mt-3"><summary>Piece labels and sizes</summary>{sheet.placements.map(p=><p key={p.id}>{p.label} · {fmt(p.lengthIn)} × {fmt(p.widthIn)}</p>)}</details>
    </figure>
  );
}
