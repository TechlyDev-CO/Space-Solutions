import { describe, expect, it } from "vitest";
import { applyProposal, type ShopSnapshot } from "./session";

const shop: ShopSnapshot = {
  projects: [{ id: "41", name: "Kitchen", customer: "Lee" }],
  parts: { "41": [{ id: "p1", label: "Side", lengthIn: 30, widthIn: 24, qty: 2 } as ShopSnapshot["parts"][string][number]] },
  materials: [],
  settings: null,
  locks: [],
  files: [],
  openJobId: "41",
};

describe("applying a change Claude proposed", () => {
  it("runs the command and returns the writeback for the job", () => {
    const applied = applyProposal(shop, "pieces.add", { jobId: "41", label: "Shelf", lengthIn: 20, widthIn: 10, qty: 3, who: "x" });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.change.parts["41"]).toHaveLength(2);
    expect(applied.change.parts["41"][1]).toMatchObject({ label: "Shelf", qty: 3 });
  });

  it("explains a change that no longer fits the shop", () => {
    const applied = applyProposal(shop, "pieces.remove", { jobId: "99", partId: "p1" });
    expect(applied).toEqual({ ok: false, error: "That job was not found." });
  });
});
