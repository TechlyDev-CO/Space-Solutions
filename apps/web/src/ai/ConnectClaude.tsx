import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { cn } from "cn";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import { claudeConnectPrompt } from "./claudePrompt";
import {
  createApiKey as createApiKeyReal,
  listConnectors as listConnectorsReal,
  revokeConnector as revokeConnectorReal,
  type ConnectorGrant,
} from "./shopApi";

const inputCls = "min-h-11 w-full rounded-xl border border-edge bg-panel px-3 " + focusRing;

type Api = {
  createApiKey: typeof createApiKeyReal;
  listConnectors: typeof listConnectorsReal;
  revokeConnector: typeof revokeConnectorReal;
};

/** Connect to Claude: make an API key, copy one prompt, and Claude sets itself up. */
export function ConnectClaude(props: { origin: string; shopId: string; shopName: string; api?: Partial<Api> }): JSX.Element {
  const { origin, shopId, shopName } = props;
  const createKey = props.api?.createApiKey ?? createApiKeyReal;
  const listConns = props.api?.listConnectors ?? listConnectorsReal;
  const revoke = props.api?.revokeConnector ?? revokeConnectorReal;

  const [write, setWrite] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [copied, setCopied] = useState<"" | "key" | "prompt">("");
  const [error, setError] = useState("");
  const [connectors, setConnectors] = useState<ConnectorGrant[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(null);

  const prompt = claudeConnectPrompt({ origin, shopName });

  const load = useCallback(async () => {
    try {
      setConnectors(await listConns());
    } catch (e: unknown) {
      setConnectors([]);
      setError(e instanceof Error ? e.message : "Your Claude connections couldn't be loaded.");
    }
  }, [listConns]);

  useEffect(() => {
    void load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  function copy(text: string, what: "key" | "prompt") {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(what);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(""), 2000);
      },
      () => setError("Couldn't copy. Allow clipboard access, or select the text and copy it."),
    );
  }

  async function create() {
    setCreating(true);
    setError("");
    try {
      const made = await createKey({ shop: shopId, name: "Claude", write });
      setNewKey(made.key);
      void load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "The key wasn't created. Try again.");
    }
    setCreating(false);
  }

  async function disconnect(id: string) {
    setError("");
    try {
      await revoke(id);
      void load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "That wasn't removed. Try again.");
    }
  }

  return (
    <div className="flex flex-col gap-5 text-[15px]">
      <p className="text-mute">
        Let Claude read your jobs, pieces and materials, and suggest changes you approve here.
      </p>

      <ol className="ml-5 list-decimal space-y-1">
        <li>Create an API key and copy it.</li>
        <li>Copy the prompt and paste it into Claude.</li>
        <li>When Claude asks for your key, paste it there.</li>
      </ol>

      {error ? (
        <p role="alert" className="text-warn">
          {error}
        </p>
      ) : null}

      <section aria-labelledby="claude-key-title" className="flex flex-col gap-3">
        <h3 id="claude-key-title" className="text-[17px] font-semibold">
          1. Create an API key
        </h3>
        {newKey ? (
          <>
            <label className="block">
              <span className="mb-1 block font-medium">Your new key</span>
              <input className={cn(inputCls, "font-mono")} readOnly value={newKey} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <p className="text-mute">Copy it now. Cabinet Studio won't show it again.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} onClick={() => copy(newKey, "key")}>
                {copied === "key" ? "Copied" : "Copy key"}
              </button>
              <button type="button" className={btnQuiet} onClick={() => setNewKey("")}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4" checked={write} onChange={(e) => setWrite(e.target.checked)} />
              <span>Let Claude suggest changes. Each one waits for your approval.</span>
            </label>
            <div>
              <button type="button" className={btnPrimary} disabled={creating} onClick={create}>
                {creating ? "Creating…" : "Create key"}
              </button>
            </div>
            <p className="text-mute">The key works for {shopName || "this shop"} for one year, or until you remove it.</p>
          </>
        )}
      </section>

      <section aria-labelledby="claude-prompt-title" className="flex flex-col gap-3">
        <h3 id="claude-prompt-title" className="text-[17px] font-semibold">
          2. Copy the prompt for Claude
        </h3>
        <p className="text-mute">
          It tells Claude how to connect in Claude Code, Claude Desktop or claude.ai. On claude.ai and the Claude app you
          sign in instead of using a key.
        </p>
        <div>
          <button type="button" className={btnPrimary} onClick={() => copy(prompt, "prompt")}>
            {copied === "prompt" ? "Copied" : "Copy prompt"}
          </button>
        </div>
        <details>
          <summary className="cursor-pointer text-mute">Show the prompt</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-edge bg-panel p-3 text-[13px]">
            {prompt}
          </pre>
        </details>
      </section>

      <section aria-labelledby="claude-list-title" className="flex flex-col gap-2">
        <h3 id="claude-list-title" className="text-[17px] font-semibold">
          Connected to Claude
        </h3>
        {connectors === null ? (
          <p className="text-mute">Loading…</p>
        ) : connectors.length === 0 ? (
          <p className="text-mute">Nothing connected yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {connectors.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-edge bg-panel px-4 py-3">
                <span>
                  {c.client} · {c.scope.includes("shop:write") ? "can suggest changes" : "read only"}
                  {c.key && c.expiresAt ? ` · until ${new Date(c.expiresAt).toLocaleDateString()}` : ""}
                </span>
                <button type="button" className={btnQuiet} onClick={() => disconnect(c.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
