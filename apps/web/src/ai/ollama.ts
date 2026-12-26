/**
 * Ollama runs on the person's own computer. The page only ever talks to these two addresses: the browser
 * policy (connect-src) allows exactly them, and a remote or LAN address would send shop data to another machine.
 */
export const OLLAMA_ORIGINS = ["http://localhost:11434", "http://127.0.0.1:11434"] as const;

export const OLLAMA_DEFAULT = OLLAMA_ORIGINS[0];

/** The Ollama address if it is one of the two local ones, else null. Accepts "localhost:11434" and a trailing slash. */
export function normalizeOllamaUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) return null;
  return (OLLAMA_ORIGINS as readonly string[]).includes(url.origin) ? url.origin : null;
}

export function isOllamaUrl(input: unknown): input is string {
  return typeof input === "string" && normalizeOllamaUrl(input) === input;
}

export function localModelName(name: string): boolean {
  return !!name.trim() && !/(?:[:-]cloud)(?::[^:]*)?$/i.test(name.trim());
}

export type OllamaResult = { ok: true; models: string[] } | { ok: false; reason: "offline" | "unknown"; status?: number };

/** The models installed in Ollama. A refusal usually means the browser was not allowed (OLLAMA_ORIGINS). */
export async function listOllamaModels(baseUrl: string, fetcher: typeof fetch = globalThis.fetch, signal?: AbortSignal | null): Promise<OllamaResult> {
  const base = normalizeOllamaUrl(baseUrl);
  if (!base) return { ok: false, reason: "offline" };
  try {
    const res = await fetcher(`${base}/api/tags`, { method: "GET", redirect: "error", signal: signal ?? AbortSignal.timeout(10_000) });
    if (!res.ok) return { ok: false, reason: "unknown", status: res.status };
    const body = (await res.json()) as { models?: Array<{ name?: unknown; remote_model?: unknown; remote_host?: unknown; capabilities?: unknown }> };
    const models = Array.isArray(body?.models)
      ? body.models
          .filter(m => !m?.remote_host && !m?.remote_model &&
            (!Array.isArray(m?.capabilities) || m.capabilities.includes("completion")))
          .map(m => m?.name).filter((n): n is string => typeof n === "string" && localModelName(n))
      : [];
    return { ok: true, models };
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    return { ok: false, reason: "offline" };
  }
}
