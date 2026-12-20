import { getBackend } from "../backend";
import type { ProviderId } from "./types";

/** What everyone in the shop may know about the shop's AI. The key itself never comes back. */
export interface ShopAiContext {
  member: boolean;
  manager: boolean;
  connection: null | {
    provider: ProviderId;
    model: string;
    label: string;
    last4: string;
    monthlyLimit: number;
    updatedAt?: string;
  };
  usage: null | { month: string; requests: number };
}

export interface AuditRow {
  at: string;
  kind: string;
  who: string;
  detail: Record<string, unknown>;
}

export interface Proposal {
  id: string;
  projectId: number | null;
  command: string;
  args: Record<string, unknown>;
  summary: string;
  createdAt: string;
  from: string;
}

export interface ConnectorGrant {
  id: string;
  client: string;
  shop: string;
  shopId: number;
  scope: string;
  createdAt: string;
  /** True for a Cabinet Studio API key, false for an app that signed in. */
  key?: boolean;
  expiresAt?: string | null;
}

export interface ConnectorRequest {
  client: string;
  /** The host the answer is sent back to, such as claude.ai. */
  returnsTo: string;
  scope: string;
  expired: boolean;
}

/** The signed-in person's short-lived JWT, for calls to our own server. */
export async function sessionToken(): Promise<string> {
  const backend = getBackend();
  if (!backend) throw new Error("Sign in to use the shop's AI.");
  const { data } = await backend.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Sign in again to use the shop's AI.");
  return token;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await sessionToken();
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers ?? {}), authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error("Couldn't reach Cabinet Studio. Check your connection.");
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "That didn't work. Try again.");
  return body;
}

const shopPath = (shopId: string) => `/api/ai/shops/${encodeURIComponent(shopId)}`;

export const getShopConnection = (shopId: string) => call<ShopAiContext>(`${shopPath(shopId)}/connection`);

export const setShopConnection = (
  shopId: string,
  input: { provider: ProviderId; key: string; model?: string; monthlyLimit: number },
) => call<ShopAiContext>(`${shopPath(shopId)}/connection`, { method: "PUT", body: JSON.stringify(input) });

export const clearShopConnection = (shopId: string) =>
  call<ShopAiContext>(`${shopPath(shopId)}/connection`, { method: "DELETE" });

export const listAudit = (shopId: string) => call<AuditRow[]>(`${shopPath(shopId)}/audit`);

/** Changes Claude suggested through the connector that wait for this person. */
export async function listProposals(shopId: string): Promise<Proposal[]> {
  const backend = getBackend();
  if (!backend) return [];
  const { data, error } = await backend.rpc("my_proposals", { p_shop: Number(shopId) });
  if (error) throw new Error("Claude's suggestions couldn't be loaded.");
  return Array.isArray(data) ? (data as Proposal[]) : [];
}

export async function decideProposal(id: string, approved: boolean): Promise<boolean> {
  const backend = getBackend();
  if (!backend) return false;
  const { data, error } = await backend.rpc("decide_proposal", { p_id: id, p_approved: approved });
  if (error) throw new Error("That answer wasn't saved. Try again.");
  return data === true;
}

export async function listConnectors(): Promise<ConnectorGrant[]> {
  const backend = getBackend();
  if (!backend) return [];
  const { data, error } = await backend.rpc("my_connectors");
  if (error) throw new Error("Your connected apps couldn't be loaded.");
  return Array.isArray(data) ? (data as ConnectorGrant[]) : [];
}

export async function revokeConnector(id: string): Promise<boolean> {
  const backend = getBackend();
  if (!backend) return false;
  const { data, error } = await backend.rpc("revoke_connector", { p_grant: id });
  if (error) throw new Error("That app wasn't disconnected. Try again.");
  return data === true;
}

/** The app asking to connect, for the consent screen. */
export const describeConnectorRequest = (request: string) =>
  call<ConnectorRequest>(`/api/oauth/requests/${encodeURIComponent(request)}`);

/** Approve or refuse a connector. Returns where to send the browser next (back to Claude). */
export const answerConnectorRequest = (input: { request: string; shop: string; write: boolean; approve: boolean }) =>
  call<{ redirect: string }>("/api/oauth/consent", { method: "POST", body: JSON.stringify(input) });

/** A Cabinet Studio API key for Claude. The key comes back once; only its hash is stored. */
export const createApiKey = (input: { shop: string; name: string; write: boolean }) =>
  call<{ id: string; key: string }>("/api/keys", { method: "POST", body: JSON.stringify(input) });
