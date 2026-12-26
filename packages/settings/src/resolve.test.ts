import { describe, expect, it } from "vitest";
import { APP_DEFAULTS } from "./defaults.js";
import { resolveSettings } from "./resolve.js";
import type { SettingsLayer } from "./types.js";

const globalKerf: SettingsLayer = { values: { stock: { kerfIn: 0.25 } } };
const clientKerf: SettingsLayer = { values: { stock: { kerfIn: 0.1875 } } };
const projectKerf: SettingsLayer = { values: { stock: { kerfIn: 0.15625 } } };

describe("resolveSettings", () => {
  it("uses app defaults when no layer is set", () => {
    const resolved = resolveSettings();
    expect(resolved.settings.stock.kerfIn).toBe(0.125);
    expect(resolved.settings.stock.sheetLengthIn).toBe(96);
    expect(resolved.settings.stock.sheetWidthIn).toBe(48);
    expect(resolved.settings.stock.sheetCost).toBeNull();
    expect(resolved.settings.stock.quantity).toBe("unlimited");
    expect(resolved.settings.cutting.mode).toBe("panel_saw");
    expect(resolved.settings.cutting.goalOrder).toEqual([
      "fewest_sheets",
      "cheapest_mix",
      "largest_offcut",
      "fewest_cuts",
    ]);
    expect(resolved.settings.installation.enabled).toBe(false);
    expect(resolved.fields["stock.kerfIn"]).toEqual({ value: 0.125, source: "default", locked: false });
  });

  it("lets global override a default, and a client override global, and a project override the client", () => {
    const resolved = resolveSettings({
      global: globalKerf,
      client: clientKerf,
      project: projectKerf,
    });
    expect(resolved.fields["stock.kerfIn"]).toMatchObject({ value: 0.15625, source: "project" });
    expect(resolved.fields["stock.sheetLengthIn"].source).toBe("default");
  });

  it("inherits when a layer omits the field", () => {
    const resolved = resolveSettings({
      global: globalKerf,
      client: { values: { installation: { enabled: true, rate: 75 } } },
      project: { values: { cutting: { mode: "cnc" } } },
    });
    expect(resolved.fields["stock.kerfIn"]).toMatchObject({ value: 0.25, source: "global" });
    expect(resolved.fields["installation.rate"]).toMatchObject({ value: 75, source: "client" });
    expect(resolved.fields["installation.enabled"]).toMatchObject({ value: true, source: "client" });
    expect(resolved.fields["cutting.mode"]).toMatchObject({ value: "cnc", source: "project" });
    expect(resolved.fields["installation.method"].source).toBe("default");
  });

  it("lets a client or project turn cams off for every piece type", () => {
    const global: SettingsLayer = { values: { cams: { types: ["horizontals", "fixed"], price: 0.4 } } };
    expect(resolveSettings().settings.cams).toEqual({ types: [], perPiece: 4, price: null });
    expect(resolveSettings({ global }).settings.cams).toEqual({ types: ["horizontals", "fixed"], perPiece: 4, price: 0.4 });
    const none = resolveSettings({ global, client: { values: { cams: { types: [] } } } });
    expect(none.fields["cams.types"]).toMatchObject({ value: [], source: "client" });
    expect(none.settings.cams.price).toBe(0.4);
    // A type that does not exist is not a rule.
    const wrong = { cams: { types: ["shelves"] } } as unknown as SettingsLayer["values"];
    expect(resolveSettings({ global, project: { values: wrong } }).fields["cams.types"].source).toBe("global");
    expect(APP_DEFAULTS.cams.types).toEqual([]);
  });

  it("keeps a global lock ahead of client and project values", () => {
    const resolved = resolveSettings({
      global: { values: { stock: { kerfIn: 0.125 } }, locks: ["stock.kerfIn"] },
      client: clientKerf,
      project: projectKerf,
    });
    expect(resolved.fields["stock.kerfIn"]).toEqual({
      value: 0.125,
      source: "global",
      locked: true,
      lockedAt: "global",
    });
  });

  it("lets a client lock block only the project", () => {
    const resolved = resolveSettings({
      global: globalKerf,
      client: { values: { stock: { kerfIn: 0.1875 } }, locks: ["stock.kerfIn"] },
      project: projectKerf,
    });
    expect(resolved.fields["stock.kerfIn"]).toMatchObject({
      value: 0.1875,
      source: "client",
      locked: true,
      lockedAt: "client",
    });
  });

  it("replaces goal order as a whole and ignores a list that drops a key", () => {
    const resolved = resolveSettings({
      global: {
        values: {
          cutting: { goalOrder: ["fewest_cuts", "fewest_sheets", "largest_offcut", "cheapest_mix"] },
        },
      },
      client: { values: { cutting: { goalOrder: ["fewest_sheets"] as never } } },
    });
    expect(resolved.settings.cutting.goalOrder[0]).toBe("fewest_cuts");
    expect(resolved.fields["cutting.goalOrder"].source).toBe("global");
  });

  it("ignores a sheet count that is not a number and keeps a blank price", () => {
    const resolved = resolveSettings({
      client: { values: { stock: { quantity: null as never, sheetCost: null } } },
    });
    expect(resolved.fields["stock.quantity"]).toMatchObject({ value: "unlimited", source: "default" });
    expect(resolved.fields["stock.sheetCost"]).toMatchObject({ value: null, source: "client" });
  });

  it("does not mutate the shipped defaults", () => {
    resolveSettings({ global: globalKerf });
    expect(APP_DEFAULTS.stock.kerfIn).toBe(0.125);
  });

  it("copies a goal order so a caller cannot rewrite the defaults or the layer", () => {
    const stored = ["fewest_cuts", "fewest_sheets", "largest_offcut", "cheapest_mix"] as const;
    const layer: SettingsLayer = { values: { cutting: { goalOrder: [...stored] } } };
    const resolved = resolveSettings({ global: layer });
    resolved.settings.cutting.goalOrder.reverse();
    (resolved.fields["cutting.goalOrder"].value as string[]).reverse();
    expect(layer.values.cutting?.goalOrder?.[0]).toBe("fewest_cuts");
    expect(APP_DEFAULTS.cutting.goalOrder[0]).toBe("fewest_sheets");

    const untouched = resolveSettings();
    untouched.settings.cutting.goalOrder.reverse();
    expect(APP_DEFAULTS.cutting.goalOrder[0]).toBe("fewest_sheets");
  });
});
