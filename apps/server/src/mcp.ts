import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { COMMANDS, callCommand, commandTools } from "@cabinet-studio/shop";
import type { Material } from "@cabinet-studio/settings";
import { sessionFromShop } from "../../web/src/ask/session";
import { BackendError, type Backend } from "./backend";
import { grantForToken, resourceOf, type GrantInfo } from "./oauth";
import { HttpError, bearer, json, originOf, readJson, type Router } from "./http";

/**
 * The shop as an MCP server for Claude. Stateless: every call checks the bearer token, reads the shop as the person
 * who connected it, and answers. Reads run here on a copy of the shop. Changes are never made here: with shop:write
 * they wait in the app as proposals the person approves, and the app applies them through its own path.
 */

const commandSpec = (name: string) => COMMANDS.find((command) => command.name === name);

const INSTRUCTIONS =
  "Cabinet Studio is a cabinet shop's jobs, pieces and materials. Read with the list and get tools. " +
  "A change you ask for is not made right away: it waits in Cabinet Studio until the person approves it there.";

interface Snapshot {
  shop?: { id: number; name: string } | null;
  catalog?: { materials?: Material[] } | null;
  projects?: Array<{ id: number | string; name: string; customer: string; parts: never[] }>;
}

/** Same mapping as the app's chat tools: tool names allow no dots, and no command name has a double underscore. */
const toToolName = (name: string) => name.replaceAll(".", "__");
const fromToolName = (name: string) => name.replaceAll("__", ".");

function text(value: string, isError = false) {
  return { content: [{ type: "text" as const, text: value }], ...(isError ? { isError: true } : {}) };
}

async function shopSession(backend: Backend, grant: GrantInfo) {
  const snapshot = (await backend.rpc("mcp_snapshot", { p_user: grant.user, p_shop: grant.shop })) as Snapshot;
  const projects = (snapshot.projects ?? []).map((project) => ({ ...project, id: String(project.id) }));
  return sessionFromShop({
    projects,
    parts: Object.fromEntries(projects.map((project) => [project.id, project.parts ?? []])),
    materials: snapshot.catalog?.materials ?? [],
    settings: null,
    locks: [],
    files: [],
    openJobId: "",
  });
}

function summarize(name: string, args: Record<string, unknown>): string {
  const spec = commandSpec(name);
  const detail = Object.entries(args)
    .filter(([key, value]) => key !== "who" && key !== "text" && value !== undefined && value !== "")
    .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`)
    .join(", ");
  return `${spec?.description ?? name}${detail ? ` (${detail})` : ""}`.slice(0, 500);
}

export function buildMcpServer(backend: Backend, grant: GrantInfo, resource: string): Server {
  const server = new Server({ name: "cabinet-studio", version: "1.0.0" }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  const canWrite = grant.scope.split(" ").includes("shop:write");

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      {
        name: "shop__identity",
        description: "Check the server URL and shop ID of this connection before reading jobs or suggesting changes.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      ...commandTools().map((command) => {
        const spec = commandSpec(command.name);
        const reads = spec?.effect === "read";
        return {
          name: toToolName(command.name),
          description: reads
            ? command.description
            : `${command.description} ${canWrite ? "Waits for the person's approval in Cabinet Studio." : "This connection is read only."}`,
          inputSchema: command.inputSchema as { type: "object"; properties?: Record<string, object> },
          annotations: { readOnlyHint: reads, destructiveHint: !reads && spec?.effect !== "write" ? true : undefined },
        };
      }),
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === "shop__identity") {
      // The authenticated grant supplies the identity, never the caller's arguments.
      return text(JSON.stringify({ server: resource, shopId: String(grant.shop) }));
    }
    const name = fromToolName(request.params.name);
    const spec = commandSpec(name);
    if (!spec) return text(`Unknown tool ${request.params.name}.`, true);
    const args = { ...((request.params.arguments ?? {}) as Record<string, unknown>) };
    // Approval only comes from the person in the app, never from the tool call.
    delete args.approved;
    try {
      if (spec.effect === "read") {
        const session = await shopSession(backend, grant);
        const result = callCommand(session, name, args, "claude");
        return text(JSON.stringify(result.result), !result.ok);
      }
      if (!canWrite) return text("This connection is read only. Ask the person to reconnect with changes allowed.", true);
      const project = Number(args.jobId);
      const id = await backend.rpc("mcp_propose", {
        p_grant: grant.grant,
        p_project: Number.isSafeInteger(project) && project > 0 ? project : null,
        p_command: name,
        p_args: args,
        p_summary: summarize(name, args),
      });
      return text(
        JSON.stringify({
          waiting: true,
          proposal: id,
          note: "Sent to Cabinet Studio. Nothing changes until the person approves it there.",
        }),
      );
    } catch (error) {
      if (error instanceof BackendError && /not allowed/.test(error.message))
        return text("That isn't in a shop or job you can reach.", true);
      if (error instanceof BackendError && /too many waiting/.test(error.message))
        return text("50 changes are already waiting. Ask the person to review them in Cabinet Studio first.", true);
      throw error;
    }
  });
  return server;
}

export function addMcpRoutes(router: Router, backend: Backend): void {
  const handle = async (request: Request) => {
    const origin = originOf(request);
    const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
    const token = bearer(request);
    const grant = token ? await grantForToken(backend, token) : null;
    if (!grant) {
      const header = token ? `${challenge}, error="invalid_token"` : challenge;
      throw new HttpError(401, "Connect Cabinet Studio from Claude to use this.", { "www-authenticate": header });
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = buildMcpServer(backend, grant, resourceOf(origin));
    await server.connect(transport);
    const parsedBody = request.method === "POST" ? await readJson(request, 8_000_000) : undefined;
    const response = await transport.handleRequest(request, {
      parsedBody,
      authInfo: { token: token ?? "", clientId: grant.client, scopes: grant.scope.split(" "), resource: new URL(resourceOf(origin)) },
    });
    void server.close().catch(() => {});
    return response;
  };
  router.on("POST", "/mcp", handle);
  router.on("GET", "/mcp", () => json({ error: "This server doesn't stream. Send POST." }, 405, { allow: "POST" }));
  router.on("DELETE", "/mcp", () => json({ error: "There are no sessions to end." }, 405, { allow: "POST" }));
}
