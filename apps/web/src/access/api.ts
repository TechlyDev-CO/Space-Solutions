import { getBackend } from "../backend";
import type { SentQuote } from "../book";
import type { Snapshot } from "../cutting/plan";
import type { Scene } from "../job/design";

export type Draft =
  | { kind: "cut"; sourceGuide?: string; snapshot: Snapshot }
  | {
      kind: "design" | "image";
      snapshot: { name: string; scene?: Scene; images: { image: string; title: string }[] };
    }
  | { kind: "quote"; offerId?: string; snapshot: Pick<SentQuote, "quote" | "documents" | "scene"> };

export type Shared = Draft & { comments: boolean; downloads: boolean; status?: string; signer?: string };
export type Person = {
  id: string;
  name?: string;
  role: string;
  creator: boolean;
  included: boolean;
  share: boolean;
};
export type Summary = {
  manage: boolean;
  canMakePrivate?: boolean;
  publish: boolean;
  version: number;
  mode: "private" | "selected" | "company";
  people: Person[];
  offers?: { id: string; name: string | null }[];
  links: {
    token: string | null;
    label: string;
    kind: string;
    expires: string;
    locked: boolean;
    downloads: boolean;
    comments: boolean;
  }[];
  history: { actor: string | null; event: string; resource: string; happened: string }[];
};

export async function call<T>(name: string, args: Record<string, unknown>) {
  const backend = getBackend();
  if (!backend) throw Error("Sign in to manage access.");
  const { data, error } = await backend.rpc(name, args);
  if (error) throw Error("Could not complete the request. Check your connection and permissions.");
  return data as T;
}
export function readLink<T>(
  tok: string,
  passphrase = "",
  operation = "open",
  sender = "",
  message = "",
  as_team = false,
) {
  return call<T>("open_resource", { tok, passphrase, operation, sender, message, as_team });
}
export const shareURL = (token: string) => location.origin + location.pathname + "?share#" + token;
export const modes = { private: "Private", selected: "Selected people", company: "Company" };
