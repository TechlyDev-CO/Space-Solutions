import { useState, type FormEvent } from "react";
import type { CuttingMode, InstallationMethod, SettingPath, Settings } from "@cabinet-studio/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { METHOD_LABEL, MODE_HINT, MODE_LABEL, displaySize, money, rateLabel } from "./copy";
import { SizeField } from "./ui/SizeField";
import { UnitSystem } from "./ui/UnitSystem";

export type Scope = "shop" | "client" | "project";

export type Change = { path: SettingPath; value: unknown };

const STEPS = ["How will you cut it?", "Which sheet?", "Installation"] as const;

export function Guide({
  step,
  scopeNote,
  effective,
  baseline,
  locked,
  onStep,
  onApply,
  onDone,
  variant = "full",
  businessName = "The shop",
}: {
  step: number;
  scopeNote: string;
  effective: Settings;
  baseline: Settings;
  locked: (path: SettingPath) => boolean;
  onStep: (step: number) => void;
  onApply: (changes: Change[]) => void;
  onDone: () => void;
  variant?: "full" | "quick";
  businessName?: string;
}) {
  const [mode, setMode] = useState<CuttingMode>(effective.cutting.mode);
  const [thickness, setThickness] = useState(String(effective.stock.thicknessIn));
  const [length, setLength] = useState(String(effective.stock.sheetLengthIn));
  const [width, setWidth] = useState(String(effective.stock.sheetWidthIn));
  const [kerf, setKerf] = useState(String(effective.stock.kerfIn));
  const [trim, setTrim] = useState(String(effective.stock.trimIn));
  const [cost, setCost] = useState(effective.stock.sheetCost === null ? "" : String(effective.stock.sheetCost));
  const [unlimited, setUnlimited] = useState(effective.stock.quantity === "unlimited");
  const [count, setCount] = useState(effective.stock.quantity === "unlimited" ? "20" : String(effective.stock.quantity));
  const [install, setInstall] = useState(effective.installation.enabled);
  const [method, setMethod] = useState<InstallationMethod>(effective.installation.method);
  const [rate, setRate] = useState(effective.installation.rate === null ? "" : String(effective.installation.rate));
  const quick = variant === "quick";
  const steps = quick
    ? (["Your business", "How you cut", "Materials and sheets"] as const)
    : STEPS;
  const cuttingStep = quick ? 1 : 0;
  const sheetStep = quick ? 2 : 1;

  function go(event: FormEvent<HTMLFormElement>, changes: Change[], next: number | "done") {
    event.preventDefault();
    onApply(changes);
    if (next === "done") onDone();
    else onStep(next);
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          {step + 1} of {steps.length} · {scopeNote}
        </p>
        <h1 id="setup-title" className="text-2xl font-semibold tracking-tight">
          {steps[step]}
        </h1>
      </div>
      {quick && step === 0 ? (
        <form
          aria-labelledby="setup-title"
          onSubmit={(event) => {
            event.preventDefault();
            onStep(1);
          }}
        >
          <p className="text-lg font-semibold">{businessName}</p>
          <StepActions onBack={undefined} label="Next" />
        </form>
      ) : null}
      {step === cuttingStep ? (
        <form aria-labelledby="setup-title" onSubmit={(event) => go(event, cuttingChanges(mode, baseline, locked), cuttingStep + 1)}>
          <ChoiceGroup
            legend="Cutting method"
            name="cutting-mode"
            value={mode}
            onChange={(value) => setMode(value as CuttingMode)}
            options={(Object.keys(MODE_LABEL) as CuttingMode[]).map((value) => ({
              value,
              label: MODE_LABEL[value],
              hint: MODE_HINT[value],
            }))}
          />
          <StepActions onBack={quick ? () => onStep(0) : undefined} label="Next" />
        </form>
      ) : null}
      {step === sheetStep ? (
        <form
          aria-labelledby="setup-title"
          onSubmit={(event) =>
            go(
              event,
              [
                ...sheetChanges({ thickness, length, width, kerf, trim, cost, unlimited, count }, baseline, locked),
                ...(quick ? installChanges({ install, method, rate }, baseline, locked) : []),
              ],
              quick ? "done" : 2,
            )
          }
        >
          <div className="flex flex-col gap-3">
            <UnitSystem
              name="sheet-units"
              units={effective.units}
              displayLocked={locked("units.display")}
              fractionLocked={locked("units.fraction")}
              onChange={(next) =>
                onApply([
                  { path: "units.display", value: next.display === baseline.units.display ? undefined : next.display },
                  { path: "units.fraction", value: next.fraction === baseline.units.fraction ? undefined : next.fraction },
                ])
              }
            />
            <Measure label="Thickness" units={effective.units} value={thickness} onChange={setThickness} locked={locked("stock.thicknessIn")} shown={displaySize(effective.stock.thicknessIn, effective.units)} />
            <Measure label="Length" units={effective.units} value={length} onChange={setLength} locked={locked("stock.sheetLengthIn")} shown={displaySize(effective.stock.sheetLengthIn, effective.units)} />
            <Measure label="Width" units={effective.units} value={width} onChange={setWidth} locked={locked("stock.sheetWidthIn")} shown={displaySize(effective.stock.sheetWidthIn, effective.units)} />
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm">Kerf, trim, price, and quantity</summary>
              <div className="flex flex-col gap-3 pt-3">
                <Measure label="Kerf" units={effective.units} value={kerf} onChange={setKerf} locked={locked("stock.kerfIn")} shown={displaySize(effective.stock.kerfIn, effective.units)} />
                <Measure label="Edge trim" units={effective.units} value={trim} onChange={setTrim} locked={locked("stock.trimIn")} shown={displaySize(effective.stock.trimIn, effective.units)} />
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Sheet cost ($)
                  {locked("stock.sheetCost") ? (
                    <Held shown={money(effective.stock.sheetCost)} />
                  ) : (
                    <Input name="cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} />
                  )}
                </label>
                {locked("stock.quantity") ? (
                  <p className="text-sm">
                    Sheets on hand. <Held shown={effective.stock.quantity === "unlimited" ? "Unlimited" : String(effective.stock.quantity)} />
                  </p>
                ) : (
                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-medium">Sheets on hand</legend>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="radio" name="quantity" checked={unlimited} onChange={() => setUnlimited(true)} />
                      Unlimited
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="radio" name="quantity" checked={!unlimited} onChange={() => setUnlimited(false)} />
                      A count
                    </label>
                    {unlimited ? null : (
                      <Input
                        name="sheet-count"
                        inputMode="numeric"
                        className="w-24"
                        value={count}
                        onChange={(event) => setCount(event.target.value)}
                      />
                    )}
                  </fieldset>
                )}
              </div>
            </details>
          </div>
          {quick ? (
            <details className="mt-4 rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium">More questions</summary>
              <div className="pt-3">
                <InstallFields
                  install={install}
                  method={method}
                  rate={rate}
                  effective={effective}
                  locked={locked}
                  onInstall={setInstall}
                  onMethod={setMethod}
                  onRate={setRate}
                />
              </div>
            </details>
          ) : null}
          <StepActions onBack={() => onStep(sheetStep - 1)} label={quick ? "Done: start quoting" : "Next"} />
        </form>
      ) : null}
      {!quick && step === 2 ? (
        <form
          aria-labelledby="setup-title"
          onSubmit={(event) => go(event, installChanges({ install, method, rate }, baseline, locked), "done")}
        >
          <InstallFields
            install={install}
            method={method}
            rate={rate}
            effective={effective}
            locked={locked}
            onInstall={setInstall}
            onMethod={setMethod}
            onRate={setRate}
          />
          <StepActions onBack={() => onStep(1)} label="Save" />
        </form>
      ) : null}
    </div>
  );
}

function InstallFields({
  install,
  method,
  rate,
  effective,
  locked,
  onInstall,
  onMethod,
  onRate,
}: {
  install: boolean;
  method: InstallationMethod;
  rate: string;
  effective: Settings;
  locked: (path: SettingPath) => boolean;
  onInstall: (value: boolean) => void;
  onMethod: (value: InstallationMethod) => void;
  onRate: (value: string) => void;
}) {
  return (
    <>
      <fieldset className="flex flex-col gap-2" disabled={locked("installation.enabled")}>
        <legend className="text-sm font-medium">Installation</legend>
        {locked("installation.enabled") ? (
          <p className="text-sm">
            Installation. <Held shown={effective.installation.enabled ? "Charged" : "Not charged"} />
          </p>
        ) : (
          <>
            <label className="choice">
              <input type="radio" name="install" checked={install} onChange={() => onInstall(true)} />
              <span>
                <span className="font-medium">Charge for installation</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="install" checked={!install} onChange={() => onInstall(false)} />
              <span>
                <span className="font-medium">No installation charge</span>
              </span>
            </label>
          </>
        )}
      </fieldset>
      {install && !locked("installation.enabled") ? (
        <div className="mt-4 flex flex-col gap-3">
          {locked("installation.method") ? (
            <p className="text-sm">
              How to charge. <Held shown={METHOD_LABEL[effective.installation.method]} />
            </p>
          ) : (
            <ChoiceGroup
              legend="How do you charge for installation?"
              name="install-method"
              value={method}
              onChange={(value) => onMethod(value as InstallationMethod)}
              options={(Object.keys(METHOD_LABEL) as InstallationMethod[]).map((value) => ({
                value,
                label: METHOD_LABEL[value],
              }))}
            />
          )}
          <label className="flex flex-col gap-1 text-sm font-medium">
            {rateLabel(locked("installation.method") ? effective.installation.method : method)}
            {locked("installation.rate") ? (
              <Held shown={money(effective.installation.rate)} />
            ) : (
              <Input name="rate" inputMode="decimal" value={rate} onChange={(event) => onRate(event.target.value)} />
            )}
          </label>
        </div>
      ) : null}
    </>
  );
}

function cuttingChanges(mode: CuttingMode, baseline: Settings, locked: (path: SettingPath) => boolean): Change[] {
  if (locked("cutting.mode")) return [];
  return [{ path: "cutting.mode", value: mode === baseline.cutting.mode ? undefined : mode }];
}

function sheetChanges(
  draft: {
    thickness: string;
    length: string;
    width: string;
    kerf: string;
    trim: string;
    cost: string;
    unlimited: boolean;
    count: string;
  },
  baseline: Settings,
  locked: (path: SettingPath) => boolean,
): Change[] {
  const stock = baseline.stock;
  const changes = [
    numberChange("stock.thicknessIn", draft.thickness, stock.thicknessIn, locked),
    numberChange("stock.sheetLengthIn", draft.length, stock.sheetLengthIn, locked),
    numberChange("stock.sheetWidthIn", draft.width, stock.sheetWidthIn, locked),
    numberChange("stock.kerfIn", draft.kerf, stock.kerfIn, locked),
    numberChange("stock.trimIn", draft.trim, stock.trimIn, locked),
  ].filter((change): change is Change => change !== null);
  if (!locked("stock.sheetCost")) {
    const next = draft.cost.trim() === "" ? null : Number(draft.cost);
    const value = next === stock.sheetCost || (typeof next === "number" && !Number.isFinite(next)) ? undefined : next;
    changes.push({ path: "stock.sheetCost", value });
  }
  if (!locked("stock.quantity")) {
    const next = draft.unlimited ? "unlimited" : Number(draft.count);
    const same = next === stock.quantity || (typeof next === "number" && !Number.isFinite(next));
    changes.push({ path: "stock.quantity", value: same ? undefined : next });
  }
  return changes;
}

function installChanges(
  draft: { install: boolean; method: InstallationMethod; rate: string },
  baseline: Settings,
  locked: (path: SettingPath) => boolean,
): Change[] {
  const changes: Change[] = [];
  if (!locked("installation.enabled")) {
    changes.push({
      path: "installation.enabled",
      value: draft.install === baseline.installation.enabled ? undefined : draft.install,
    });
  }
  if (!draft.install || locked("installation.enabled")) return changes;
  if (!locked("installation.method")) {
    changes.push({
      path: "installation.method",
      value: draft.method === baseline.installation.method ? undefined : draft.method,
    });
  }
  if (!locked("installation.rate")) {
    const next = draft.rate.trim() === "" ? null : Number(draft.rate);
    const value =
      next === baseline.installation.rate || (typeof next === "number" && !Number.isFinite(next)) ? undefined : next;
    changes.push({ path: "installation.rate", value });
  }
  return changes;
}

function numberChange(
  path: SettingPath,
  text: string,
  baseline: number,
  locked: (path: SettingPath) => boolean,
): Change | null {
  if (locked(path)) return null;
  const next = Number(text);
  if (!Number.isFinite(next) || next === baseline) return { path, value: undefined };
  return { path, value: next };
}

function ChoiceGroup({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string; hint?: string }>;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="choice">
          <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
          <span>
            <span className="font-medium">{option.label}</span>
            {option.hint ? <span className="block text-sm text-muted-foreground">{option.hint}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Measure({
  label,
  units,
  value,
  onChange,
  locked,
  shown,
}: {
  label: string;
  units: Settings["units"];
  value: string;
  onChange: (value: string) => void;
  locked: boolean;
  shown: string;
}) {
  const inches = value.trim() === "" ? null : Number(value);
  return locked ? (
    <p className="text-sm font-medium">
      {label}. <Held shown={shown} />
    </p>
  ) : (
    <SizeField
      label={label}
      units={units}
      valueInches={inches == null || Number.isNaN(inches) ? null : inches}
      onInches={(next) => onChange(next == null ? "" : String(next))}
    />
  );
}

function Held({ shown }: { shown: string }) {
  return <span className="font-normal text-muted-foreground">{shown}. Locked.</span>;
}

function StepActions({ onBack, label }: { onBack: (() => void) | undefined; label: string }) {
  return (
    <div className="mt-4 flex gap-2">
      {onBack ? (
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
      ) : null}
      <Button type="submit">{label}</Button>
    </div>
  );
}
