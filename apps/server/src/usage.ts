export type GatewayProvider = "anthropic" | "openai" | "openrouter" | "google";

function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function count(obj: unknown): number {
  return typeof obj === "number" ? obj : 0;
}

function sumInput(obj: Record<string, unknown>): number {
  let total = count(obj.input_tokens);
  if (typeof obj.cache_creation_input_tokens === "number") total += obj.cache_creation_input_tokens;
  if (typeof obj.cache_read_input_tokens === "number") total += obj.cache_read_input_tokens;
  return total;
}

function parseSSE(body: string): unknown[] {
  const events: unknown[] = [];
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed === "data: [DONE]") continue;
    if (trimmed.startsWith("data: ")) {
      const parsed = parseJsonSafe(trimmed.slice(6));
      if (parsed !== null) events.push(parsed);
    }
  }
  return events;
}

function lastWithUsage(events: unknown[], pick: (u: Record<string, unknown>) => { input: number; output: number }): { input: number; output: number } {
  let result = { input: 0, output: 0 };
  for (const ev of events) {
    if (isRecord(ev) && isRecord(ev.usage)) {
      result = pick(ev.usage as Record<string, unknown>);
    }
  }
  return result;
}

function anthropicUsage(body: string): { input: number; output: number } {
  const events = parseSSE(body);
  if (events.length > 0) {
    let input = 0;
    let output = 0;
    for (const ev of events) {
      if (isRecord(ev) && ev.type === "message_start" && isRecord(ev.message) && isRecord(ev.message.usage)) {
        input = sumInput(ev.message.usage as Record<string, unknown>);
      }
      // Anthropic puts the running output count in the event's own usage; older shapes nest it in delta.
      if (isRecord(ev) && ev.type === "message_delta") {
        const usage = isRecord(ev.usage) ? ev.usage : isRecord(ev.delta) && isRecord(ev.delta.usage) ? ev.delta.usage : null;
        if (usage) output = count((usage as Record<string, unknown>).output_tokens);
      }
    }
    return { input, output };
  }

  const parsed = parseJsonSafe(body);
  if (parsed !== null) {
    if (Array.isArray(parsed)) {
      return lastWithUsage(parsed, (u) => ({ input: sumInput(u), output: count(u.output_tokens) }));
    }
    if (isRecord(parsed) && isRecord(parsed.usage)) {
      const u = parsed.usage as Record<string, unknown>;
      return { input: sumInput(u), output: count(u.output_tokens) };
    }
  }

  return { input: 0, output: 0 };
}

function openaiUsage(body: string): { input: number; output: number } {
  const events = parseSSE(body);
  if (events.length > 0) {
    return lastWithUsage(events, (u) => ({
      input: count(u.prompt_tokens ?? u.input_tokens),
      output: count(u.completion_tokens ?? u.output_tokens),
    }));
  }

  const parsed = parseJsonSafe(body);
  if (parsed !== null) {
    if (Array.isArray(parsed)) {
      return lastWithUsage(parsed, (u) => ({
        input: count(u.prompt_tokens ?? u.input_tokens),
        output: count(u.completion_tokens ?? u.output_tokens),
      }));
    }
    if (isRecord(parsed) && isRecord(parsed.usage)) {
      const u = parsed.usage as Record<string, unknown>;
      return {
        input: count(u.prompt_tokens ?? u.input_tokens),
        output: count(u.completion_tokens ?? u.output_tokens),
      };
    }
  }

  return { input: 0, output: 0 };
}

function googleUsage(body: string): { input: number; output: number } {
  const events = parseSSE(body);
  if (events.length > 0) {
    let result = { input: 0, output: 0 };
    for (const ev of events) {
      if (isRecord(ev) && isRecord(ev.usageMetadata)) {
        const u = ev.usageMetadata as Record<string, unknown>;
        result = { input: count(u.promptTokenCount), output: count(u.candidatesTokenCount) };
      }
    }
    return result;
  }

  const parsed = parseJsonSafe(body);
  if (parsed !== null) {
    if (Array.isArray(parsed)) {
      let result = { input: 0, output: 0 };
      for (const item of parsed) {
        if (isRecord(item) && isRecord(item.usageMetadata)) {
          const u = item.usageMetadata as Record<string, unknown>;
          result = { input: count(u.promptTokenCount), output: count(u.candidatesTokenCount) };
        }
      }
      return result;
    }
    if (isRecord(parsed) && isRecord(parsed.usageMetadata)) {
      const u = parsed.usageMetadata as Record<string, unknown>;
      return { input: count(u.promptTokenCount), output: count(u.candidatesTokenCount) };
    }
  }

  return { input: 0, output: 0 };
}

export function usageFromBody(provider: GatewayProvider, body: string): { input: number; output: number } {
  switch (provider) {
    case "anthropic": return anthropicUsage(body);
    case "openai":
    case "openrouter": return openaiUsage(body);
    case "google": return googleUsage(body);
  }
}
