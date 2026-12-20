import { useCallback, useEffect, useState, type JSX } from "react";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import {
  getShopConnection as getShopConnectionReal,
  setShopConnection as setShopConnectionReal,
  clearShopConnection as clearShopConnectionReal,
  listAudit as listAuditReal,
  type ShopAiContext,
  type AuditRow,
} from "./shopApi";
import { PROVIDERS, type Connection, type ProviderId } from "./types";

const inputCls =
  "min-h-11 w-full rounded-xl border border-edge bg-panel px-3 " + focusRing;

const kindLabel: Record<string, string> = {
  chat: "used the AI",
  "connection.set": "connected the shop's AI",
  "connection.clear": "removed the shop's AI",
  "connector.granted": "connected Claude",
  "connector.proposal": "Claude suggested a change",
  "connector.revoked": "disconnected Claude",
  "proposal.approved": "approved Claude's change",
  "proposal.declined": "declined Claude's change",
};

export function ShopAiPanel(props: {
  shopId: string;
  onUse: (c: Connection) => void;
  api?: Partial<{
    getShopConnection: typeof getShopConnectionReal;
    setShopConnection: typeof setShopConnectionReal;
    clearShopConnection: typeof clearShopConnectionReal;
    listAudit: typeof listAuditReal;
  }>;
}): JSX.Element {
  const { shopId, onUse, api } = props;
  const getConnection = api?.getShopConnection ?? getShopConnectionReal;
  const setConnection = api?.setShopConnection ?? setShopConnectionReal;
  const clearConnection = api?.clearShopConnection ?? clearShopConnectionReal;
  const getAudit = api?.listAudit ?? listAuditReal;

  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<ShopAiContext | null>(null);
  const [loadError, setLoadError] = useState("");

  const [provider, setProvider] = useState<ProviderId>("anthropic");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState(500);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveOk, setSaveOk] = useState("");
  const [removePending, setRemovePending] = useState(false);
  const [auditRows, setAuditRows] = useState<AuditRow[] | null>(null);
  const [auditError, setAuditError] = useState("");
  const [showAudit, setShowAudit] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setContext(await getConnection(shopId));
    } catch (e: unknown) {
      setLoadError((e as Error).message);
    }
    setLoading(false);
  }, [shopId, getConnection]);

  useEffect(() => {
    load();
  }, [load]);

  const connection = context?.connection ?? null;

  useEffect(() => {
    if (connection) setMonthlyLimit(connection.monthlyLimit);
  }, [connection]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setSaveError("");
    setSaveOk("");
    try {
      const next = await setConnection(shopId, {
        provider,
        key: key.trim(),
        model: model.trim() || undefined,
        monthlyLimit,
      });
      setContext(next);
      setKey("");
      setSaveOk("Saved. Everyone in the shop can use it.");
    } catch (e: unknown) {
      setSaveError((e as Error).message);
    }
    setSaving(false);
  }, [shopId, provider, key, model, monthlyLimit, setConnection]);

  const handleRemove = useCallback(async () => {
    if (!removePending) {
      setRemovePending(true);
      return;
    }
    try {
      const next = await clearConnection(shopId);
      setContext(next);
      setRemovePending(false);
    } catch (e: unknown) {
      setSaveError((e as Error).message);
    }
  }, [shopId, removePending, clearConnection]);

  const handleShowAudit = useCallback(async () => {
    if (auditRows) {
      setShowAudit(!showAudit);
      return;
    }
    setAuditLoading(true);
    setAuditError("");
    try {
      const rows = await getAudit(shopId);
      setAuditRows(rows);
      setShowAudit(true);
    } catch (e: unknown) {
      setAuditError((e as Error).message);
    }
    setAuditLoading(false);
  }, [shopId, auditRows, showAudit, getAudit]);

  if (loading) return <p>Loading…</p>;
  if (loadError) return <p role="alert">{loadError}</p>;
  if (!context) return <></>;
  if (!context.member) return <p>You're not a member of this shop.</p>;

  const usage = context.usage;

  return (
    <div>
      <p role="status" className="mb-3 text-[15px]">
        {connection
          ? `The shop's AI: ${connection.label} · ${connection.model} · ${usage?.requests ?? 0} of ${connection.monthlyLimit} requests this month`
          : "This shop has no AI connected yet."}
      </p>

      {connection && (
        <>
          <button
            type="button"
            className={btnPrimary}
            onClick={() =>
              onUse({
                provider: connection.provider,
                key: "",
                model: connection.model,
                label: `Shop AI (${connection.label})`,
                remember: false,
                via: { shopId },
              })
            }
          >
            Use the shop's AI
          </button>
          <p className="mt-2 text-[15px] text-mute">
            Your messages go through Cabinet Studio with the shop's key. You never see the key.
          </p>
        </>
      )}

      {context.manager && (
        <>
          <h3 className="mb-3 mt-6 text-[17px] font-semibold">{connection ? "Replace the shop's AI" : "Connect the shop's AI"}</h3>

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

          <label className="mb-3 block">
            <span className="mb-1 block text-[15px] font-medium">Model (optional)</span>
            <input
              type="text"
              className={inputCls}
              placeholder="Best available"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </label>

          <label className="mb-4 block">
            <span className="mb-1 block text-[15px] font-medium">Monthly limit (requests)</span>
            <input
              type="number"
              className={inputCls}
              min={1}
              value={monthlyLimit}
              onChange={(e) => setMonthlyLimit(Math.max(1, Number(e.target.value)))}
            />
          </label>

          <button
            type="button"
            className={btnPrimary}
            disabled={saving || !key.trim()}
            onClick={handleSave}
          >
            {saving ? "Checking…" : "Check and save for the shop"}
          </button>

          <p className="mt-2 text-[15px] text-mute">
            The key is checked, then stored encrypted on Cabinet Studio's server. Members use it without seeing it.
          </p>

          {saveOk && (
            <p role="status" className="mb-3 text-[15px] text-good">
              {saveOk}
            </p>
          )}
          {saveError && (
            <p role="alert" className="mb-3 text-[15px] text-warn">
              {saveError}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
          {connection && (
            <button
              type="button"
              className={btnQuiet}
              onClick={handleRemove}
            >
              {removePending ? "Click again to remove" : "Remove the shop's AI"}
            </button>
          )}

          <button
            type="button"
            className={btnQuiet}
            onClick={handleShowAudit}
          >
            {auditLoading ? "Loading…" : showAudit ? "Hide history" : "Show history"}
          </button>
          </div>

          {auditError && (
            <p role="alert" className="mt-2 text-[15px] text-warn">
              {auditError}
            </p>
          )}

          {showAudit && auditRows && (
            <ul className="mt-2 list-disc pl-5 text-[15px]">
              {auditRows.slice(0, 20).map((r, i) => (
                <li key={i}>
                  {new Date(r.at).toLocaleString()} · {r.who} ·{" "}
                  {kindLabel[r.kind] ?? r.kind}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {!context.manager && !connection && (
        <p className="text-[15px] text-mute">Ask a shop owner or admin to connect the shop's AI.</p>
      )}
    </div>
  );
}