import { getBackend } from "../backend";
import type { Snapshot } from "./plan";

export function bytes(base64: string) {
  return Uint8Array.from(atob(base64.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
export async function loadGuide(id: string, secret: string): Promise<Snapshot> {
  const backend = getBackend();
  if (!backend) throw new Error("Backend unavailable");
  const { data, error } = await backend.rpc("read_cut_guide", { tok: id });
  if (error || typeof data !== "string") throw new Error("Guide unavailable");
  const packet = bytes(data);
  const key = await crypto.subtle.importKey("raw", bytes(secret), "AES-GCM", false, ["decrypt"]);
  const json = await crypto.subtle.decrypt({ name: "AES-GCM", iv: packet.slice(0, 12) }, key, packet.slice(12));
  return JSON.parse(new TextDecoder().decode(json));
}
