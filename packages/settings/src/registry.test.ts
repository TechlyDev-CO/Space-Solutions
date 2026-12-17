import { describe, expect, it } from "vitest";
import { APP_DEFAULTS } from "./defaults.js";
import { SETTING_REGISTRY, isMoneyEntry } from "./registry.js";
import { resolveSettings } from "./resolve.js";
import { SETTING_PATHS } from "./types.js";

describe("settings registry", () => {
  it("has every setting path and no extras", () => {
    const keys = SETTING_REGISTRY.map((e) => e.key).sort();
    expect(keys).toEqual([...SETTING_PATHS].sort());
  });

  it("has no duplicate keys", () => {
    expect(new Set(SETTING_REGISTRY.map((e) => e.key)).size).toBe(SETTING_REGISTRY.length);
  });

  it("resolves every key from its default", () => {
    const { fields } = resolveSettings();
    for (const entry of SETTING_REGISTRY) {
      expect(fields[entry.key].value).toEqual(entry.default);
      expect(fields[entry.key].source).toBe("default");
    }
  });

  it("matches APP_DEFAULTS", () => {
    for (const entry of SETTING_REGISTRY) {
      const [g, k] = entry.key.split(".") as [keyof typeof APP_DEFAULTS, string];
      expect((APP_DEFAULTS[g] as Record<string, unknown>)[k]).toEqual(entry.default);
    }
  });

  it("defaults every money key to null", () => {
    const money = SETTING_REGISTRY.filter(isMoneyEntry);
    expect(money.length).toBeGreaterThan(8);
    for (const entry of money) expect(entry.default).toBeNull();
  });

  it("keeps choice defaults among their options", () => {
    for (const entry of SETTING_REGISTRY.filter((e) => e.type === "choice")) {
      expect(entry.options?.map((o) => o.value)).toContain(entry.default);
    }
  });

  it("has a label and group for every entry", () => {
    for (const entry of SETTING_REGISTRY) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.group.length).toBeGreaterThan(0);
    }
  });

  it("applies overrides and locks to new keys, and rejects bad values", () => {
    const r = resolveSettings({
      global: { values: { labor: { ratePerHour: 60 } }, locks: ["labor.ratePerHour"] },
      project: { values: { labor: { ratePerHour: 10 }, units: { display: "mm" } } },
    });
    expect(r.settings.labor.ratePerHour).toBe(60);
    expect(r.fields["labor.ratePerHour"].locked).toBe(true);
    expect(r.settings.units.display).toBe("mm");
    const bad = resolveSettings({ project: { values: { units: { display: "cm" as never } } } });
    expect(bad.settings.units.display).toBe("in");
  });
});
