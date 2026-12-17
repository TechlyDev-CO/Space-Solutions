#!/usr/bin/env node
/**
 * Studio assistant for Claude. Speaks MCP over stdin.
 * Tools are the same commands the app calls. An agent is asked before a write.
 * Render and CAD commands are queued for the paired PC; they do not run here.
 */
import { register } from "node:module";

register("./ts-shop-loader.mjs", import.meta.url);
const { callCommand, commandTools, emptySession } = await import("../packages/shop/src/commands.ts");

const tools = commandTools();
let session = emptySession();

function reply(id, result) {
  const body = JSON.stringify({ jsonrpc: "2.0", id, result });
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

function handle(message) {
  const { id, method, params } = message;
  if (method === "initialize") {
    reply(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "cabinet-studio", version: "1" },
    });
    return;
  }
  if (method === "tools/list") {
    reply(id, { tools });
    return;
  }
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments ?? {};
    const who = typeof args.who === "string" ? args.who : "agent";
    const outcome = callCommand(session, name, args, who);
    session = outcome.session;
    reply(id, { content: [{ type: "text", text: JSON.stringify(outcome.pending ?? outcome.result) }] });
    return;
  }
  if (id !== undefined) reply(id, {});
}

let buffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    const header = buffer.slice(0, headerEnd).toString("utf8");
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) return;
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (buffer.length < start + length) return;
    const body = buffer.slice(start, start + length).toString("utf8");
    buffer = buffer.slice(start + length);
    handle(JSON.parse(body));
  }
});
