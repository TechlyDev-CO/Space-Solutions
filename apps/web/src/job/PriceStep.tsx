import { Fragment, useRef, useState, type ReactNode } from "react";
import type { MaterialEstimate } from "@cabinet-studio/shop";
import { PriceHero } from "../ui/PriceHero";
import { PriceNeeded } from "../ui/PriceNeeded";
import type { JobRun } from "./run-job";
import type { JobDetails } from "../book";
import type { Settings, SettingPath, Material } from "@cabinet-studio/settings";
import { btnQuiet } from "../ui/cls";
import { usd } from "./money";
import "./PriceStep.css";

const FOLDED = new Set(["installation", "discount", "tax"]);

interface PricingProps {
  children?: ReactNode;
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
    <label className="ps-rate" data-empty={value == null && !locked ? "" : undefined}>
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

export function PriceStep({ children, estimate, expert, details, settings, run, change, locked, onDetails, materials }: PricingProps) {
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
  const ratesPanel = useRef<HTMLDetailsElement>(null);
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

  const rateFor = (...paths: SettingPath[]) =>
    rates
      .filter(([path]) => paths.includes(path))
      .map(([path, label, value]) => (
        <Rate
          key={path}
          label={label}
          value={value}
          locked={locked(path)}
          max={path === "quote.discountPct" ? 100 : undefined}
          update={(n) => change(path, n)}
        />
      ));

  // One line per missing price, repeats folded together.
  const gaps = [...new Set(estimate.missing.filter(m => m.where !== "Project").map((m) => m.what + " · " + m.where))];
  const issues = estimate.missing.filter(m => m.where === "Project");
  const gapsShown = gaps.slice(0, 4);
  function enterMissing() {
    const panel = ratesPanel.current;
    if (!panel) return;
    panel.open = true;
    const first = panel.querySelector<HTMLInputElement>("input:not(:disabled):placeholder-shown");
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    first?.focus({ preventScroll: true });
  }

  const hasInstallQty = settings.installation.enabled && settings.installation.method !== "flat";
  const hasSheets = run.groups.some((group) => run.chosen[group.key]);
  return (
    <div className="price-step flex flex-col gap-4">
      <h2 className="text-2xl font-semibold">Cost</h2>
      <PriceHero
        price={shown}
        missingPrices={estimate.missing.length}
        label={estimate.total == null ? estimate.partialTotalLabel : "Customer price"}
      />
      <section aria-label="Pricing summary" className="rounded-card border border-line bg-panel p-4">
        <dl className="grid gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
          {estimate.cost != null && estimate.sell != null && (
            <>
              <div className="ps-tile">
                <dt>Cabinet cost</dt>
                <dd>{usd.format(estimate.cost)}</dd>
              </div>
              <div className="ps-tile">
                <dt>Suggested sale</dt>
                <dd>{usd.format(estimate.sell)}</dd>
              </div>
            </>
          )}
          <div className="ps-tile" data-best={estimate.cheaper === "make" ? "" : undefined}>
            <dt>Make it</dt>
            <dd>{estimate.makeCost == null ? <PriceNeeded /> : usd.format(estimate.makeCost)}</dd>
          </div>
          <div className="ps-tile" data-best={estimate.cheaper === "buy" ? "" : undefined}>
            <dt>Buy the cutting</dt>
            <dd>{estimate.buyCost == null ? <PriceNeeded /> : usd.format(estimate.buyCost)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-mute">
          {estimate.makeCost != null && estimate.buyCost != null && estimate.cheaper ? (
            <strong className="mr-2 font-semibold text-good">
              {estimate.cheaper === "make" ? "Making it is cheaper" : "Buying the cutting is cheaper"}
            </strong>
          ) : null}
          {estimate.cost != null && estimate.sell != null ? "Cost and sale are before discount, installation and tax." : null}
        </p>
      </section>
      {issues.length > 0 && (
        <div role="alert" className="rounded-card bg-warn-soft p-4 text-warn">
          {issues.map(({ what }, i) => <p key={i}>{what}</p>)}
        </div>
      )}
      {gaps.length > 0 && (
        <section
          aria-label="Missing prices"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line border-l-4 border-l-warn bg-panel p-4"
        >
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-semibold">Missing rates</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {gapsShown.map((gap) => (
                <li key={gap}>
                  <PriceNeeded className="max-w-full whitespace-normal">{gap}</PriceNeeded>
                </li>
              ))}
              {gaps.length > gapsShown.length && (
                <li className="text-sm text-mute">and {gaps.length - gapsShown.length} more</li>
              )}
            </ul>
          </div>
          <button type="button" className={btnQuiet} onClick={enterMissing}>
            Enter missing rates
          </button>
        </section>
      )}
      {estimate.complete && children}
      <details ref={ratesPanel} className="studio-panel" open={!estimate.complete}>
        <summary>Project rates</summary>
        <p className="my-3 text-sm text-mute">
          USD · Enter 0 for no discount or tax. Blank fields inherit shop rates. Sheet prices apply to this job and size
          only. Confirm supplier prices before quoting.
        </p>
        <div className="studio-form flex flex-col gap-5">
          <fieldset className="ps-group">
            <legend>Labor</legend>
            <div className="grid gap-3 sm:grid-cols-3">{rateFor("labor.ratePerHour", "labor.minutesPerCut", "labor.minutesPerPart")}</div>
          </fieldset>
          <fieldset className="ps-group">
            <legend>Markup and outsourcing</legend>
            <div className="grid gap-3 sm:grid-cols-3">{rateFor("pricing.markup", "pricing.areaWastePct", "buy.perSheet")}</div>
          </fieldset>
          <fieldset className="ps-group">
            <legend>Quote</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {rateFor("quote.discountPct", "quote.taxPct", "installation.rate")}
              {hasInstallQty && (
                <Rate
                  label={"Installation quantity · " + settings.installation.method.replaceAll("_", " ")}
                  value={
                    details.installationQty ??
                    (settings.installation.method === "per_box" && details.generated ? details.run?.count : undefined)
                  }
                  update={(installationQty) => onDetails({ ...details, installationQty })}
                />
              )}
            </div>
          </fieldset>
          {hasSheets && (
            <fieldset className="ps-group">
              <legend>Sheets and edge banding</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {run.groups.map((group) => {
                  const size = run.chosen[group.key];
                  const edge = materials.find((m) => m.id === group.key.split(":")[0])?.band.pricePerFt;
                  return (
                    size && (
                      <Fragment key={group.key}>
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
                      </Fragment>
                    )
                  );
                })}
              </div>
            </fieldset>
          )}
          {details.hardware.length > 0 && (
            <fieldset className="ps-group">
              <legend>Hardware</legend>
              <div className="grid gap-3 sm:grid-cols-3">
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
            </fieldset>
          )}
        </div>
      </details>
      {!estimate.complete && children}
      <details className="studio-panel">
        <summary>Cost per piece</summary>
        <p className="my-3 text-sm text-mute">
          Estimated in-house cost per unit. Sheet cost follows area, cutting time is shared evenly by material, and each
          piece includes handling and its own edge band. Hardware and installation are separate.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-mute">
                <th className="py-2 font-medium">Piece</th>
                <th className="py-2 font-medium">Qty</th>
                <th className="py-2 text-right font-medium">Each</th>
              </tr>
            </thead>
            <tbody>
              {run.pieceCosts.map((p, i) => (
                <tr className="border-b border-line last:border-b-0" key={i}>
                  <td className="py-2">{p.label}</td>
                  <td>{p.qty}</td>
                  <td className="text-right tabular-nums">{p.cost == null ? "Price needed" : usd.format(p.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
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
          <details className="rounded-card border border-line px-3 py-2">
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
