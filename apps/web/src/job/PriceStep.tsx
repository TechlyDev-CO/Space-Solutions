import { useState } from "react";
import type { MaterialEstimate } from "@cabinet-studio/shop";
import { PriceHero } from "../ui/PriceHero";
import { PriceNeeded } from "../ui/PriceNeeded";
import type { JobRun } from "./run-job";
import type { JobDetails } from "../book";
import type { Settings, SettingPath, Material } from "@cabinet-studio/settings";
import { usd } from "./money";

const FOLDED = new Set(["installation", "discount", "tax"]);

interface PricingProps {
  estimate: MaterialEstimate;
  expert: boolean;
  details: JobDetails;
  settings: Settings;
  run: JobRun;
  materials: Material[];
  onDetails: (details: JobDetails) => void;
  change: (path: SettingPath, value: unknown) => void;
  locked: (path: SettingPath) => boolean;
}

function Rate({
  label,
  value,
  update,
  locked,
  max,
}: {
  label: string;
  value: number | null | undefined;
  update: (value: number | undefined) => void;
  locked?: boolean;
  max?: number;
}) {
  return (
    <label>
      {label}
      {locked && " (locked)"}
      <input
        type="number"
        step="any"
        min="0"
        max={max}
        disabled={locked}
        placeholder="Enter rate"
        key={String(value)}
        defaultValue={value ?? ""}
        onBlur={(e) => {
          if (!e.currentTarget.validity.valid) {
            e.currentTarget.value = String(value ?? "");
            return;
          }
          const next = e.currentTarget.value === "" ? undefined : e.currentTarget.valueAsNumber;
          if (next !== (value ?? undefined)) update(next);
        }}
      />
    </label>
  );
}

export function PriceStep({ estimate, expert, details, settings, run, change, locked, onDetails, materials }: PricingProps) {
  const rates: Array<[SettingPath, string, number | null]> = [
    ["labor.ratePerHour", "Labor ($/hour)", settings.labor.ratePerHour],
    ["labor.minutesPerCut", "Minutes per cut", settings.labor.minutesPerCut],
    ["labor.minutesPerPart", "Minutes per piece", settings.labor.minutesPerPart],
    ["pricing.markup", "Markup on cost (%)", settings.pricing.markup],
    ["quote.discountPct", "Discount (%)", settings.quote.discountPct],
    ["quote.taxPct", "Sales tax (%)", settings.quote.taxPct],
    ["buy.perSheet", "Outsourced sheet incl. cutting ($)", settings.buy.perSheet],
  ];
  if (settings.pricing.chargeMaterialBy === "area")
    rates.push(["pricing.areaWastePct", "Area waste (%)", settings.pricing.areaWastePct]);
  if (settings.installation.enabled) rates.push(["installation.rate", "Installation rate ($)", settings.installation.rate]);
  function updatePrice(key: string, value: number | undefined) {
    const prices = { ...details.prices };
    if (value === undefined) delete prices[key];
    else prices[key] = value;
    onDetails({ ...details, prices });
  }
  const [tab, setTab] = useState("built");
  const shown = estimate.total ?? estimate.partialTotal;

  const folded = estimate.lines.filter((line) => FOLDED.has(line.id));
  const built = estimate.lines.filter((line) => !FOLDED.has(line.id));
  const tabs = [
    { id: "built", label: "How the price is built" },
    { id: "customer", label: "What the customer sees" },
    ...(expert
      ? [
          { id: "summary", label: "Summary like the Excel" },
          { id: "table", label: "Detailed cost table" },
        ]
      : []),
  ];
  const current = tabs.some((item) => item.id === tab) ? tab : "built";
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-semibold">Price</h2>
      <PriceHero
        price={shown}
        missingPrices={estimate.missing.length}
        label={estimate.total == null ? estimate.partialTotalLabel : "Customer price"}
      />
      {estimate.cost != null && estimate.sell != null && (
        <p>
          Cabinet cost <strong>{usd.format(estimate.cost)}</strong> · Suggested sale{" "}
          <strong>{usd.format(estimate.sell)}</strong> · Before discount, installation and tax
        </p>
      )}
      {estimate.missing.length > 0 && (
        <p className="text-sm text-warn">{estimate.missing.map((m) => m.what + " · " + m.where).join(" / ")}</p>
      )}
      <details className="studio-panel" open={!estimate.complete}>
        <summary>Project rates</summary>
        <p className="my-3 text-sm text-mute">
          USD · Enter 0 for no discount or tax. Blank fields inherit shop rates. Sheet prices apply to this job and size
          only. Confirm supplier prices before quoting.
        </p>
        <div className="studio-form grid gap-3 sm:grid-cols-3">
          {rates.map(([path, label, value]) => (
            <Rate
              key={path}
              label={label}
              value={value}
              locked={locked(path)}
              max={path === "quote.discountPct" ? 100 : undefined}
              update={(n) => change(path, n)}
            />
          ))}
          {settings.installation.enabled && settings.installation.method !== "flat" && (
            <Rate
              label={"Installation quantity · " + settings.installation.method.replaceAll("_", " ")}
              value={
                details.installationQty ??
                (settings.installation.method === "per_box" && details.generated ? details.run?.count : undefined)
              }
              update={(installationQty) => onDetails({ ...details, installationQty })}
            />
          )}
          {run.groups.map((group) => {
            const size = run.chosen[group.key];
            const edge = materials.find((m) => m.id === group.key.split(":")[0])?.band.pricePerFt;
            return (
              size && (
                <div key={group.key} className="grid gap-3">
                  <Rate
                    label={group.label + " · " + size.lengthIn + " × " + size.widthIn + " ($/sheet)"}
                    value={size.cost}
                    update={(n) => updatePrice(group.key + ":" + size.id, n)}
                  />
                  <Rate
                    label={group.label + " · edge ($/ft)"}
                    value={details.prices?.[group.key + ":edge"] ?? edge}
                    update={(n) => updatePrice(group.key + ":edge", n)}
                  />
                </div>
              )
            );
          })}
          {details.hardware.map((line, i) => (
            <Rate
              key={line.id}
              label={line.label + " · $ each × " + line.qty}
              value={line.unitPrice}
              update={(n) =>
                onDetails({
                  ...details,
                  hardware: details.hardware.map((h, j) => (i === j ? { ...h, unitPrice: n ?? null } : h)),
                })
              }
            />
          ))}
        </div>
      </details>
      <details className="studio-panel">
        <summary>Cost per piece</summary>
        <p className="my-3 text-sm text-mute">
          Estimated in-house cost per unit. Sheet cost follows area, cutting time is shared evenly by material, and each
          piece includes handling and its own edge band. Hardware and installation are separate.
        </p>
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th>Piece</th>
              <th>Qty</th>
              <th className="text-right">Each</th>
            </tr>
          </thead>
          <tbody>
            {run.pieceCosts.map((p, i) => (
              <tr className="border-b border-line" key={i}>
                <td className="py-2">{p.label}</td>
                <td>{p.qty}</td>
                <td className="text-right">{p.cost == null ? "Price needed" : usd.format(p.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <div className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-card bg-ply p-4">
          Make it {estimate.makeCost == null ? <PriceNeeded /> : usd.format(estimate.makeCost)}
        </p>
        <p className="rounded-card bg-ply p-4">
          Buy the cutting {estimate.buyCost == null ? <PriceNeeded /> : usd.format(estimate.buyCost)}
          {estimate.makeCost != null && estimate.buyCost != null && estimate.cheaper ? (
            <strong className="ml-2 text-good">
              {estimate.cheaper === "make" ? "Making it is cheaper" : "Buying the cutting is cheaper"}
            </strong>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="Price detail">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={current === item.id}
            className={`min-h-11 border-b-2 px-3 font-semibold ${current === item.id ? "border-saw text-ink" : "border-transparent text-mute"}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {current === "built" ? (
        <div className="flex flex-col gap-3">
          <LineTable lines={built} />
          <details className="rounded-card border border-edge px-3 py-2">
            <summary className="min-h-11 cursor-pointer font-medium">Installation, discount, and tax</summary>
            <LineTable lines={folded} />
          </details>
        </div>
      ) : null}
      {current === "customer" ? (
        <LineTable lines={[{ id: "sell", label: "Cabinets", amount: estimate.sell }, ...folded]} />
      ) : null}
      {current === "summary" ? <LineTable lines={estimate.lines} /> : null}
      {current === "table" ? (
        <div className="flex flex-col gap-3">
          <table className="w-full text-left text-sm">
            <tbody>
              {estimate.lines.map((line) => (
                <tr key={line.id} className="border-b border-line">
                  <th className="py-2 font-medium" scope="row">
                    {line.label}
                    <span className="block text-[13px] font-normal text-mute">{line.source}</span>
                  </th>
                  <td className="py-2 text-right tabular-nums">
                    {line.amount == null ? "Price needed" : usd.format(line.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {estimate.missing.length ? (
            <ul className="text-sm text-warn">
              {estimate.missing.map((item) => (
                <li key={`${item.what}-${item.where}`}>
                  {item.what} — {item.where}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function LineTable({ lines }: { lines: Array<{ id: string; label: string; amount: number | null }> }) {
  return (
    <table className="w-full text-left text-sm">
      <tbody>
        {lines.map((line) => (
          <tr key={line.id} className="border-b border-line">
            <th className="py-2 font-medium" scope="row">
              {line.label}
            </th>
            <td className="py-2 text-right tabular-nums">
              {line.amount == null ? "Price needed" : usd.format(line.amount)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
