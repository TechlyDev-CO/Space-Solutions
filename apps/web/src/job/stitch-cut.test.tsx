import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { optimizeGroups } from "@cabinet-studio/cutlist";
import { APP_DEFAULTS } from "@cabinet-studio/settings";
import { sampleMaterials } from "./catalog";
import { SheetPlayer } from "../ui/SheetPlayer";
import { TypeTiles } from "../ui/TypeTiles";
import { CutStep } from "./CutStep";
import { PiecesStep } from "./PiecesStep";
import { SECTION_ART } from "./PieceArt";
import { emptyDetails } from "../book";

const settings = APP_DEFAULTS;

const parts = [
  { id: "a", label: "Side", lengthIn: 80, widthIn: 24, qty: 2, grain: false, bandLong: 1, bandShort: 0 },
  { id: "b", label: "Shelf", lengthIn: 30, widthIn: 23, qty: 4, grain: false, bandLong: 0, bandShort: 0 },
];

describe("stitch cut and pieces screens render", () => {
  const materials = sampleMaterials();
  const size = { id: "96x48", lengthIn: 96, widthIn: 48, trimIn: 0, cost: 50 };
  const group = optimizeGroups({
    kerfIn: 0.125,
    mode: "panel_saw",
    groups: [{ key: "melamine-34:white", label: "Melamine 3/4, White", grain: false, parts, sizes: [size] }],
  }).groups[0];
  const noop = () => {};

  it("shows metrics, Start cutting and exports for a plan", () => {
    const html = renderToStaticMarkup(
      createElement(CutStep, {
        groups: [group],
        chosen: { [group.key]: size },
        materials,
        details: emptyDetails(),
        settings,
        kerfLabel: "Shop setting",
        parts,
        onParts: noop,
        onDetails: noop,
        onUnits: noop,
      }),
    );
    expect(html).toContain("% yield");
    expect(html).toContain("Start cutting");
    expect(html).toContain('aria-label="Start cutting: open cut guide"');
    expect(html).toContain("Edge banding");
    expect(html).toContain("Grain lock: Off");
    expect(html).toContain(">DXF<");
    expect(html).toContain(">CSV<");
    expect(html).toContain("Cut queue");
  });

  it("draws no plan without pieces", () => {
    const html = renderToStaticMarkup(
      createElement(CutStep, { groups: [], chosen: {}, materials, details: emptyDetails(), settings, kerfLabel: "x", onDetails: noop, onUnits: noop }),
    );
    expect(html).toContain("Add pieces to see a cut list.");
    expect(html).not.toContain("Start cutting");
    expect(html).not.toContain("DXF");
  });

  it("lists pieces with previews, quantity steppers and edit", () => {
    const html = renderToStaticMarkup(
      createElement(PiecesStep, {
        importing: false,
        onImported: noop,
        parts,
        details: emptyDetails(),
        materials,
        settings,
        materialMap: {},
        expert: false,
        onParts: noop,
        onDetails: noop,
        onMap: noop,
        onAsk: noop,
        onUnits: noop,
        total: null,
        totalLabel: "So far",
      }),
    );
    expect(html).toContain("Increase quantity");
    expect(html).toContain("Length (in)");
    expect(html).toContain(">Remove<");
    expect(html).toContain(">Edit<");
    expect((html.match(/<svg/g) ?? []).length).toBeGreaterThan(8);
  });

  it("marks the chosen tile with a check", () => {
    const tiles = Object.entries(SECTION_ART).map(([id, art]) => ({ id, label: id, icon: null, art }));
    const html = renderToStaticMarkup(createElement(TypeTiles, { name: "t", legend: "Kind", tiles, value: "doors", onChange: noop }));
    expect(html.match(/m5 12 5 5 9-10/g)).toHaveLength(1);
  });

  it("plays a sheet", () => {
    const html = renderToStaticMarkup(
      createElement(SheetPlayer, { sheet: { ...group.result.sheets[0], trimIn: 0 }, kerf: 0.125, grain: true }),
    );
    expect(html).toContain("cuts ready");
    expect(html).toContain("Next cut");
  });
});
