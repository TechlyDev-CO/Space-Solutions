import { z } from "zod";
import type { JobPart } from "@cabinet-studio/shop";

const partSchema = z.strictObject({
  label: z.string().min(1).max(80),
  qty: z.number().int().min(1).max(500),
  lengthIn: z.number().positive().max(120),
  widthIn: z.number().positive().max(120),
  grain: z.boolean(),
  bandLong: z.number().int().min(0).max(2),
  bandShort: z.number().int().min(0).max(2),
});

const handoffSchema = z.strictObject({
  parts: z.array(partSchema).min(0).max(300),
});

function partLine(p: JobPart): string {
  return `${p.label} | ${p.qty} | ${p.lengthIn} in | ${p.widthIn} in | grain ${p.grain ? "yes" : "no"} | band long ${p.bandLong} | band short ${p.bandShort}`;
}

export function claudePlanPrompt(job: { name: string }, parts: JobPart[]): string {
  const lines = parts.length ? parts.map(partLine).join("\n") : "There are no pieces yet.";

  return (
    `You are helping a cabinet shop with the job named "${job.name}".\n\n` +
    `Here are the current pieces:\n${lines}\n\n` +
    `The person will describe changes they want to make. ` +
    `When you understand what they want, end your reply with ONE fenced code block ` +
    `whose first line is exactly CS2 and whose next line is JSON ` +
    `{"parts":[{"label","qty","lengthIn","widthIn","grain","bandLong","bandShort"}]} ` +
    `holding the COMPLETE new piece list in inches. Include every piece, not just the changed ones. No other keys.`
  );
}

export function parseHandoff(
  text: string,
): { ok: true; parts: Omit<JobPart, "id">[] } | { ok: false; message: string } {
  const blockRe = /```[a-zA-Z0-9_+\-]*\s*\n([\s\S]*?)```/g;
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(text)) !== null) {
    const content = match[1];
    const allLines = content.split("\n");
    const cs2Idx = allLines.findIndex((line) => line.trim() === "CS2");
    if (cs2Idx >= 0) {
      const after = allLines.slice(cs2Idx + 1).join("\n").trim();
      blocks.push(after);
    }
  }

  if (blocks.length === 0) {
    return { ok: false, message: "No CS2 block found. Ask Claude to end with the CS2 block." };
  }

  const raw = blocks[blocks.length - 1];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: "The CS2 block isn't valid JSON." };
  }

  const result = handoffSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue.path.join(".");
    return {
      ok: false,
      message: `The CS2 block has a piece Cabinet Studio can't use: ${path} ${issue.message}`,
    };
  }

  return { ok: true, parts: result.data.parts };
}