import { APP_DEFAULTS } from "./defaults.js";
import { SETTING_REGISTRY, type SettingEntry } from "./registry.js";
import {
  GOAL_KEYS,
  SETTING_PATHS,
  type GoalKey,
  type ResolvedField,
  type DeepPartial,
  type SettingLeaf,
  type SettingPath,
  type Settings,
  type SettingsLayer,
  type SourceName,
} from "./types.js";

export interface ResolveInput {
  defaults?: Settings;
  global?: SettingsLayer;
  client?: SettingsLayer;
  project?: SettingsLayer;
}

export interface ResolvedSettings {
  settings: Settings;
  fields: Record<SettingPath, ResolvedField>;
}

function isGoalOrder(value: unknown): value is GoalKey[] {
  if (!Array.isArray(value) || value.length !== GOAL_KEYS.length) return false;
  const seen = new Set(value);
  return GOAL_KEYS.every((key) => seen.has(key));
}

function readPath(settings: DeepPartial<Settings> | Settings | undefined, path: SettingPath): SettingLeaf | undefined {
  if (!settings) return undefined;
  const [group, leaf] = path.split(".") as [keyof Settings, string];
  const block = settings[group] as Record<string, SettingLeaf> | undefined;
  if (!block || !Object.prototype.hasOwnProperty.call(block, leaf)) return undefined;
  const value = block[leaf];
  if (!usable(path, value)) return undefined;
  return value;
}

function usable(path: SettingPath, value: SettingLeaf): boolean {
  if (path === "cutting.goalOrder") return isGoalOrder(value);
  if (path === "stock.quantity") return value === "unlimited" || (typeof value === "number" && Number.isFinite(value));
  if (path === "stock.sheetCost" || path === "installation.rate") {
    return value === null || (typeof value === "number" && Number.isFinite(value));
  }
  if (path === "installation.enabled") return typeof value === "boolean";
  if (path === "cutting.mode") return value === "panel_saw" || value === "cnc" || value === "subcontract";
  if (path === "installation.method") {
    return value === "per_box" || value === "per_linear_ft" || value === "per_hour" || value === "flat";
  }
  const entry = REGISTRY_BY_KEY.get(path);
  if (entry) return matchesEntry(entry, value);
  return typeof value === "number" && Number.isFinite(value);
}

const REGISTRY_BY_KEY = new Map(SETTING_REGISTRY.map((entry) => [entry.key, entry]));

function matchesEntry(entry: SettingEntry, value: SettingLeaf): boolean {
  const nullable = entry.default === null;
  if (value === null) return nullable;
  switch (entry.type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "text":
      return typeof value === "string";
    case "bool":
      return typeof value === "boolean";
    case "choice":
      return (entry.options ?? []).some((option) => option.value === value);
    case "set":
      return (
        Array.isArray(value) &&
        new Set<unknown>(value).size === value.length &&
        value.every((item) => (entry.options ?? []).some((option) => option.value === item))
      );
    default:
      return false;
  }
}

function writePath(settings: Settings, path: SettingPath, value: SettingLeaf) {
  const [group, leaf] = path.split(".") as [keyof Settings, string];
  (settings[group] as Record<string, SettingLeaf>)[leaf] = value;
}

function cloneDefaults(defaults: Settings): Settings {
  return {
    stock: { ...defaults.stock },
    cutting: { ...defaults.cutting, goalOrder: [...defaults.cutting.goalOrder] },
    installation: { ...defaults.installation },
    labor: { ...defaults.labor },
    pricing: { ...defaults.pricing },
    band: { ...defaults.band },
    cams: { ...defaults.cams, types: [...defaults.cams.types] },
    buy: { ...defaults.buy },
    quote: { ...defaults.quote },
    units: { ...defaults.units },
    import: { ...defaults.import },
    ai: { ...defaults.ai },
    look: { ...defaults.look },
  };
}

/**
 * Precedence, lowest to highest: app defaults, global, client, project.
 * A lock on global blocks the client and the project. A lock on the client blocks the project.
 * Only stored overrides count. A missing key inherits the layer below it.
 */
export function resolveSettings(input: ResolveInput = {}): ResolvedSettings {
  const defaults = input.defaults ?? APP_DEFAULTS;
  const settings = cloneDefaults(defaults);
  const fields = {} as Record<SettingPath, ResolvedField>;
  const globalLocks = new Set(input.global?.locks ?? []);
  const clientLocks = new Set(input.client?.locks ?? []);

  for (const path of SETTING_PATHS) {
    const layers: Array<[SourceName, DeepPartial<Settings> | Settings | undefined]> = [
      ["default", defaults],
      ["global", input.global?.values],
      ["client", input.client?.values],
      ["project", input.project?.values],
    ];
    let value = readPath(defaults, path) as SettingLeaf;
    let source: SourceName = "default";
    for (const [name, layer] of layers) {
      if (name === "client" && globalLocks.has(path)) continue;
      if (name === "project" && (globalLocks.has(path) || clientLocks.has(path))) continue;
      const next = readPath(layer, path);
      if (next === undefined) continue;
      value = next;
      source = name;
    }
    if (Array.isArray(value)) value = [...value] as SettingLeaf;
    writePath(settings, path, value);
    const lockedAt = globalLocks.has(path) ? "global" : clientLocks.has(path) ? "client" : undefined;
    fields[path] = {
      value,
      source,
      locked: lockedAt !== undefined,
      ...(lockedAt ? { lockedAt } : {}),
    };
  }

  return { settings, fields };
}
