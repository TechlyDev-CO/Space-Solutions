import { describe, expect, it } from "vitest";
import { importCabinetQuoteBackup } from "./backup.js";

describe("cabinet quote backup", () => {
  it("reads jobs and colors, and leaves a blank price empty", () => {
    const imported = importCabinetQuoteBackup({
      app: "cabinet-quote",
      version: 1,
      settings: {
        materials: [
          {
            name: "3/4 Melamine",
            variants: [
              { id: "white", name: "White", hex: "#fff", cost_sheet: 50 },
              { id: "grey", name: "Folkstone grey" },
            ],
          },
        ],
      },
      jobs: [
        {
          name: "Pantry",
          customer: "Demo customer",
          phone: "555",
          pieces: [
            { label: "shelf", l: 30, w: 14, qty: 4 },
            { name: "bad" },
          ],
        },
      ],
    });
    expect(imported.colors.map((color) => [color.name, color.price])).toEqual([
      ["White", 50],
      ["Folkstone grey", null],
    ]);
    expect(imported.jobs[0].parts).toEqual([
      { id: "backup-1", label: "shelf", lengthIn: 30, widthIn: 14, qty: 4, grain: false, bandLong: 0, bandShort: 0 },
    ]);
    expect(imported.errors[0]).toMatch(/bad/);
  });

  it("rejects a file that is not a backup", () => {
    expect(importCabinetQuoteBackup({ app: "other" }).errors[0]).toMatch(/not a Cabinet Quote/);
  });
});
