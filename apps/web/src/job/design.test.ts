import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModel } from "ai";
import type { Connection } from "../ai/types";
import { suggestLayout, checkRun } from "./design";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const connection: Connection = {
  provider: "anthropic",
  key: "test-key",
  model: "claude-opus-5-5",
  label: "test",
  remember: false,
};

const run = { width: 96, height: 30, depth: 24, roomDepth: 28, count: 3, shelves: 2, doors: false, thickness: 0.75 };
const brief = "Pantry for jars and small appliances";

describe("suggestLayout", () => {
  it("returns the run with suggested count/shelves/doors and explanation", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        text: JSON.stringify({ count: 4, shelves: 3, doors: true, explanation: "Four cabinets with doors for a clean look." }),
        content: [{ type: "text", text: JSON.stringify({ count: 4, shelves: 3, doors: true, explanation: "Four cabinets with doors for a clean look." }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage,
        warnings: [],
      }),
    });
    const result = await suggestLayout(connection, brief, run, () => model as unknown as LanguageModel);
    expect(result.run.count).toBe(4);
    expect(result.run.shelves).toBe(3);
    expect(result.run.doors).toBe(true);
    expect(result.explanation).toBe("Four cabinets with doors for a clean look.");
    expect(checkRun(result.run)).toBe("");
  });

  it("rejects out-of-range count 30 with the limits error", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        text: JSON.stringify({ count: 30, shelves: 2, doors: true, explanation: "Big layout" }),
        content: [{ type: "text", text: JSON.stringify({ count: 30, shelves: 2, doors: true, explanation: "Big layout" }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage,
        warnings: [],
      }),
    });
    await expect(suggestLayout(connection, brief, run, () => model as unknown as LanguageModel)).rejects.toThrow(
      "The AI suggested a layout outside the limits.",
    );
  });

  it("sends the brief in the user prompt", async () => {
    let sentPrompt = "";
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        sentPrompt = JSON.stringify(options.prompt);
        return {
          text: JSON.stringify({ count: 3, shelves: 1, doors: false, explanation: "Works." }),
          content: [{ type: "text", text: JSON.stringify({ count: 3, shelves: 1, doors: false, explanation: "Works." }) }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        };
      },
    });
    await suggestLayout(connection, brief, run, () => model as unknown as LanguageModel);
    expect(sentPrompt).toContain(brief);
  });
});
