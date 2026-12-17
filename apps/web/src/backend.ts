import { createClient } from "@aws-amplifygen3/backend-client-js";

type Backend = ReturnType<typeof createClient>;

let client: Backend | undefined;

export function backendConfig() {
  const url = import.meta.env.AMPLIFY_BACKEND_URL ?? "";
  const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "";
  return { url, key };
}

export function sampleSeedEnabled() {
  return import.meta.env.CABINET_SAMPLE_SEED === "1";
}

export function hasBackend() {
  const { url, key } = backendConfig();
  return Boolean(url && key);
}

export function getBackend(): Backend | null {
  const { url, key } = backendConfig();
  if (!url || !key) return null;
  if (!client) client = createClient(url, key);
  return client;
}
