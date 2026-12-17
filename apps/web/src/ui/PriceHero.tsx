import { useCountUp } from "./motion";
import { PriceNeeded } from "./PriceNeeded";

interface PriceHeroProps {
  /** Customer price in dollars. */
  price: number;
  cost?: number;
  /** Rows without a price are left out of the numbers above. */
  missingPrices?: number;
  label?: string;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Big customer price that counts up, with a cost / profit line. */
export function PriceHero({ price, cost, missingPrices = 0, label = "Customer price" }: PriceHeroProps) {
  const shown = useCountUp(price);
  const profit = cost === undefined ? undefined : price - cost;
  return (
    <section aria-label={label} className="rounded-card bg-ply p-6 shadow-card">
      <p className="text-sm font-medium text-mute">{label}</p>
      <p className="my-1 text-[clamp(36px,7vw,56px)] font-bold leading-none tabular-nums">
        <span aria-hidden="true">{usd.format(shown)}</span>
        <span className="sr-only">{usd.format(price)}</span>
      </p>
      {profit !== undefined && (
        <p className="mt-2 text-[15px] text-mute">
          Cost {usd.format(cost!)} <span aria-hidden="true">&middot;</span>{" "}
          <strong className={profit >= 0 ? "text-good" : "text-warn"}>
            Profit {usd.format(profit)}
            {price > 0 && ` (${pct(profit / price)})`}
          </strong>
        </p>
      )}
      {missingPrices > 0 && (
        <p className="mt-3">
          <PriceNeeded>{missingPrices} price{missingPrices === 1 ? "" : "s"} needed, left out of the total</PriceNeeded>
        </p>
      )}
    </section>
  );
}
