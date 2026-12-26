export { APP_DEFAULTS } from "./defaults.js";
export { resolveSettings } from "./resolve.js";
export type { ResolveInput, ResolvedSettings } from "./resolve.js";
export {
  GOAL_KEYS,
  PIECE_TYPES,
  SETTING_PATHS,
  type CuttingMode,
  type GoalKey,
  type InstallationMethod,
  type PieceType,
  type DeepPartial,
  type ResolvedField,
  type SettingPath,
  type Settings,
  type SettingsLayer,
  type SourceName,
} from "./types.js";
export {
  SETTING_REGISTRY,
  isMoneyEntry,
  settingEntry,
  type SettingEntry,
  type SettingOption,
  type SettingType,
} from "./registry.js";
export {
  addSheetSize,
  legacyMelamine,
  missingPrices,
  priceKey,
  sheetPrice,
  validateMaterial,
  type Material,
  type MaterialColor,
  type MaterialKind,
  type MaterialSheet,
} from "./materials.js";
