import type { ReactNode } from "react";

const face = "var(--panel)";
const edge = "var(--copper, var(--saw))";

function Art({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" focusable="false">
      {children}
    </svg>
  );
}

/** One small picture per piece type. Decorative: the tile's label names it. */
export const SECTION_ART: Record<string, ReactNode> = {
  horizontals: (
    <Art>
      <path d="M8 22 20 12h38L46 22z" fill={face} />
      <path d="M8 22h38v7H8z" fill={edge} fillOpacity=".25" />
      <path d="M46 22 58 12v7l-12 10z" fill={face} />
      <path d="M12 29v12M42 29v12" />
    </Art>
  ),
  fixed: (
    <Art>
      <path d="M12 5v38M52 5v38" strokeWidth="2.6" />
      <path d="M12 20h40v8H12z" fill={edge} fillOpacity=".25" />
      <circle cx="18" cy="24" r="1.8" fill="currentColor" />
      <circle cx="46" cy="24" r="1.8" fill="currentColor" />
    </Art>
  ),
  verticals: (
    <Art>
      <path d="M24 6h18v36H24z" fill={face} />
      <path d="M24 6 18 11v36l6-5M42 6l-6 5v36" fill={edge} fillOpacity=".25" />
      <path d="M18 11h18v36H18z" fill={face} />
      <path d="M22 17h10M22 23h10" strokeDasharray="2 3" />
    </Art>
  ),
  doors: (
    <Art>
      <rect x="16" y="5" width="32" height="38" rx="2" fill={face} />
      <rect x="21" y="10" width="22" height="28" rx="1" strokeWidth="1.2" />
      <path d="M42 22v6" strokeWidth="2.6" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="36" r="1" fill="currentColor" />
    </Art>
  ),
  drawers: (
    <Art>
      <path d="M10 18 16 10h38l-6 8z" fill={face} />
      <rect x="10" y="18" width="38" height="22" rx="2" fill={face} />
      <path d="M48 18 54 10v22l-6 8" fill={edge} fillOpacity=".25" />
      <path d="M24 26h10" strokeWidth="2.6" />
    </Art>
  ),
  corners: (
    <Art>
      <path d="M10 14h44v8L40 38H10z" fill={face} />
      <path d="M10 38v6M40 38v6M54 22v6" />
      <path d="M10 14l8 6h26" strokeWidth="1.2" strokeDasharray="2 3" />
    </Art>
  ),
  other: (
    <Art>
      <path d="m32 6 20 8v20l-20 8-20-8V14z" fill={face} />
      <path d="m12 14 20 8 20-8M32 22v20" />
    </Art>
  ),
};

const BOX = 36;

/** The piece drawn at its real proportions inside a small square, long side across. */
export function PiecePreview({ lengthIn, widthIn, grain }: { lengthIn: number; widthIn: number; grain?: boolean }) {
  const long = Math.max(lengthIn, widthIn);
  const w = Math.max(6, (BOX * Math.max(lengthIn, widthIn)) / long);
  const h = Math.max(6, (BOX * Math.min(lengthIn, widthIn)) / long);
  const x = (BOX + 4 - w) / 2;
  const y = (BOX + 4 - h) / 2;
  return (
    <svg viewBox={`0 0 ${BOX + 4} ${BOX + 4}`} className="size-10 shrink-0 text-saw-ink" aria-hidden="true" focusable="false">
      <rect x={x} y={y} width={w} height={h} rx="1.5" fill="var(--saw-soft)" stroke="currentColor" strokeWidth="1.5" />
      {grain ? (
        <path d={lengthIn < widthIn ? `M20 ${y + 1}V${y + h - 1}` : `M${x + 3} 20H${x + w - 3}`} stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" strokeOpacity=".7" />
      ) : null}
    </svg>
  );
}
