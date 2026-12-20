import { describe, it, expect } from "vitest";
import { claudePlanPrompt, parseHandoff } from "./handoff";
import type { JobPart } from "@cabinet-studio/shop";

function part(label: string, overrides?: Partial<JobPart>): JobPart {
  return { id: "test", label, qty: 1, lengthIn: 36, widthIn: 14, grain: false, bandLong: 0, bandShort: 0, ...overrides };
}

describe("claudePlanPrompt", () => {
  it("includes each part line and the job name", () => {
    const parts = [
      part("shelf", { qty: 4, lengthIn: 36, widthIn: 14, grain: false, bandLong: 1, bandShort: 0 }),
      part("rail", { qty: 6, lengthIn: 18, widthIn: 12, grain: true, bandLong: 0, bandShort: 2 }),
    ];
    const prompt = claudePlanPrompt({ name: "Test Job" }, parts);

    expect(prompt).toContain("Test Job");
    expect(prompt).toContain("shelf");
    expect(prompt).toContain("4");
    expect(prompt).toContain("36 in");
    expect(prompt).toContain("14 in");
    expect(prompt).toContain("grain no");
    expect(prompt).toContain("band long 1");
    expect(prompt).toContain("band short 0");
    expect(prompt).toContain("rail");
    expect(prompt).toContain("grain yes");
    expect(prompt).toContain("band short 2");
    expect(prompt).toContain("CS2");
  });

  it("keeps the instructions when there are no parts", () => {
    const prompt = claudePlanPrompt({ name: "Empty" }, []);
    expect(prompt).toContain("There are no pieces yet.");
    expect(prompt).toContain("CS2");
    expect(prompt).toContain('"Empty"');
  });
});

describe("parseHandoff", () => {
  it("parses a block surrounded by chat text", () => {
    const text = [
      "Here is the updated list.",
      "```",
      "CS2",
      '{"parts":[{"label":"shelf","qty":4,"lengthIn":36,"widthIn":14,"grain":false,"bandLong":1,"bandShort":0}]}',
      "```",
      "Let me know if that works.",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parts).toHaveLength(1);
      expect(result.parts[0]).toEqual({
        label: "shelf",
        qty: 4,
        lengthIn: 36,
        widthIn: 14,
        grain: false,
        bandLong: 1,
        bandShort: 0,
      });
    }
  });

  it("the last block wins when multiple are present", () => {
    const text = [
      "First attempt:",
      "```",
      "CS2",
      '{"parts":[{"label":"old","qty":1,"lengthIn":10,"widthIn":10,"grain":false,"bandLong":0,"bandShort":0}]}',
      "```",
      "Actually, here is the correct version:",
      "```",
      "CS2",
      '{"parts":[{"label":"new","qty":2,"lengthIn":20,"widthIn":20,"grain":true,"bandLong":1,"bandShort":1}]}',
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parts).toHaveLength(1);
      expect(result.parts[0].label).toBe("new");
      expect(result.parts[0].qty).toBe(2);
    }
  });

  it("returns no-block message when no CS2 block exists", () => {
    const result = parseHandoff("Here is some text without a code block.");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe("No CS2 block found. Ask Claude to end with the CS2 block.");
    }
  });

  it("rejects invalid JSON", () => {
    const text = [
      "```",
      "CS2",
      "not json at all",
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe("The CS2 block isn't valid JSON.");
    }
  });

  it("rejects an unknown key", () => {
    const text = [
      "```",
      "CS2",
      '{"parts":[{"label":"bad","qty":1,"lengthIn":10,"widthIn":10,"grain":false,"bandLong":0,"bandShort":0,"extra":"nope"}]}',
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("Cabinet Studio can't use");
    }
  });

  it("rejects qty 0", () => {
    const text = [
      "```",
      "CS2",
      '{"parts":[{"label":"shelf","qty":0,"lengthIn":36,"widthIn":14,"grain":false,"bandLong":0,"bandShort":0}]}',
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("Cabinet Studio can't use");
    }
  });

  it("rejects bandLong 3", () => {
    const text = [
      "```",
      "CS2",
      '{"parts":[{"label":"shelf","qty":1,"lengthIn":36,"widthIn":14,"grain":false,"bandLong":3,"bandShort":0}]}',
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("Cabinet Studio can't use");
    }
  });

  it("rejects 301 parts", () => {
    const many = Array.from({ length: 301 }, (_, i) => ({
      label: `p${i}`,
      qty: 1,
      lengthIn: 10,
      widthIn: 10,
      grain: false,
      bandLong: 0,
      bandShort: 0,
    }));
    const text = ["```", "CS2", JSON.stringify({ parts: many }), "```"].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("Cabinet Studio can't use");
    }
  });

  it("rejects a __proto__ key in raw JSON", () => {
    const text = [
      "```",
      "CS2",
      '{"__proto__":{"x":1},"parts":[{"label":"shelf","qty":1,"lengthIn":36,"widthIn":14,"grain":false,"bandLong":0,"bandShort":0}]}',
      "```",
    ].join("\n");

    const result = parseHandoff(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/^The CS2 block has a piece Cabinet Studio can't use/);
    }
  });

  it("accepts a label that mentions a constructor", () => {
    const text = ["```", "CS2", '{"parts":[{"label":"Constructor shelf","qty":1,"lengthIn":36,"widthIn":14,"grain":false,"bandLong":0,"bandShort":0}]}', "```"].join("\n");
    expect(parseHandoff(text).ok).toBe(true);
  });
});