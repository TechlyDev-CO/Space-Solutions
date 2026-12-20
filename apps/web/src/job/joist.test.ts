import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MaterialEstimate } from "@cabinet-studio/shop";
import { JoistHandoff } from "./JoistHandoff";
import { JOIST_URL, REFERENCE_MAX, cleanReference, copyToClipboard, joistLine, typedReference } from "./JoistLine";

function estimate(over: Partial<MaterialEstimate> = {}): MaterialEstimate {
  return {
    lines: [
      { id: "materials", label: "Sheet goods", amount: 812.34, source: "secret supplier price" },
      { id: "markup", label: "Markup", amount: 400, source: "30%" },
      { id: "tax", label: "Sales tax", amount: 80.5, source: "8%" },
    ],
    missing: [],
    complete: true,
    total: 1234.5,
    partialTotal: 1234.5,
    partialTotalLabel: "Total so far",
    makeCost: 700,
    buyCost: 900,
    cheaper: "make",
    cost: 777.77,
    sell: 1100,
    ...over,
  };
}

const render = (e: MaterialEstimate, name = "Kitchen", reference = "") =>
  renderToStaticMarkup(createElement(JoistHandoff, { projectName: name, estimate: e, reference, onReference: () => {} }));

describe("joistLine", () => {
  it("builds one line from the finalized total with quantity 1", () => {
    const line = joistLine("Kitchen", estimate())!;
    expect(line.rate).toBe("1234.50");
    expect(line.quantity).toBe("1");
    expect(line.name).toBe("Custom cabinetry: Kitchen");
    expect(line.description).toBe("Custom cabinetry for Kitchen. Total as quoted, sales tax included.");
    expect(line.taxIncluded).toBe(true);
  });

  it("never exposes a partial total, even when a partial sum exists", () => {
    const partial = estimate({
      total: null,
      complete: false,
      partialTotal: 999,
      missing: [{ what: "Sheet price", where: "Materials" }],
    });
    expect(joistLine("Kitchen", partial)).toBeNull();
    expect(render(partial)).not.toContain("999");
  });

  it("is withheld when complete is false or anything is missing, even with a total", () => {
    expect(joistLine("K", estimate({ complete: false }))).toBeNull();
    expect(joistLine("K", estimate({ missing: [{ what: "x", where: "y" }] }))).toBeNull();
  });

  it("rejects zero, negative and non-finite totals", () => {
    for (const total of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(joistLine("K", estimate({ total }))).toBeNull();
  });

  it("omits the tax phrase when no tax is charged", () => {
    const line = joistLine("K", estimate({ lines: [{ id: "tax", label: "Sales tax", amount: 0, source: "" }] }))!;
    expect(line.taxIncluded).toBe(false);
    expect(line.description).toBe("Custom cabinetry for K. Total as quoted.");
  });

  it("formats cents without float noise or separators", () => {
    expect(joistLine("K", estimate({ total: 1000 }))!.rate).toBe("1000.00");
    expect(joistLine("K", estimate({ total: 1234567.89 }))!.rate).toBe("1234567.89");
    expect(joistLine("K", estimate({ total: 0.1 + 0.2 + 100 }))!.rate).toBe("100.30");
  });

  it("cleans the project name and handles an empty one", () => {
    expect(joistLine("  Smith \n\t kitchen\u0000 ", estimate())!.name).toBe("Custom cabinetry: Smith kitchen");
    const blank = joistLine("   ", estimate())!;
    expect(blank.name).toBe("Custom cabinetry");
    expect(blank.description).toMatch(/^Custom cabinetry\. /);
  });

  it("keeps internal costs and breakdown out of every field", () => {
    const line = JSON.stringify(joistLine("Kitchen", estimate()));
    for (const secret of ["812", "777", "700", "900", "400", "secret", "Markup", "Sheet goods", "1100"]) {
      expect(line).not.toContain(secret);
    }
  });
});

describe("reference", () => {
  it("strips control characters and caps length while typing, keeping inner spaces", () => {
    expect(typedReference("EST\n 12\u0000")).toBe("EST 12");
    expect(typedReference("x".repeat(100))).toHaveLength(REFERENCE_MAX);
    expect(typedReference("A ")).toBe("A ");
  });

  it("trims and drops a leading # on commit", () => {
    expect(cleanReference("  #1042  ")).toBe("1042");
    expect(cleanReference("##  EST  7 ")).toBe("EST 7");
    expect(cleanReference("   ")).toBe("");
  });
});

describe("copyToClipboard", () => {
  it("reports success when the clipboard accepts the text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyToClipboard("1234.50", { writeText })).toBe(true);
    expect(writeText).toHaveBeenCalledWith("1234.50");
  });

  it("reports failure when the clipboard rejects, so the UI can select the text", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    expect(await copyToClipboard("x", { writeText })).toBe(false);
  });

  it("reports failure when there is no clipboard", async () => {
    expect(await copyToClipboard("x", undefined)).toBe(false);
    expect(await copyToClipboard("x", {})).toBe(false);
  });
});

describe("JoistHandoff", () => {
  it("shows the fields, the Joist link and no automated-sync claim", () => {
    const html = render(estimate(), "Kitchen", "1042");
    expect(html).toContain(`href="${JOIST_URL}"`);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("1234.50");
    expect(html).toContain("Custom cabinetry: Kitchen");
    expect(html).toContain('value="1042"');
    expect(html).toContain("won’t sync automatically");
    expect(html).toContain("leave tax off");
    expect(html).not.toMatch(/\b(synced|sync to|syncs|export|csv)\b/i);
  });

  it("explains instead of showing a line while the price is not final", () => {
    const html = render(estimate({ total: null, complete: false, missing: [{ what: "a", where: "b" }] }));
    expect(html).toContain("isn&#x27;t final yet");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("readOnly");
    expect(html).toContain(`href="${JOIST_URL}"`);
  });

  it("escapes a hostile project name", () => {
    const html = render(estimate(), '<img src=x onerror=alert(1)>');
    expect(html).not.toContain("<img");
  });
});
