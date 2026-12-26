import type { ReactNode } from "react";
import { cn } from "cn";

export interface TileOption {
  id: string;
  label: string;
  icon: ReactNode;
  /** A small illustration. It replaces the icon and sits above the label. */
  art?: ReactNode;
  hint?: string;
  /** Unit label under the name, such as "in" or "mm". */
  unit?: string;
}

interface TypeTilesProps {
  name: string;
  legend: string;
  tiles: TileOption[];
  value: string | null;
  onChange: (id: string) => void;
  /** Show the legend as text. Default keeps it for screen readers only when tiles carry art. */
  showLegend?: boolean;
}

/** Pickable tiles. Native radio inputs, so arrow keys and Tab work without extra code. */
export function TypeTiles({ name, legend, tiles, value, onChange, showLegend }: TypeTilesProps) {
  const pictured = tiles.some((t) => t.art);
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={cn("mb-2 text-sm font-medium text-mute", pictured && !showLegend && "sr-only")}>{legend}</legend>
      <div className={cn("grid gap-3", pictured ? "grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-7" : "grid-cols-2 sm:grid-cols-3")}>
        {tiles.map((t) => {
          const on = value === t.id;
          return (
            <label
              key={t.id}
              className={cn(
                "relative flex min-h-11 cursor-pointer rounded-card border bg-panel transition-colors",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-saw-ink",
                pictured ? "flex-col items-center gap-1 p-2 text-center" : "flex-col items-start gap-1 p-4",
                on ? "border-saw bg-saw-soft" : "border-edge hover:bg-ply",
              )}
            >
              <input type="radio" className="sr-only" name={name} value={t.id} checked={on} onChange={() => onChange(t.id)} />
              {on ? (
                <span aria-hidden="true" className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-saw text-on-saw">
                  <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              ) : null}
              {t.art ? (
                <span aria-hidden="true" className="grid h-16 w-full place-items-center text-saw-ink [&_svg]:h-full [&_svg]:max-w-full">{t.art}</span>
              ) : (
                <span aria-hidden="true" className="text-saw-ink [&_svg]:size-6">{t.icon}</span>
              )}
              <span className={cn("font-semibold", pictured && "text-[13px] leading-tight")}>{t.label}</span>
              {t.unit && <span className="text-[12px] text-mute">{t.unit}</span>}
              {t.hint && <span className="text-[13px] text-mute">{t.hint}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
