import { useCallback, useEffect, useState, type JSX } from "react";
import { Dialog } from "../ui/Dialog";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import { pickModel } from "./model";
import { startOpenRouterConnect } from "./openrouter";
import { PROVIDERS, type Connection, type ProviderId } from "./types";
import { validateKey, reasonMessage } from "./validate";
import { cn } from "cn";
import { useAi } from "./context";
import { ConnectClaude } from "./ConnectClaude";

export interface ConnectSheetProps {
  open: boolean;
  openRouter?: boolean;
  notice?: string;
  onClose: () => void;
  /** Connect to Claude requires a signed-in shop. */
  shopId?: string;
  shopName?: string;
}

type TabId = "claude" | "my-key";

const inputCls =
  "min-h-11 w-full rounded-xl border border-edge bg-panel px-3 " + focusRing;

const tabLabels: { id: TabId; label: string }[] = [
  { id: "claude", label: "Connect to Claude" },
  { id: "my-key", label: "Use my key" },
];

export function ConnectSheet(props: ConnectSheetProps): JSX.Element {
  const { open, notice, onClose, shopId, shopName } = props;
  // Return to the provider controls after an OpenRouter redirect.
  const firstTab: TabId = shopId && !notice && !props.openRouter ? "claude" : "my-key";
  const [tab, setTab] = useState<TabId>(firstTab);
  const { connection, setConnection: setConnection_ } = useAi();
  const [models, setModels] = useState<string[] | null>(null);

  const [limitUsd, setLimitUsd] = useState(20);
  const [startError, setStartError] = useState("");
  const [expiration, setExpiration] = useState("30-days");

  const [provider, setProvider] = useState<ProviderId>("anthropic");
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(false);
  const [checking, setChecking] = useState(false);
  const [connectedMsg, setConnectedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (open) {
      setTab(firstTab);
      setStartError("");
      setModels(null);
      setKey("");
      setRemember(false);
      setConnectedMsg("");
      setErrorMsg("");
    }
  }, [open, firstTab]);

  const handleCheck = useCallback(async () => {
    setChecking(true);
    setErrorMsg("");
    setConnectedMsg("");
    const result = await validateKey(provider, key.trim());
    if (result.ok) {
      const model = pickModel(provider, result.models);
      const conn: Connection = {
        provider,
        key: key.trim(),
        model,
        label: PROVIDERS[provider].name,
        remember,
      };
      setConnection_(conn);
      setModels(result.models);
      setKey("");
      setConnectedMsg("Connected");
    } else {
      setErrorMsg(reasonMessage(provider, result.reason));
    }
    setChecking(false);
  }, [provider, key, remember, setConnection_]);

  const handleDisconnect = useCallback(() => {
    setConnection_(null);
    setModels(null);
    setConnectedMsg("");
  }, [setConnection_]);

  const handleModelChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (connection) {
        setConnection_({ ...connection, model: e.target.value });
      }
    },
    [connection, setConnection_],
  );

  return (
    <Dialog open={open} title="Connect your AI" onClose={onClose}>
      {shopId && (
        <>
          <div role="tablist" className="mb-4 flex flex-wrap gap-1" aria-label="Connect method">
            {tabLabels.map((t) => (
              <button
                key={t.id}
                role="tab"
                id={`connect-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`connect-panel-${t.id}`}
                className={cn(
                  "min-h-11 rounded-xl px-3 text-[15px] font-medium transition-colors",
                  tab === t.id
                    ? "bg-saw text-on-saw"
                    : "border border-edge bg-panel text-ink hover:bg-ply",
                  focusRing,
                )}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="connect-panel-claude"
            aria-labelledby="connect-tab-claude"
            hidden={tab !== "claude"}
          >
            {open && (
              <ConnectClaude key={shopId} origin={window.location.origin} shopId={shopId} shopName={shopName ?? ""} />
            )}
          </div>
        </>
      )}

      <div
        role={shopId ? "tabpanel" : undefined}
        id="connect-panel-my-key"
        aria-labelledby={shopId ? "connect-tab-my-key" : undefined}
        hidden={tab !== "my-key"}
      >
        {notice && (
          <p role="status" className="mb-3 text-[15px] text-mute">
            {notice}
          </p>
        )}

        {connection && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-edge bg-panel px-4 py-3">
            <span className="text-[15px] font-medium">
              Connected: {connection.label} · {connection.model}
            </span>
            {connection.via && (
              <span className="text-sm text-mute">Manage the shared key in Materials &amp; rates → Team.</span>
            )}
            {models && (
              <select
                aria-label="Model"
                className="min-h-11 rounded-lg border border-edge bg-panel px-2 text-[15px]"
                value={connection.model}
                onChange={handleModelChange}
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className={cn(btnQuiet, "ml-auto")}
              onClick={handleDisconnect}
            >
              {connection.via ? "Disconnect this browser" : "Disconnect"}
            </button>
          </div>
        )}

        <p className="mb-3 text-[15px] text-mute">
          Sign in with OpenRouter to chat here with Claude, GPT, Gemini and more.
        </p>
        <button
          type="button"
          className={btnPrimary}
          onClick={async () => {
            setStartError("");
            try {
              const url = await startOpenRouterConnect({
                limitUsd,
                expiration,
              });
              location.assign(url);
            } catch {
              setStartError("Couldn't start the connection. Reload the page and try again.");
            }
          }}
        >
          Connect with OpenRouter
        </button>
        {startError && (
          <p role="alert" className="mt-2 text-[15px] text-warn">
            {startError}
          </p>
        )}
        <details className="mt-2 text-[15px]">
          <summary className="cursor-pointer py-2 text-mute">
            ${limitUsd} limit · {expiration === "never" ? "No expiry" : "Expires in " + expiration.replace("-", " ")}
          </summary>
          <label className="mb-3 block">
            <span className="mb-1 block text-[15px] font-medium">
              Spending limit (USD)
            </span>
            <input
              type="number"
              className={inputCls}
              min={1}
              value={limitUsd}
              onChange={(e) => setLimitUsd(Math.max(1, Number(e.target.value)))}
            />
          </label>

          <label className="mb-4 block">
            <span className="mb-1 block text-[15px] font-medium">
              Key expires after
            </span>
            <select
              className={inputCls}
              value={expiration}
              onChange={(e) => setExpiration(e.target.value)}
            >
              <option value="7-days">7 days</option>
              <option value="30-days">30 days</option>
              <option value="never">Never</option>
            </select>
          </label>
        </details>

        <h3 className="mb-3 mt-4 border-t border-edge pt-4 text-[17px] font-semibold">
          Or paste a provider key
        </h3>
        {connectedMsg && (
          <p role="status" className="mb-3 text-[15px] text-good">
            {connectedMsg}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className="mb-3 text-[15px] text-warn">
            {errorMsg}
          </p>
        )}

        <label className="mb-3 block">
          <span className="mb-1 block text-[15px] font-medium">Provider</span>
          <select
            className={inputCls}
            value={provider}
            onChange={(e) => setProvider(e.target.value as ProviderId)}
          >
            {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
              <option key={p} value={p}>
                {PROVIDERS[p].name}
              </option>
            ))}
          </select>
        </label>

        <a
          href={PROVIDERS[provider].keysUrl}
          target="_blank"
          rel="noreferrer"
          className="mb-3 block text-[15px] text-saw-ink underline"
        >
          Get a key
        </a>

        <label className="mb-3 block">
          <span className="mb-1 block text-[15px] font-medium">API key</span>
          <input
            type="password"
            className={inputCls}
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>

        <label className="mb-4 flex items-center gap-2">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-[15px]">Remember on this device</span>
        </label>
        <p className="-mt-3 mb-4 text-[15px] text-mute">
          Off: the key is forgotten when you close this tab.
        </p>

        <button
          type="button"
          className={btnPrimary}
          disabled={checking || !key.trim()}
          onClick={handleCheck}
        >
          {checking ? "Checking…" : "Check and save"}
        </button>
      </div>
    </Dialog>
  );
}
