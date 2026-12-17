import { useEffect, useState } from "react";
import { useReducedMotion } from "./motion";

interface ProgressRingProps {
  /** 0 to 1. */
  value: number;
  size?: number;
  label?: string;
}

/** Ring that grows from 0 to its value in 1 s (instantly when motion is reduced). */
export function ProgressRing({ value, size = 64, label = "Progress" }: ProgressRingProps) {
  const reduced = useReducedMotion();
  const v = Math.max(0, Math.min(1, value));
  const [drawn, setDrawn] = useState(reduced ? v : 0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(v));
    return () => cancelAnimationFrame(id);
  }, [v]);
  const stroke = Math.max(4, size / 8);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const percent = Math.round(v * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ply2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={v >= 1 ? "var(--good)" : "var(--saw)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - drawn)}
          style={{ transition: reduced ? "none" : "stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      <span aria-hidden="true" className="absolute text-[13px] font-bold tabular-nums">{percent}%</span>
    </div>
  );
}
