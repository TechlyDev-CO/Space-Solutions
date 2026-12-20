import { describe, expect, it } from "vitest";
import { MockLanguageModelV4, convertArrayToReadableStream } from "ai/test";
import type { ThreadMessage } from "@assistant-ui/react";
import { createShopAdapter, toModelMessages, type PendingChange } from "./adapter";
import { fromToolName, shopTools, toToolName } from "./tools";
import type { ShopSnapshot, ShopWriteback } from "../ask/session";
import type { Connection } from "./types";

const connection: Connection = { provider: "anthropic", key: "test", model: "claude-opus-5-5", label: "test", remember: false };

const shop: ShopSnapshot = {
  projects: [{ id: "job-1", name: "Kitchen", customer: "Sample customer" }],
  parts: { "job-1": [] },
  materials: [],
  settings: null,
  locks: [],
  files: [],
  openJobId: "job-1",
};

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

type Call = { toolCallId: string; toolName: string; input: Record<string, unknown> };

function turn(text: string, calls: Call[] = []) {
  return [
    { type: "stream-start", warnings: [] },
    ...(text
      ? [
          { type: "text-start", id: "t" },
          ...text.split(" ").map((word, index) => ({ type: "text-delta", id: "t", delta: index ? ` ${word}` : word })),
          { type: "text-end", id: "t" },
        ]
      : []),
    ...calls.map((call) => ({ type: "tool-call", toolCallId: call.toolCallId, toolName: toToolName(call.toolName), input: JSON.stringify(call.input) })),
    { type: "finish", usage, finishReason: { unified: calls.length ? "tool-calls" : "stop", raw: undefined } },
  ];
}

function scripted(turns: ReturnType<typeof turn>[]) {
  const prompts: unknown[] = [];
  let index = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompts.push(options.prompt);
      const parts = turns[Math.min(index, turns.length - 1)];
      index += 1;
      return { stream: convertArrayToReadableStream(parts as never[]) };
    },
  });
  return { model, prompts, calls: () => index };
}

function userMessage(text: string): ThreadMessage {
  return {
    id: `u-${text}`,
    role: "user",
    createdAt: new Date(0),
    content: [{ type: "text", text }],
    attachments: [],
    metadata: { custom: {} },
  } as unknown as ThreadMessage;
}

function setup(turns: ReturnType<typeof turn>[]) {
  const script = scripted(turns);
  const writes: ShopWriteback[] = [];
  const pendings: Array<PendingChange | null> = [];
  const adapter = createShopAdapter({
    getConnection: () => connection,
    getShop: () => shop,
    getMaterials: () => [],
    onWrite: (change) => writes.push(change),
    onPending: (pending) => pendings.push(pending),
    modelFor: () => script.model,
  });
  return { adapter, writes, pendings, script };
}

async function runAll(adapter: ReturnType<typeof createShopAdapter>, messages: ThreadMessage[], signal = new AbortController().signal) {
  const results = [];
  const run = adapter.run({ messages, abortSignal: signal, runConfig: {}, context: {}, unstable_getMessage: () => messages[0] } as never) as AsyncGenerator<{ content?: readonly any[]; status?: unknown }>;
  for await (const result of run) results.push(result);
  return results;
}

describe("tool names", () => {
  it("round-trips and fits provider rules", () => {
    expect(fromToolName(toToolName("jobs.list"))).toBe("jobs.list");
    for (const name of Object.keys(shopTools())) expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });
});

describe("chat adapter", () => {
  it("a read runs and the answer streams", async () => {
    const { adapter, script } = setup([
      turn("Let me look.", [{ toolCallId: "c1", toolName: "jobs.list", input: {} }]),
      turn("You have one job, Kitchen."),
    ]);
    const results = await runAll(adapter, [userMessage("What jobs do I have?")]);
    const last = results.at(-1)!;
    expect(script.calls()).toBe(2);
    const tool = last.content!.find((part) => part.type === "tool-call");
    expect(tool.toolName).toBe("jobs.list");
    expect(JSON.stringify(tool.result)).toContain("Kitchen");
    expect(last.content!.at(-1).text).toBe("You have one job, Kitchen.");
    expect(last.status).toEqual({ type: "complete", reason: "stop" });
    expect(results.length).toBeGreaterThan(3);
  });

  it("a write waits for approval and calls onPending", async () => {
    const { adapter, pendings, writes, script } = setup([
      turn("Adding it.", [{ toolCallId: "c1", toolName: "pieces.add", input: { jobId: "job-1", label: "Shelf", lengthIn: 36, widthIn: 14, qty: 6 } }]),
    ]);
    const last = (await runAll(adapter, [userMessage("Add 6 shelves")])).at(-1)!;
    expect(script.calls()).toBe(1);
    expect(pendings[0]).toMatchObject({ name: "pieces.add", toolCallId: "c1" });
    expect(writes).toHaveLength(0);
    expect(last.content!.find((part) => part.type === "tool-call").result).toBe("Waiting for the person to approve this.");
  });

  it("a read and two writes in one turn: the read runs, the first write waits, the second is not run", async () => {
    const { adapter, pendings } = setup([
      turn("", [
        { toolCallId: "r", toolName: "jobs.list", input: {} },
        { toolCallId: "w1", toolName: "pieces.add", input: { jobId: "job-1", label: "A", lengthIn: 10, widthIn: 10, qty: 1 } },
        { toolCallId: "w2", toolName: "pieces.add", input: { jobId: "job-1", label: "B", lengthIn: 10, widthIn: 10, qty: 1 } },
      ]),
    ]);
    const last = (await runAll(adapter, [userMessage("go")])).at(-1)!;
    const calls = last.content!.filter((part) => part.type === "tool-call");
    expect(JSON.stringify(calls[0].result)).toContain("Kitchen");
    expect(calls[1].result).toBe("Waiting for the person to approve this.");
    expect(calls[2].result).toBe("Not run. Waiting on an earlier approval.");
    expect(pendings.filter(Boolean)).toHaveLength(1);
  });

  it("ignores approved:true sent by the model", async () => {
    const { adapter, pendings, writes } = setup([
      turn("", [{ toolCallId: "c1", toolName: "pieces.add", input: { jobId: "job-1", label: "Shelf", lengthIn: 36, widthIn: 14, qty: 1, approved: true, who: "you" } }]),
    ]);
    await runAll(adapter, [userMessage("Add a shelf")]);
    expect(pendings[0]?.args).not.toHaveProperty("approved");
    expect(pendings[0]?.args).not.toHaveProperty("who");
    expect(writes).toHaveLength(0);
  });

  it("approve saves through onWrite once and tells the model the result", async () => {
    const { adapter, writes } = setup([
      turn("", [{ toolCallId: "c1", toolName: "pieces.add", input: { jobId: "job-1", label: "Shelf", lengthIn: 36, widthIn: 14, qty: 6 } }]),
    ]);
    await runAll(adapter, [userMessage("Add 6 shelves")]);
    const decision = adapter.decide(true)!;
    expect(decision.shown).toBe("Approved pieces.add.");
    expect(decision.forModel).toMatch(/^The person approved pieces\.add\. Result: /);
    expect(writes).toHaveLength(1);
    expect(writes[0].parts["job-1"]).toHaveLength(1);
    expect(writes[0].parts["job-1"][0]).toMatchObject({ label: "Shelf", qty: 6 });
    expect(adapter.decide(true)).toBeNull();
  });

  it("decline tells the model and saves nothing", async () => {
    const { adapter, writes } = setup([
      turn("", [{ toolCallId: "c1", toolName: "pieces.add", input: { jobId: "job-1", label: "Shelf", lengthIn: 36, widthIn: 14, qty: 1 } }]),
    ]);
    await runAll(adapter, [userMessage("Add a shelf")]);
    expect(adapter.decide(false)).toEqual({ shown: "Not now: pieces.add.", forModel: "The person declined pieces.add." });
    expect(writes).toHaveLength(0);
  });

  it("the model reads the decision text in place of the short note", () => {
    const decisions = new Map([["Approved pieces.add.", ["The person approved pieces.add. Result: {}"]]]);
    const messages = toModelMessages([userMessage("Approved pieces.add.")], decisions);
    expect(messages).toEqual([{ role: "user", content: "The person approved pieces.add. Result: {}" }]);
  });

  it("splits a multi-round assistant message into steps with tool results", () => {
    const assistant = {
      id: "a",
      role: "assistant",
      createdAt: new Date(0),
      status: { type: "complete", reason: "stop" },
      metadata: { unstable_state: null, unstable_annotations: [], unstable_data: [], steps: [], custom: {} },
      content: [
        { type: "text", text: "Looking." },
        { type: "tool-call", toolCallId: "c1", toolName: "jobs.list", args: {}, argsText: "{}", result: { jobs: [] } },
        { type: "text", text: "None." },
      ],
    } as unknown as ThreadMessage;
    const messages = toModelMessages([userMessage("hi"), assistant]);
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(JSON.stringify(messages[1])).toContain("jobs__list");
  });

  it("stops when aborted", async () => {
    const { adapter } = setup([turn("one two three four five six")]);
    const control = new AbortController();
    control.abort();
    await expect(runAll(adapter, [userMessage("hi")], control.signal)).rejects.toThrow();
  });

  it("asks to connect when there is no connection", async () => {
    const adapter = createShopAdapter({
      getConnection: () => null,
      getShop: () => shop,
      getMaterials: () => [],
      onWrite: () => {},
      onPending: () => {},
    });
    await expect(runAll(adapter, [userMessage("hi")])).rejects.toThrow("Connect your AI first.");
  });
});
