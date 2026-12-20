import { jsonSchema, tool, type ToolSet } from "ai";
import { commandTools } from "@cabinet-studio/shop";

/**
 * Providers allow only letters, digits, _ and - in tool names, and our commands use dots (jobs.list).
 * A dot becomes a double underscore, which no command name contains.
 */
export function toToolName(name: string): string {
  return name.replaceAll(".", "__");
}

export function fromToolName(name: string): string {
  return name.replaceAll("__", ".");
}

/** The shop commands as model tools. None has execute: the chat adapter runs them through callCommand. */
export function shopTools(): ToolSet {
  return Object.fromEntries(
    commandTools().map((command) => [
      toToolName(command.name),
      tool({
        description: command.description,
        inputSchema: jsonSchema(command.inputSchema as Parameters<typeof jsonSchema>[0]),
      }),
    ]),
  );
}
