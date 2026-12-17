import { cn } from "cn";
import { focusRing } from "./cls";
import { PriceNeeded } from "./PriceNeeded";

interface MaterialSwatchProps {
  name: string;
  /** CSS color of the sheet. */
  color: string;
  /** Price per sheet in dollars. null or undefined shows "Price needed". */
  price?: number | null;
  selected?: boolean;
  onSelect?: () => void;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Color dot, name, and the price per sheet or a "Price needed" chip. A button when it can be picked. */
export function MaterialSwatch({ name, color, price, selected, onSelect }: MaterialSwatchProps) {
  const body = (
    <>
      <span aria-hidden="true" className="size-6 shrink-0 rounded-full border border-edge" style={{ background: color }} />
      <span className="font-medium">{name}</span>
      <span className="ml-auto">
        {price == null ? <PriceNeeded /> : <span className="text-[15px] text-mute tabular-nums">{usd.format(price)} / sheet</span>}
      </span>
    </>
  );
  const cls = cn("flex min-h-11 w-full items-center gap-3 rounded-card border px-3 py-2 text-left", selected ? "border-saw bg-saw-soft" : "border-edge bg-panel");
  if (!onSelect) return <div className={cls}>{body}</div>;
  return (
    <button type="button" aria-pressed={!!selected} className={cn(cls, "hover:bg-ply", focusRing)} onClick={onSelect}>
      {body}
    </button>
  );
}
