import { useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { SETTING_REGISTRY, isMoneyEntry, type GoalKey, type SettingEntry, type SettingPath, type SettingsLayer } from "@cabinet-studio/settings";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Settings } from "@cabinet-studio/settings";
import { METHOD_LABEL, MODE_LABEL } from "./copy";
import { checkCommand } from "@cabinet-studio/shop";
import { clearValue, resetLayer, toggleLock, writeLayer } from "./model";
import { SetField } from "./ui/SetField";
import { SizeField } from "./ui/SizeField";

const GOAL_LABEL: Record<GoalKey, string> = {
  fewest_sheets: "Fewest sheets",
  cheapest_mix: "Cheapest sheet mix",
  largest_offcut: "Largest reusable offcut",
  fewest_cuts: "Fewest cuts",
};

type Kind = "inches" | "money" | "number" | "quantity" | "mode" | "method" | "bool" | "goal" | "set" | "choice" | "text";

function kindOf(entry: SettingEntry): Kind {
  if (entry.key === "stock.quantity") return "quantity";
  if (entry.key === "cutting.goalOrder") return "goal";
  if (entry.type === "set") return "set";
  if (entry.key === "cutting.mode") return "mode";
  if (entry.key === "installation.method") return "method";
  if (entry.type === "bool") return "bool";
  if (entry.type === "choice") return "choice";
  if (entry.type === "text") return "text";
  if (entry.type === "number" && (isMoneyEntry(entry) || entry.unit === "in")) return isMoneyEntry(entry) ? "money" : "inches";
  if (entry.type === "number") return "number";
  return "text";
}

const FIELDS = SETTING_REGISTRY.map((entry) => ({
  path: entry.key,
  label: entry.label,
  help: entry.help,
  kind: kindOf(entry),
  group: entry.group,
  options: entry.options ?? [],
}));

export function ExpertSettings({
  layer,
  units,
  canLock,
  blocked,
  inherited,
  onLayer,
}: {
  layer: SettingsLayer;
  units: Settings["units"];
  canLock: boolean;
  blocked: (path: SettingPath) => boolean;
  inherited: Settings;
  onLayer: (layer: SettingsLayer) => void;
}) {
  const groups = [...new Set(FIELDS.map((field) => field.group))];
  return (
    <FieldGroup>
      {groups.map((group) => (
        <FieldSet key={group}>
          <FieldLegend>{group}</FieldLegend>
          {FIELDS.filter((field) => field.group === group).map((field) => {
            const held = blocked(field.path);
            return (
              <Field key={field.path} data-disabled={held ? true : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel>{field.label}</FieldLabel>
                  <Button type="button" variant="ghost" size="xs" onClick={() => onLayer(resetLayer(layer, field.path))}>
                    Reset
                  </Button>
                </div>
                <Editor
                  kind={field.kind}
                  label={field.label}
                  path={field.path}
                  units={units}
                  options={field.options}
                  layer={layer}
                  disabled={held}
                  inherited={inherited}
                  onChange={(value) => {
                    checkCommand("settings.set", { key: field.path, value });
                    onLayer(value === undefined ? clearValue(layer, field.path) : writeLayer(layer, field.path, value));
                  }}
                />
                {field.help && field.kind !== "inches" ? (
                  <FieldDescription>{field.help}</FieldDescription>
                ) : null}
                {canLock ? (
                  <Field orientation="horizontal">
                    <Checkbox
                      checked={Boolean(layer.locks?.includes(field.path))}
                      disabled={held}
                      onCheckedChange={() => onLayer(toggleLock(layer, field.path))}
                    />
                    <FieldLabel>Hold for the levels below</FieldLabel>
                  </Field>
                ) : null}
                {held ? <FieldDescription>Held by a level above.</FieldDescription> : null}
              </Field>
            );
          })}
        </FieldSet>
      ))}
    </FieldGroup>
  );
}

function Editor({
  kind,
  label,
  path,
  units,
  options,
  layer,
  disabled,
  inherited,
  onChange,
}: {
  kind: Kind;
  label: string;
  path: SettingPath;
  units: Settings["units"];
  options: Array<{ value: string | number; label: string }>;
  layer: SettingsLayer;
  disabled: boolean;
  inherited: Settings;
  onChange: (value: unknown) => void;
}) {
  const [group, leaf] = path.split(".") as [keyof typeof layer.values, string];
  const block = (layer.values[group] ?? {}) as Record<string, unknown>;
  const owns = Object.prototype.hasOwnProperty.call(block, leaf);
  const current = owns ? block[leaf] : undefined;

  if (kind === "goal") {
    const order = (owns ? current : [...inherited.cutting.goalOrder]) as GoalKey[];
    return (
      <ol className="flex flex-col gap-1">
        {order.map((key, index) => (
          <li key={key} className="flex items-center justify-between gap-2 border-b py-1 text-sm">
            <span>{GOAL_LABEL[key]}</span>
            <span className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled || index === 0}
                onClick={() => {
                  const next = [...order];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  onChange(next);
                }}
              >
                <ChevronUpIcon data-icon="inline-start" />
                Up
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled || index === order.length - 1}
                onClick={() => {
                  const next = [...order];
                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                  onChange(next);
                }}
              >
                <ChevronDownIcon data-icon="inline-start" />
                Down
              </Button>
            </span>
          </li>
        ))}
      </ol>
    );
  }

  if (kind === "set") {
    return (
      <SetField
        label={owns ? "Set here" : "Inherited"}
        options={options}
        value={(owns ? current : (inherited[group as keyof Settings] as Record<string, unknown>)[leaf]) as string[]}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (kind === "bool") {
    return (
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        disabled={disabled}
        value={!owns ? "inherit" : current ? "yes" : "no"}
        onValueChange={(value) => {
          if (value === "yes") onChange(true);
          else if (value === "no") onChange(false);
          else if (value === "inherit") onChange(undefined);
        }}
      >
        <ToggleGroupItem value="inherit">Inherited</ToggleGroupItem>
        <ToggleGroupItem value="yes">Yes</ToggleGroupItem>
        <ToggleGroupItem value="no">No</ToggleGroupItem>
      </ToggleGroup>
    );
  }

  if (kind === "text") {
    return (
      <Input
        disabled={disabled}
        value={owns && typeof current === "string" ? current : ""}
        placeholder={owns ? "" : "Inherited"}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  if (kind === "choice" || kind === "mode" || kind === "method") {
    const choices = kind === "mode" ? MODE_LABEL : kind === "method" ? METHOD_LABEL : Object.fromEntries(options.map((option) => [String(option.value), option.label]));
    return (
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        className="flex-wrap"
        disabled={disabled}
        value={owns ? String(current) : ""}
        onValueChange={(value) => {
          if (!value) return;
          const match = options.find((option) => String(option.value) === value);
          onChange(match && typeof match.value === "number" ? match.value : value);
        }}
      >
        {Object.entries(choices).map(([value, label]) => (
          <ToggleGroupItem key={value} value={value}>
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }

  if (kind === "quantity") {
    const unlimited = current === "unlimited";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          disabled={disabled}
          value={!owns ? "" : unlimited ? "unlimited" : "count"}
          onValueChange={(value) => {
            if (value === "unlimited") onChange("unlimited");
            else if (value === "count") onChange(20);
          }}
        >
          <ToggleGroupItem value="unlimited">Unlimited</ToggleGroupItem>
          <ToggleGroupItem value="count">A count</ToggleGroupItem>
        </ToggleGroup>
        {owns && !unlimited ? (
          <Input
            className="w-24"
            disabled={disabled}
            inputMode="numeric"
            value={String(current)}
            onChange={(event) => {
              if (/^\d+$/.test(event.target.value)) onChange(Number(event.target.value));
            }}
          />
        ) : null}
      </div>
    );
  }

  if (kind === "inches") {
    return (
      <SizeField
        label={label}
        hideLabel
        disabled={disabled}
        units={units}
        placeholder={owns ? undefined : "Inherited"}
        valueInches={owns && typeof current === "number" ? current : null}
        onInches={(next) => onChange(next == null ? undefined : next)}
      />
    );
  }

  return (
    <DecimalField
      label={label}
      owned={owns}
      current={current}
      money={kind === "money"}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

function completeAmount(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed === "." || trimmed.endsWith(".")) return undefined;
  const amount = Number(trimmed);
  return Number.isFinite(amount) ? amount : undefined;
}

function DecimalField({
  label,
  owned,
  current,
  money,
  disabled,
  onChange,
}: {
  label: string;
  owned: boolean;
  current: unknown;
  money: boolean;
  disabled: boolean;
  onChange: (value: unknown) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const committed = owned && current !== null && current !== undefined ? String(current) : "";
  return (
    <Input
      disabled={disabled}
      inputMode="decimal"
      placeholder={owned ? (current === null ? "Not set" : "") : "Inherited"}
      aria-label={label}
      value={draft ?? committed}
      onChange={(event) => {
        const text = event.target.value;
        if (text !== "" && !/^\d*\.?\d*$/.test(text)) return;
        setDraft(text);
        const amount = completeAmount(text);
        if (typeof amount === "number") onChange(amount);
      }}
      onBlur={() => {
        if (draft !== null) {
          const trimmed = draft.trim();
          if (trimmed === "") onChange(money ? null : undefined);
          else if (trimmed !== ".") {
            const amount = Number(trimmed);
            if (Number.isFinite(amount)) onChange(amount);
          }
        }
        setDraft(null);
      }}
    />
  );
}
