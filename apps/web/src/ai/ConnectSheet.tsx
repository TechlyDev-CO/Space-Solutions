import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { JobPart } from "@cabinet-studio/shop";
import { ApprovalCard, type Decision } from "../ui/ApprovalCard";
import { Dialog } from "../ui/Dialog";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import { pickModel } from "./model";
import { startOpenRouterConnect } from "./openrouter";
import { PROVIDERS, type Connection, type ProviderId } from "./types";
import { validateKey, reasonMessage } from "./validate";
import { claudePlanPrompt, parseHandoff } from "./handoff";
import { cn } from "cn";
import { useAi } from "./context";
import { AddToClaude } from "./AddToClaude";
import { ShopAiPanel } from "./ShopAiPanel";

export interface ConnectSheetProps {
  open: boolean;
  notice?: string;
  openJob?: { name: string; parts: JobPart[] };
  onApplyParts: (parts: Omit<JobPart, "id">[]) => void;
  onClose: () => void;
  /** The signed-in shop. Adds the shop's AI and the Claude connector, which need the server. */
  shopId?: string;
}

type TabId = "one-click" | "my-key" | "claude-plan" | "shop" | "add-claude";

const inputCls =
  "min-h-11 w-full rounded-xl border border-edge bg-panel px-3 " + focusRing;

const tabLabels: { id: TabId; label: string }[] = [
  { id: "one-click", label: "One click" },
  { id: "my-key", label: "Use my key" },
  { id: "claude-plan", label: "Use your Claude plan" },
];

const shopTabLabels: { id: TabId; label: string }[] = [
  { id: "shop", label: "For the whole shop" },
  { id: "add-claude", label: "Add to Claude" },
];

export function ConnectSheet(props: ConnectSheetProps): JSX.Element {
  const { open, notice, openJob, onApplyParts, onClose, shopId } = props;
  const tabs = shopId ? [...tabLabels, ...shopTabLabels] : tabLabels;

  const [tab, setTab] = useState<TabId>("one-click");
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

  const [copied, setCopied] = useState(false);
  const [claudeAnswer, setClaudeAnswer] = useState("");
  const [reading, setReading] = useState(false);
  const [handoffError, setHandoffError] = useState("");
  const [handoffResult, setHandoffResult] = useState<{
    parts: Omit<JobPart, "id">[];
  } | null>(null);
  const [approvalDecision, setApprovalDecision] = useState<Decision>("pending");

  useEffect(() => {
    if (open) {
      setTab("one-click");
      setModels(null);
      setKey("");
      setRemember(false);
      setConnectedMsg("");
      setErrorMsg("");
      setCopied(false);
      setClaudeAnswer("");
      setReading(false);
      setHandoffError("");
      setHandoffResult(null);
      setApprovalDecision("pending");
    }
  }, [open]);

  const copyTimer = useRef<ReturnType<typeof setTimeout>>(null);
  const handleCopy = useCallback(() => {
    const text = claudePlanPrompt(
      openJob ?? { name: "New job" },
      openJob?.parts ?? [],
    );
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2000);
      },
      () => setHandoffError("Couldn't copy. Allow clipboard access and try again."),
    );
  }, [openJob]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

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

  const handleReadAnswer = useCallback(async () => {
    setReading(true);
    setHandoffError("");
    setHandoffResult(null);
    setApprovalDecision("pending");
    const result = parseHandoff(claudeAnswer);
    if (result.ok) {
      setHandoffResult({ parts: result.parts });
    } else {
      setHandoffError(result.message);
    }
    setReading(false);
  }, [claudeAnswer]);

  const handleApprove = useCallback(() => {
    if (handoffResult) {
      onApplyParts(handoffResult.parts);
      setApprovalDecision("approved");
    }
  }, [handoffResult, onApplyParts]);

  const handleDecline = useCallback(() => {
    setApprovalDecision("declined");
  }, []);

  return (
    <Dialog open={open} title="Connect your AI" onClose={onClose}>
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
          {models ? (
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
          ) : (
            <span className="text-[15px] text-mute">{connection.model}</span>
          )}
          <button
            type="button"
            className={cn(btnQuiet, "ml-auto")}
            onClick={handleDisconnect}
          >
            Disconnect
          </button>
        </div>
      )}

      <div role="tablist" className="mb-4 flex flex-wrap gap-1" aria-label="Connect method">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`connect-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`connect-panel-${t.id}`}
            className={cn(
              "min-h-11 rounded-xl px-4 text-[15px] font-medium transition-colors",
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

      {/* One click */}
      <div
        role="tabpanel"
        id="connect-panel-one-click"
        aria-labelledby="connect-tab-one-click"
        hidden={tab !== "one-click"}
      >
        <p className="mb-4 text-[15px] text-mute">
          Connect with OpenRouter. It works with Claude, GPT, Gemini and more,
          with a spending limit you choose.
        </p>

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

        <button
          type="button"
          className={btnPrimary}
          onClick={async () => {
            setStartError("");
            try {
              const url = await startOpenRouterConnect({
                limitUsd,
                expiration: expiration === "never" ? undefined : expiration,
              });
              location.assign(url);
            } catch {
              setStartError("Couldn't start the connection. Reload the page and try again.");
            }
          }}
        >
          Connect with OpenRouter
        </button>
        <p className="mt-2 text-[15px] text-mute">
          You'll sign in on OpenRouter and come back here.
        </p>
        {startError && (
          <p role="alert" className="mt-2 text-[15px] text-warn">
            {startError}
          </p>
        )}
      </div>

      {/* Use my key */}
      <div
        role="tabpanel"
        id="connect-panel-my-key"
        aria-labelledby="connect-tab-my-key"
        hidden={tab !== "my-key"}
      >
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

      {/* Use your Claude plan */}
      <div
        role="tabpanel"
        id="connect-panel-claude-plan"
        aria-labelledby="connect-tab-claude-plan"
        hidden={tab !== "claude-plan"}
      >
        <p className="mb-4 text-[15px] text-mute">
          Have a Claude Pro or Max plan? Use it without an API key: Claude does
          the thinking, you paste the answer back.
        </p>

        <ol className="mb-4 ml-5 list-decimal space-y-4 text-[15px]">
          <li>
            <p className="mb-2 font-medium">Copy the prompt</p>
            {openJob ? (
              <button
                type="button"
                className={cn(btnQuiet, "text-sm")}
                onClick={handleCopy}
              >
                {copied ? "Copied" : "Copy prompt"}
              </button>
            ) : (
              <p className="text-mute">
                Open a job first to send its pieces.
              </p>
            )}
          </li>
          <li>
            <p className="mb-2 font-medium">Open Claude</p>
            <a
              href="https://claude.ai/new"
              target="_blank"
              rel="noreferrer"
              className="text-saw-ink underline"
            >
              Open Claude
            </a>
            <p className="mt-1 text-mute">
              In Claude Desktop or the mobile app, start a new chat and paste it
              there.
            </p>
          </li>
          <li>
            <p className="mb-2 font-medium">Paste Claude's answer</p>
            {handoffError && (
              <p role="alert" className="mb-2 text-warn">
                {handoffError}
              </p>
            )}
            <textarea
              className={cn(inputCls, "min-h-24 resize-y")}
              value={claudeAnswer}
              onChange={(e) => setClaudeAnswer(e.target.value)}
              aria-label="Claude's answer"
              placeholder="Paste the answer Claude gave you here…"
            />
            <button
              type="button"
              className={cn(btnQuiet, "mt-2")}
              disabled={reading || !claudeAnswer.trim() || !openJob}
              onClick={handleReadAnswer}
            >
              {reading ? "Reading…" : "Read answer"}
            </button>
            {handoffResult && (
              <div className="mt-3">
                <ApprovalCard
                  title={`Replace the pieces in ${openJob?.name ?? "this job"}?`}
                  detail={`${handoffResult.parts.length} pieces from Claude's answer.`}
                  decision={approvalDecision}
                  onApprove={handleApprove}
                  onDecline={handleDecline}
                />
              </div>
            )}
          </li>
        </ol>
      </div>

      {shopId && (
        <>
          <div
            role="tabpanel"
            id="connect-panel-shop"
            aria-labelledby="connect-tab-shop"
            hidden={tab !== "shop"}
          >
            <p className="mb-4 text-[15px] text-mute">
              An owner or admin connects one key for the shop. Everyone in the shop chats with it, up to a monthly limit.
            </p>
            {tab === "shop" && (
              <ShopAiPanel
                shopId={shopId}
                onUse={(next) => {
                  setConnection_(next);
                  onClose();
                }}
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="connect-panel-add-claude"
            aria-labelledby="connect-tab-add-claude"
            hidden={tab !== "add-claude"}
          >
            {tab === "add-claude" && <AddToClaude origin={window.location.origin} />}
          </div>
        </>
      )}
    </Dialog>
  );
}