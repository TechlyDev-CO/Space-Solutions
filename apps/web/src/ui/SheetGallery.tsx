import { useId } from "react";
import { cn } from "cn";
import { focusRing } from "./cls";
import type { SheetPlayerSheet } from "./SheetPlayer";
import "./sheet-gallery.css";

interface GallerySheet extends Omit<SheetPlayerSheet, "trimIn"> {
  index: number;
  partSqIn: number;
}

interface SheetGalleryProps {
  sheets: GallerySheet[];
  /** Cuts checked off per sheet, in order. Absent when this plan has no checklist. */
  done?: number[];
  /** Sheets, counted from 1, whose saved layout was replaced. */
  revised?: number[];
  /** Draw grain lines along each sheet's length. */
  grain?: boolean;
  size: (inches: number) => string;
  onOpen: (page: number) => void;
}

/** Every sheet of a material at once. Each card opens that sheet. */
export function SheetGallery({ sheets, done, revised, grain, size, onOpen }: SheetGalleryProps) {
  return (
    <ol className="sheet-gallery" aria-label="All sheets">
      {sheets.map((sheet, page) => {
        const total = sheet.cuts.length;
        const checked = Math.min(done?.[page] ?? 0, total);
        const used = ((100 * sheet.partSqIn) / (sheet.lengthIn * sheet.widthIn)).toFixed(1);
        return (
          <li key={sheet.index}>
            <button type="button" className={cn("sg-card", focusRing)} onClick={() => onOpen(page)}>
              <span className="flex w-full items-center justify-between gap-2">
                <strong className="font-[family-name:var(--display)] text-lg font-semibold">Sheet {sheet.index}</strong>
                <span className="flex gap-1">
                  {revised?.includes(sheet.index) ? <span className="sg-chip" data-tone="revised">Revised</span> : null}
                  {done ? (
                    <span className="sg-chip" data-tone={total > 0 && checked === total ? "done" : undefined}>
                      {checked}/{total} cut
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="sg-tray">
                <Drawing sheet={sheet} grain={grain} size={size} />
              </span>
              <span className="flex w-full items-center justify-between gap-2 font-[family-name:var(--numbers)] text-xs text-mute">
                <span>
                  {sheet.placements.length} piece{sheet.placements.length === 1 ? "" : "s"}
                </span>
                <span>{used}% used</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Drawing({ sheet, grain, size }: { sheet: GallerySheet; grain?: boolean; size: (inches: number) => string }) {
  const { lengthIn: L, widthIn: W } = sheet;
  const unit = Math.min(L, W) / 16;
  const hatch = useId();
  return (
    <svg data-grain={grain ? "" : undefined} viewBox={`-0.4 -0.4 ${L + 0.8} ${W + 0.8}`} aria-hidden="true" className="block h-auto w-full">
      {grain ? (
        <pattern id={hatch} width={L} height={unit / 2} patternUnits="userSpaceOnUse">
          <path d={`M0 ${unit / 4}H${L}`} className="sg-grain" />
        </pattern>
      ) : null}
      <rect width={L} height={W} className="sg-stock" />
      {sheet.placements.map((p) => {
        const wide = p.lengthIn >= p.widthIn * 0.8 || p.lengthIn > unit * 5;
        const across = wide ? p.lengthIn : p.widthIn;
        const deep = wide ? p.widthIn : p.lengthIn;
        const measure = `${size(p.lengthIn)} × ${size(p.widthIn)}`;
        // The short code comes first in a workbook name, such as "P08 Shelf".
        const lines = [p.label, measure];
        const fit = (text: string) => Math.min(unit, (across - 1) / (text.length * 0.62));
        const both = deep > unit * 2.4 && lines.every((line) => fit(line) > unit * 0.55);
        const shown = both ? lines : fit(measure) > unit * 0.55 && deep > unit * 1.05 ? [measure] : [];
        const x = p.xIn + p.lengthIn / 2;
        const y = p.yIn + p.widthIn / 2;
        return (
          <g key={p.id}>
            <rect x={p.xIn} y={p.yIn} width={p.lengthIn} height={p.widthIn} className="sg-piece" />
            {grain ? <rect x={p.xIn} y={p.yIn} width={p.lengthIn} height={p.widthIn} fill={`url(#${hatch})`} /> : null}
            {shown.length ? (
              <text textAnchor="middle" dominantBaseline="central" transform={wide ? undefined : `rotate(-90 ${x} ${y})`}>
                {shown.map((line, i) => (
                  <tspan
                    key={line}
                    x={x}
                    y={y + (shown.length === 2 ? (i ? unit * 0.62 : -unit * 0.62) : 0)}
                    fontSize={fit(line)}
                    className={shown.length === 2 && !i ? "sg-name" : "sg-size"}
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
