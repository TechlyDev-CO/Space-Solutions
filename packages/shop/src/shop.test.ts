import { describe, expect, it } from "vitest";
import { decide, propose } from "./assistant.js";
import { customerQuote, edgeBandInches, estimateJob } from "./estimate.js";
import { layoutCsv, partLabels, shopReportPdf, textPdf } from "./output.js";
import { parseParts, parseShorthand, synthParts } from "./parts.js";

const quiet = {
  enabled: false,
  method: "per_box" as const,
  rate: null,
};

describe("import", () => {
  it("maps a cabinet CSV into parts", () => {
    const parsed = parseParts("part,length,width,qty,grain,band long\nSide,80,24,2,yes,1\n");
    expect(parsed.errors).toEqual([]);
    expect(parsed.parts).toEqual([
      {
        id: "row-2",
        label: "Side",
        lengthIn: 80,
        widthIn: 24,
        qty: 2,
        grain: true,
        bandLong: 1,
        bandShort: 0,
      },
    ]);
  });

  it("keeps the synthetic benchmark named", () => {
    expect(synthParts().map((part) => part.qty)).toEqual([2, 4, 6]);
  });

  it("reads a typed piece", () => {
    expect(parseShorthand("6 shelves 14 x 36")).toEqual({ label: "shelves", qty: 6, lengthIn: 14, widthIn: 36 });
    expect(parseShorthand("rail 18 x 12")).toEqual({ label: "rail", qty: 1, lengthIn: 18, widthIn: 12 });
    expect(parseShorthand("no size")).toEqual({ error: "Use a size, for example 6 shelves 14 x 36." });
  });
});

describe("estimate", () => {
  it("reconciles a one-sheet job to the cent", () => {
    const result = estimateJob({
      parts: [],
      sheetCount: 1,
      cutLengthIn: 96,
      sheetCostUsd: 50,
      installation: { enabled: true, method: "per_box", rate: 75 },
      boxes: 2,
      linearFt: 0,
      hours: 0,
      buyPerSheetUsd: null,
      buyTypedUsd: null,
    });
    expect(result.materialCents).toBe(5000);
    expect(result.cuttingCents).toBe(96);
    expect(result.makeSellCents).toBe(9144);
    expect(result.installationCents).toBe(15000);
    expect(result.customerCents).toBe(24144);
    expect(result.cheaper).toBe("make");
  });

  it("marks the cheaper of make and buy", () => {
    const result = estimateJob({
      parts: [],
      sheetCount: 1,
      cutLengthIn: 96,
      sheetCostUsd: 50,
      installation: quiet,
      boxes: 0,
      linearFt: 0,
      hours: 0,
      buyPerSheetUsd: 20,
      buyTypedUsd: null,
    });
    expect(result.buySellCents).toBe(3000);
    expect(result.cheaper).toBe("buy");
    expect(result.customerCents).toBe(3000);
  });

  it("charges edge band from the sample rule", () => {
    const parts = [
      { id: "a", label: "end", lengthIn: 12, widthIn: 12, qty: 1, grain: false, bandLong: 2, bandShort: 0 },
    ];
    expect(edgeBandInches(parts)).toBe(32);
    const result = estimateJob({
      parts,
      sheetCount: 1,
      cutLengthIn: 0,
      sheetCostUsd: 50,
      installation: quiet,
      boxes: 0,
      linearFt: 0,
      hours: 0,
      buyPerSheetUsd: null,
      buyTypedUsd: null,
    });
    expect(result.edgeCents).toBe(73);
  });

  it("leaves the sell price unset when the sheet price is blank", () => {
    const result = estimateJob({
      parts: [],
      sheetCount: 1,
      cutLengthIn: 0,
      sheetCostUsd: null,
      installation: quiet,
      boxes: 0,
      linearFt: 0,
      hours: 0,
      buyPerSheetUsd: null,
      buyTypedUsd: null,
    });
    expect(result.customerCents).toBeNull();
    expect(result.notes[0]).toBe("PRICE NEEDED for the sheet.");
  });

  it("sends the customer only sell lines", () => {
    const result = estimateJob({
      parts: [],
      sheetCount: 1,
      cutLengthIn: 96,
      sheetCostUsd: 50,
      installation: { enabled: true, method: "flat", rate: 50 },
      boxes: 0,
      linearFt: 0,
      hours: 0,
      buyPerSheetUsd: null,
      buyTypedUsd: null,
    });
    const quote = customerQuote("Kitchen", result);
    expect(quote.lines.map((line) => line.label)).toEqual(["Cabinets", "Installation"]);
    expect(JSON.stringify(quote)).not.toContain("material");
    expect(quote.totalCents).toBe(result.customerCents);
  });
});

describe("cut output", () => {
  const sheets = [
    {
      index: 1,
      placements: [
        { label: "side, left", xIn: 0, yIn: 0, lengthIn: 80, widthIn: 24, rotated: false },
      ],
    },
  ];

  it("prints a label and a CSV row", () => {
    expect(partLabels(sheets)[0]).toContain("sheet 1");
    expect(layoutCsv(sheets)).toContain('"side, left"');
  });

  it("writes a PDF the customer can open", () => {
    const text = textPdf("Kitchen quote", ["Cabinets $102.60", "Total $252.60"]);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Kitchen quote");
    expect(text).toContain("%%EOF");
  });

  it("writes a shop report with costs and a blank price left empty", () => {
    const text = shopReportPdf({
      title: "Kitchen shop report",
      lines: [{ label: "Sheets", amount: null, source: "catalog" }],
      makeCost: 40,
      buyCost: null,
      cheaper: null,
      cost: null,
      sell: 80,
      partialTotalLabel: "So far $80.00",
    });
    expect(text).toContain("Shop copy");
    expect(text).toContain("Make: $40.00");
    expect(text).toContain("Price needed");
    expect(text).toContain("Sheets: Price needed \\227 catalog");
    expect(text).not.toContain("$0.00");
  });
});

describe("assistant", () => {
  it("does nothing until the proposal is approved", () => {
    const pending = propose("optimize", "Cut 12 parts");
    expect(pending.status).toBe("pending");
    expect(decide(pending, false).status).toBe("declined");
    expect(decide(pending, true).status).toBe("approved");
  });
});

it("writes byte-accurate PDF offsets for international names and lead times", () => {
  const pdf = textPdf("José (café)", ["Lead time: 3–4 weeks"]);
  expect(pdf).toContain("/WinAnsiEncoding");
  expect(pdf).toContain("Jos\\351");
  expect(pdf).toContain("3\\2264 weeks");
  expect(new TextEncoder().encode(pdf).length).toBe(pdf.length);
  const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
  expect(pdf.slice(xref, xref + 4)).toBe("xref");
  const stream = pdf.match(/\/Length (\d+) >>\nstream\n(.*)\nendstream/)!;
  expect(Number(stream[1])).toBe(new TextEncoder().encode(stream[2]).length);
  for (const [i, match] of [...pdf.matchAll(/^(\d{10}) 00000 n /gm)].entries()) {
    expect(pdf.slice(Number(match[1]))).toMatch(new RegExp("^" + (i + 1) + " 0 obj"));
  }
});

it("wraps wide lead times and paginates long cut lists", () => {
  const pdf = textPdf("Quote", ["Lead time: " + "W".repeat(70), ...Array(43).fill("Shelf"), "Last label"]);
  expect(pdf).toContain("/Count 2");
  expect(pdf).toContain("W".repeat(41) + ") Tj T* (" + "W".repeat(29));
  expect(pdf.split("endstream")[1]).toContain("Last label");
});
