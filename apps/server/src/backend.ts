import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

/** A database refusal. `message` is the exception text from the SQL function, such as "not allowed". */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly code = "",
  ) {
    super(message);
  }
}

export type Row = Record<string, unknown>;

/**
 * What the routes need from the shop backend. The server reaches it two ways: as the person, with the bearer JWT the
 * browser sent (row-level security applies), and as service_role, for the ai_* and mcp_* functions that take the
 * person's id and apply the same rules themselves.
 */
export interface Backend {
  /** The person behind a bearer JWT, as the data plane sees it. Null when the token is refused. */
  whoami(jwt: string): Promise<string | null>;
  /** A function call as the person. */
  userRpc(jwt: string, name: string, args?: Row): Promise<unknown>;
  /** A function call as service_role. */
  rpc(name: string, args?: Row): Promise<unknown>;
  /** service_role table access, for the OAuth state tables only. */
  insert(table: string, row: Row): Promise<void>;
  select(table: string, columns: string, match: Row): Promise<Row[]>;
  /** Updates rows matching `match` whose `nullColumns` are still null, and returns them. Atomic per row. */
  claim(table: string, patch: Row, match: Row, nullColumns: string[]): Promise<Row[]>;
}

type Client = ReturnType<typeof createClient>;

function failed(error: { message?: string; code?: string } | null): never {
  throw new BackendError(error?.message ?? "The shop backend did not answer.", error?.code ?? "");
}

export function createBackend(url: string, publishableKey: string): Backend {
  if (!url || !publishableKey) {
    const missing = () => {
      throw new BackendError("This server has no shop backend configured.");
    };
    return { whoami: missing, userRpc: missing, rpc: missing, insert: missing, select: missing, claim: missing };
  }
  let service: Client | null = null;
  const admin = () => (service ??= createClient(url, { awsCredentialsProvider: fromNodeProviderChain() }));
  const asUser = (jwt: string) => createClient(url, publishableKey, { webTokenProvider: () => jwt });

  return {
    async whoami(jwt) {
      const { data, error } = await asUser(jwt).rpc("ai_whoami");
      if (error) return null;
      return typeof data === "string" && data ? data : null;
    },
    async userRpc(jwt, name, args = {}) {
      const { data, error } = await asUser(jwt).rpc(name, args);
      if (error) failed(error);
      return data;
    },
    async rpc(name, args = {}) {
      const { data, error } = await admin().rpc(name, args);
      if (error) failed(error);
      return data;
    },
    async insert(table, row) {
      const { error } = await admin().from(table).insert(row);
      if (error) failed(error);
    },
    async select(table, columns, match) {
      const { data, error } = await admin().from(table).select(columns).match(match);
      if (error) failed(error);
      return (data ?? []) as unknown as Row[];
    },
    async claim(table, patch, match, nullColumns) {
      let query = admin().from(table).update(patch).match(match);
      for (const column of nullColumns) query = query.is(column, null);
      const { data, error } = await query.select();
      if (error) failed(error);
      return (data ?? []) as unknown as Row[];
    },
  };
}
