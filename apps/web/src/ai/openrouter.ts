import { createVerifier, challengeFor, base64url } from "./pkce";

export const PENDING_KEY = "cabinet-studio-openrouter-pkce";

export async function startOpenRouterConnect(opts?: {
  limitUsd?: number;
  expiration?: string;
  origin?: string;
  store?: Storage;
}): Promise<string> {
  const limitUsd = opts?.limitUsd ?? 20;
  const expiration = opts?.expiration ?? "30-days";
  const origin = opts?.origin ?? location.origin;
  const store = opts?.store ?? sessionStorage;

  const verifier = createVerifier();
  const stateBytes = new Uint8Array(24);
  crypto.getRandomValues(stateBytes);
  const state = base64url(stateBytes);
  const code_challenge = await challengeFor(verifier);

  store.setItem(PENDING_KEY, JSON.stringify({ verifier, state }));

  const params = new URLSearchParams({
    callback_url: `${origin}/?connect=openrouter`,
    code_challenge,
    code_challenge_method: "S256",
    limit: String(limitUsd),
    expiration,
    state,
    key_label: "Cabinet Studio",
  });

  return `https://openrouter.ai/auth?${params}`;
}

export async function finishOpenRouterConnect(
  url: URL,
  opts?: { fetcher?: typeof fetch; store?: Storage }
): Promise<
  { ok: true; key: string } | { ok: false; reason: "no-pending" | "state-mismatch" | "denied" | "exchange-failed" }
> {
  const store = opts?.store ?? sessionStorage;

  const raw = store.getItem(PENDING_KEY);
  store.removeItem(PENDING_KEY);

  if (!raw) return { ok: false, reason: "no-pending" };

  let stored: { verifier: string; state: string };
  try {
    stored = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "no-pending" };
  }

  if (url.searchParams.get("error") || !url.searchParams.get("code")) {
    return { ok: false, reason: "denied" };
  }

  if (url.searchParams.get("state") !== stored.state) {
    return { ok: false, reason: "state-mismatch" };
  }

  const fetcher = opts?.fetcher ?? fetch;
  let res: Response;
  try {
    res = await fetcher("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: url.searchParams.get("code"),
        code_verifier: stored.verifier,
        code_challenge_method: "S256",
      }),
    });
  } catch {
    return { ok: false, reason: "exchange-failed" };
  }

  if (!res.ok) return { ok: false, reason: "exchange-failed" };

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, reason: "exchange-failed" };
  }

  if (typeof (body as Record<string, unknown>)?.key !== "string") {
    return { ok: false, reason: "exchange-failed" };
  }

  return { ok: true, key: (body as Record<string, string>).key };
}

export function isOpenRouterCallback(url: URL): boolean {
  return url.searchParams.get("connect") === "openrouter";
}
