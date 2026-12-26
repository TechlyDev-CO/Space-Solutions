import { Fragment, useRef, useState, type ReactNode } from "react";
import type { MaterialEstimate } from "@cabinet-studio/shop";
import FileDown from "lucide-react/icons/file-down";
import Send from "lucide-react/icons/send";
import { EstimateReview } from "./EstimateReview";
import { downloadQuote, proposalLines, proposalTerms } from "./proposal";
import { PriceNeeded } from "../ui/PriceNeeded";
import type { JobRun } from "./run-job";
import type { JobDetails } from "../book";
import type { Settings, SettingPath, Material } from "@cabinet-studio/settings";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { CAMS_LABEL } from "./cams";
import { usd } from "./money";
import "./PriceStep.css";

// Only highlight fields the estimator needs for the current make-or-buy choice.
const rateItems: Partial<Record<SettingPath, string>> = {
  "labor.ratePerHour": "Shop labor rate",
  "labor.minutesPerCut": "Minutes per saw cut",
  "labor.minutesPerPart": "Minutes to handle each part",
  "pricing.markup": "Markup",
  "pricing.areaWastePct": "Area waste percent",
  "quote.discountPct": "Discount percent",
  "quote.taxPct": "Sales tax percent",
  "installation.rate": "Installation rate",
  "buy.perSheet": "Outsourced sheet price",
};

const FOLDED = new Set(["installation", "discount", "tax"]);

interface PricingProps {
  example?: boolean;
  children?: ReactNode;
  onQuote: () => void;
  projectName: string;
  clientName: string;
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
  needed,
  max,
}: {
  label: string;
  value: number | null | undefined;
  update: (value: number | undefined) => void;
  locked?: boolean;
  needed: boolean;
  max?: number;
}) {
  return (
    <label className="ps-rate" data-empty={needed && value == null && !locked ? "" : undefined}>
      {label}
      {locked && (needed ? " (missing · locked)" : " (locked)")}
      <input
        type="number"
        step="any"
        min="0"
        max={max}
        disabled={locked}
        aria-required={needed}
        placeholder={needed ? "Enter rate" : "Optional"}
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

export function PriceStep({
  example,
  projectName,
  clientName,
  onQuote,
  children,
  estimate,
  expert,
  details,
  settings,
  run,
  change,
  locked,
  onDetails,
  materials,
}: PricingProps) {
  const rates: Array<[SettingPath, string, number | null]> = [
    ["labor.ratePerHour", "Labor ($/hour)", settings.labor.ratePerHour],
    ["labor.minutesPerCut", "Minutes per cut", settings.labor.minutesPerCut],
    ["labor.minutesPerPart", "Minutes per piece", settings.labor.minutesPerPart],
    ["pricing.markup", "Markup on cost (%)", settings.pricing.markup],
    ["quote.discountPct", "Discount (%)", settings.quote.discountPct],
    ["quote.depositPct", "Booking deposit (%)", settings.quote.depositPct],
    ["quote.taxPct", "Sales tax (%)", settings.quote.taxPct],
    ["buy.perSheet", "Outsourced sheet incl. cutting ($)", settings.buy.perSheet],
  ];
  if (settings.pricing.chargeMaterialBy === "area")
    rates.push(["pricing.areaWastePct", "Area waste (%)", settings.pricing.areaWastePct]);
  if (settings.installation.enabled)
    rates.push(["installation.rate", "Installation rate ($)", settings.installation.rate]);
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

  const missing = (what: string | undefined, where?: string) =>
    estimate.missing.some((item) => item.what === what && (where == null || item.where === where));

  const rateFor = (...paths: SettingPath[]) =>
    rates
      .filter(([path]) => paths.includes(path))
      .map(([path, label, value]) => (
        <Rate
          key={path}
          label={label}
          value={value}
          locked={locked(path)}
          needed={missing(rateItems[path])}
          max={path === "quote.discountPct" || path === "quote.depositPct" ? 100 : undefined}
          update={(n) => change(path, n)}
        />
      ));

  // One line per missing price, repeats folded together.
  const gaps = [...new Set(estimate.missing.filter((m) => m.where !== "Project").map((m) => m.what + " · " + m.where))];
  const issues = estimate.missing.filter((m) => m.where === "Project");
  const lines = proposalLines(estimate, settings.quote.depositPct, details.leadTime);
  function enterMissing() {
    const panel = ratesPanel.current;
    if (!panel) return;
    panel.open = true;
    const first =
      panel.querySelector<HTMLInputElement>("[data-empty] input:not(:disabled)") ?? panel.querySelector("summary");
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    first?.focus({ preventScroll: true });
  }

  const hasInstallQty = settings.installation.enabled && settings.installation.method !== "flat";
  const hasSheets = run.groups.some((group) => run.chosen[group.key]);
  return (
    <div className="price-step flex flex-col gap-4">
      <header className="ps-heading">
        <h2 className="text-2xl font-semibold">Cost &amp; quote</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnQuiet}
            disabled={!lines.length}
            onClick={() => downloadQuote(details.quoteName.trim() || projectName, lines)}
          >
            <FileDown size={17} /> Download PDF
          </button>
          <button type="button" className={btnPrimary} disabled={!lines.length} onClick={onQuote}>
            <Send size={17} /> Review quote
          </button>
        </div>
      </header>
      {!example && <EstimateReview run={run} />}
      {issues.map(({ what }, i) => (
        <p role="alert" key={i} className="rounded-card bg-warn-soft p-3 text-warn">
          {what}
        </p>
      ))}
      <div className="ps-columns">
        <section className="ps-proposal studio-panel" aria-label="Pricing summary">
          <h3 className="text-lg font-semibold">Quote summary</h3>
          <p className="mb-3 text-sm text-mute">
            {clientName !== (details.quoteName || projectName) && clientName + " · "}
            {details.quoteName || projectName}
          </p>
          <dl>
            {estimate.cost != null && estimate.sell != null && (
              <>
                <div>
                  <dt>Cabinet cost</dt>
                  <dd>{usd.format(estimate.cost)}</dd>
                </div>
                <div>
                  <dt>Suggested sale</dt>
                  <dd>{usd.format(estimate.sell)}</dd>
                </div>
              </>
            )}
            {folded
              .filter((line) => line.amount)
              .map((line) => (
                <div key={line.id}>
                  <dt>{line.label}</dt>
                  <dd>{usd.format(line.amount!)}</dd>
                </div>
              ))}
            <div className="ps-total">
              <dt>{estimate.total == null ? "Partial total" : "Total quote"}</dt>
              <dd>{usd.format(shown)}</dd>
            </div>
          </dl>
          {proposalTerms(estimate.total, settings.quote.depositPct, details.leadTime).map((note) => (
            <p key={note} className="text-sm font-medium text-saw-ink">
              {note}
            </p>
          ))}
          {gaps.length > 0 && (
            <button className="mt-2 text-sm font-medium text-warn underline" onClick={enterMissing}>
              Enter missing rates ({gaps.length})
            </button>
          )}
          {settings.pricing.markup != null && (
            <label className="mt-4 flex flex-col gap-2 text-sm">
              Shop markup · {settings.pricing.markup}%
              <input
                aria-label="Shop markup slider"
                type="range"
                min="0"
                max={Math.max(100, settings.pricing.markup)}
                step="0.5"
                value={settings.pricing.markup}
                disabled={locked("pricing.markup")}
                onChange={(e) => change("pricing.markup", e.currentTarget.valueAsNumber)}
              />
            </label>
          )}
        </section>
        <div className="ps-main flex min-w-0 flex-col gap-4">
          <details ref={ratesPanel} className="studio-panel" open={!estimate.complete}>
            <summary>Project rates</summary>
            <p className="my-3 text-sm text-mute">
              USD · Blank rates inherit defaults. Enter 0 for no discount or tax.
            </p>
            <div className="studio-form flex flex-col gap-5">
              <fieldset className="ps-group">
                <legend>Labor</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {rateFor("labor.ratePerHour", "labor.minutesPerCut", "labor.minutesPerPart")}
                </div>
              </fieldset>
              <fieldset className="ps-group">
                <legend>Markup and outsourcing</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {rateFor("pricing.markup", "pricing.areaWastePct", "buy.perSheet")}
                </div>
              </fieldset>
              <fieldset className="ps-group">
                <legend>Quote</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {rateFor("quote.discountPct", "quote.taxPct", "quote.depositPct", "installation.rate")}
                  <label>
                    Lead time
                    <input
                      type="text"
                      maxLength={70}
                      placeholder="e.g. 3–4 weeks"
                      defaultValue={details.leadTime}
                      onBlur={(e) => {
                        if (e.target.value.trim() !== (details.leadTime ?? ""))
                          onDetails({ ...details, leadTime: e.target.value.trim() });
                      }}
                    />
                  </label>
                  {hasInstallQty && (
                    <Rate
                      needed={missing("Installation quantity")}
                      label={"Installation quantity · " + settings.installation.method.replaceAll("_", " ")}
                      value={
                        details.installationQty ??
                        (settings.installation.method === "per_box" && details.generated
                          ? details.run?.count
                          : undefined)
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
                              needed={missing("Sheet price", group.label)}
                              value={size.cost}
                              update={(n) => updatePrice(group.key + ":" + size.id, n)}
                            />
                            <Rate
                              label={group.label + " · edge ($/ft)"}
                              needed={missing("Edge band price", group.label)}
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
              {(details.hardware.length > 0 || run.cams > 0) && (
                <fieldset className="ps-group">
                  <legend>Hardware</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {details.hardware.map((line, i) => (
                      <Rate
                        key={line.id}
                        label={line.label + " · $ each × " + line.qty}
                        needed={missing("Hardware price", line.label)}
                        value={line.unitPrice}
                        update={(n) =>
                          onDetails({
                            ...details,
                            hardware: details.hardware.map((h, j) => (i === j ? { ...h, unitPrice: n ?? null } : h)),
                          })
                        }
                      />
                    ))}
                    {run.cams > 0 && (
                      <Rate
                        label={CAMS_LABEL + " · $ each × " + run.cams}
                        needed={missing("Hardware price", CAMS_LABEL)}
                        value={settings.cams.price}
                        locked={locked("cams.price")}
                        update={(n) => change("cams.price", n)}
                      />
                    )}
                  </div>
                </fieldset>
              )}
            </div>
          </details>
          <section className="studio-panel">
            <h3 className="text-lg font-semibold">Price breakdown</h3>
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
                <LineTable lines={built} run={run} />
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
          </section>
        </div>
      </div>
      {children}
      <section aria-label="Make or buy" className="rounded-card border border-line bg-panel p-4">
        <dl className="grid grid-cols-2 gap-3">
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
        </p>
      </section>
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
    </div>
  );
}

function LineTable({
  lines,
  run,
}: {
  run?: JobRun;
  lines: Array<{ id: string; label: string; amount: number | null }>;
}) {
  return (
    <table className="w-full text-left text-sm">
      <tbody>
        {lines.map((line) => {
          const group = run?.groups.find((g) => line.id === "sheets:" + g.key);
          const size = group && run?.chosen[group.key];
          return (
            <tr key={line.id} className="border-b border-line">
              <th className="py-2 font-medium" scope="row">
                {line.label}
                {group && size && (
                  <span className="block text-xs text-mute">
                    {group.sheetCount} sheets · {size.lengthIn} × {size.widthIn} in
                    {size.cost != null && " · " + usd.format(size.cost) + " each"}
                  </span>
                )}
              </th>
              <td className="py-2 text-right tabular-nums">
                {line.amount == null ? "Price needed" : usd.format(line.amount)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
