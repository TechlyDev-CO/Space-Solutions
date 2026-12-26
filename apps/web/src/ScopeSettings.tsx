import { useState } from "react";
import { settingEntry, type Settings, type SettingPath } from "@cabinet-studio/settings";
import type { Change, Scope } from "./guide";
import { MAX_CAMS } from "./job/cams";
import { btnPrimary, btnQuiet } from "./ui/cls";
import { SetField } from "./ui/SetField";
import Rotate from "lucide-react/icons/rotate-ccw";
import Save from "lucide-react/icons/save";
import Factory from "lucide-react/icons/factory";
import User from "lucide-react/icons/user-round";
import Folder from "lucide-react/icons/folder";

const groups: [string, SettingPath[]][] = [
  ["Markup, deposit & tax", ["pricing.markup", "quote.discountPct", "quote.depositPct", "quote.taxPct"]],
  ["Shop labor", ["labor.ratePerHour", "labor.minutesPerCut", "labor.minutesPerPart", "buy.perSheet"]],
  ["Installation", ["installation.enabled", "installation.method", "installation.rate"]],
  ["Cams", ["cams.types", "cams.perPiece", "cams.price"]],
  ["Material & waste", ["pricing.chargeMaterialBy", "pricing.areaWastePct"]],
  [
    "Sheets & cutting",
    [
      "cutting.mode",
      "cutting.goalOrder",
      "stock.kerfIn",
      "stock.trimIn",
      "stock.sheetLengthIn",
      "stock.sheetWidthIn",
      "stock.sheetCost",
    ],
  ],
];
const targets = [
  ["shop", "Company", Factory],
  ["client", "Client", User],
  ["project", "Project", Folder],
] as const;
type Target = { id: string; name: string };
type Props = {
  owner: boolean;
  clients: Target[];
  projects: (Target & { clientId: string })[];
  client?: Target;
  project?: Target;
  select: (clientId: string, projectId: string) => void;
  effective: (scope: Scope) => Settings | undefined;
  baseline: (scope: Scope) => Settings;
  locked: (scope: Scope, path: SettingPath) => boolean;
  apply: (scope: Scope, changes: Change[]) => void;
};

const isSet = (path: SettingPath) => settingEntry(path)!.type === "set";

function field(settings: Settings, path: SettingPath) {
  const [group, key] = path.split(".");
  const value = (settings[group as keyof Settings] as Record<string, unknown>)[key];
  if (isSet(path)) return (value as string[]).join();
  return String((Array.isArray(value) ? value[0] : value) ?? "");
}

export function ScopeSettings(props: Props) {
  const [scope, setScope] = useState<Scope>("shop");
  const [draft, setDraft] = useState<Partial<Record<SettingPath, string>>>({});
  const [saved, setSaved] = useState(false);
  const target = scope === "project" ? props.project : props.client;
  const settings = props.effective(scope);
  const baseline = props.baseline(scope);
  const disabled = (path: SettingPath) => (scope === "shop" && !props.owner) || props.locked(scope, path);
  const dirty = Object.keys(draft).length > 0;
  function edit(changes: typeof draft) {
    setDraft((current) => ({ ...current, ...changes }));
    setSaved(false);
  }
  function submit() {
    if (!settings) return;
    const changes: Change[] = [];
    for (const path of Object.keys(draft) as SettingPath[]) {
      if (disabled(path)) continue;
      const raw = draft[path]!;
      const type = settingEntry(path)!.type;
      let value: unknown = raw;
      // A set with nothing in it is a choice of its own. Any other blank inherits.
      if (raw === field(baseline, path) || (raw === "" && type !== "set")) value = undefined;
      else if (type === "set") value = raw ? raw.split(",") : [];
      else if (type === "number") value = Number(raw);
      else if (type === "bool") value = raw === "true";
      else if (type === "list") value = [raw, ...settings.cutting.goalOrder.filter((item) => item !== raw)];
      changes.push({ path, value });
    }
    if (changes.length) props.apply(scope, changes);
    setDraft({});
    setSaved(true);
  }
  function reset() {
    edit(
      Object.fromEntries(
        groups.flatMap(([, paths]) =>
          paths.filter((path) => !disabled(path)).map((path) => [path, field(baseline, path)]),
        ),
      ),
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Pricing &amp; labor</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {saved && (
            <span className="text-good" role="status">
              Changes applied
            </span>
          )}
          <button
            type="button"
            className={btnQuiet}
            disabled={!settings || (scope === "shop" && !props.owner)}
            onClick={reset}
          >
            <Rotate size={16} />
            Reset to {scope === "shop" ? "defaults" : scope === "client" ? "company" : "client"}
          </button>
          <button type="submit" className={btnPrimary} disabled={!dirty}>
            <Save size={16} />
            Save changes
          </button>
        </div>
      </div>
      <div className="studio-panel flex flex-wrap items-center gap-3">
        <strong>Editing</strong>
        <div className="flex flex-wrap gap-1">
          {targets.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={scope === id}
              disabled={
                dirty || (id === "project" && !props.projects.length) || (id === "client" && !props.clients.length)
              }
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-3 text-sm"
              onClick={() => {
                if (id === "project" && !props.project) props.select(props.projects[0].clientId, props.projects[0].id);
                setScope(id);
                setSaved(false);
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {scope !== "shop" && (
          <select
            className="studio-input"
            aria-label={"Choose " + scope}
            value={target?.id ?? ""}
            disabled={dirty}
            onChange={(event) => {
              const id = event.target.value;
              const clientId = scope === "client" ? id : props.projects.find((p) => p.id === id)!.clientId;
              props.select(clientId, scope === "project" ? id : "");
              setSaved(false);
            }}
          >
            {(scope === "project" ? props.projects : props.clients).map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
                {scope === "project" &&
                  "clientId" in item &&
                  " · " + (props.clients.find((c) => c.id === item.clientId)?.name ?? "")}
              </option>
            ))}
          </select>
        )}
        {dirty && (
          <button className="text-sm underline" type="button" onClick={() => setDraft({})}>
            Discard edits
          </button>
        )}
        <p className="w-full text-sm text-mute">
          {scope === "shop"
            ? props.owner
              ? "Company defaults apply unless a client or project overrides them."
              : "Only the owner can edit company defaults."
            : "Clear a field to inherit its default. Locked values come from the parent settings."}
        </p>
      </div>
      {settings &&
        groups.map(([title, paths]) => (
          <section key={title} className="studio-panel">
            <h3 className="mb-3 text-lg font-semibold">{title}</h3>
            {title === "Sheets & cutting" && (
              <>
                <p className="mb-3 text-sm text-mute">
                  Default sheet sizes and prices apply when a material has no stock sizes.
                </p>
                <div className="mb-4 flex flex-wrap gap-2">
                  {[
                    [96, 48],
                    [60, 60],
                    [97, 49],
                  ].map(([l, w]) => (
                    <button
                      key={l}
                      type="button"
                      className={btnQuiet}
                      disabled={disabled("stock.sheetLengthIn") || disabled("stock.sheetWidthIn")}
                      onClick={() => edit({ "stock.sheetLengthIn": String(l), "stock.sheetWidthIn": String(w) })}
                    >
                      {w} × {l} in
                    </button>
                  ))}
                </div>
              </>
            )}
            {paths.filter(isSet).map((path) => {
              const entry = settingEntry(path)!;
              const value = draft[path] ?? field(settings, path);
              return (
                <div key={path} className="mb-4">
                  <SetField
                    label={entry.label + (props.locked(scope, path) ? " · Locked" : "")}
                    help={entry.help}
                    options={entry.options!}
                    value={value ? value.split(",") : []}
                    disabled={disabled(path)}
                    onChange={(next) => edit({ [path]: next.join() })}
                  />
                </div>
              );
            })}
            <div className="studio-form grid grid-cols-2 items-end gap-3 md:grid-cols-4">
              {paths.filter((path) => !isSet(path)).map((path) => {
                const entry = settingEntry(path)!;
                const value = draft[path] ?? field(settings, path);
                const options =
                  entry.type === "bool"
                    ? [
                        { value: "true", label: "Yes" },
                        { value: "false", label: "No" },
                      ]
                    : entry.options;
                const common = {
                  value,
                  disabled: disabled(path),
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                    edit({ [path]: e.target.value }),
                };
                return (
                  <label key={path}>
                    {path === "cutting.goalOrder" ? "Nesting priority" : entry.label}
                    {entry.unit && " (" + entry.unit + ")"}
                    {props.locked(scope, path) && " · Locked"}
                    {options ? (
                      <select {...common}>
                        {options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        {...common}
                        type="number"
                        step={path === "cams.perPiece" ? 1 : "any"}
                        min={path === "stock.sheetLengthIn" || path === "stock.sheetWidthIn" ? 0.001 : 0}
                        max={path === "cams.perPiece" ? MAX_CAMS : path.startsWith("quote.") ? 100 : undefined}
                        placeholder={field(baseline, path) || "Enter rate"}
                      />
                    )}
                  </label>
                );
              })}
            </div>
          </section>
        ))}
      {dirty && (
        <div className="flex justify-end">
          <button className={btnPrimary}>Save changes</button>
        </div>
      )}
    </form>
  );
}
