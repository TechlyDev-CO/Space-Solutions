import { useEffect, useState } from "react";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { useAi } from "./context";
import {
  getShopConnection, setShopConnection, clearShopConnection, listAudit,
  type ShopAiContext, type AuditRow,
} from "./shopApi";
import { PROVIDERS, type ProviderId } from "./types";

const kindLabel: Record<string, string> = {
  chat: "used the AI",
  "connection.set": "connected the shop's AI",
  "connection.clear": "removed the shop's AI",
  "connector.key_created": "created a Claude key",
  "connector.granted": "connected Claude",
  "connector.proposal": "Claude suggested a change",
  "connector.revoked": "disconnected Claude",
  "proposal.approved": "approved Claude's change",
  "proposal.declined": "declined Claude's change",
};

/** Retain management for existing shared provider keys without offering new ones in Connect your AI. */
export function ShopAiPanel({ shopId }: { shopId: string }) {
  const { connection: selected, setConnection } = useAi();
  const [context, setContext] = useState<ShopAiContext | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [reload, setReload] = useState(0);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    let active = true;
    setError("");
    getShopConnection(shopId).then(
      (next) => { if (active) setContext(next); },
      () => { if (active) setError("Couldn't check the shop's shared AI connection."); },
    );
    return () => { active = false; };
  }, [shopId, reload]);

  const connection = context?.connection;
  const usingShared = selected?.via?.shopId === shopId;

  function selectShared(next: NonNullable<ShopAiContext["connection"]>) {
    setConnection({
      provider: next.provider, model: next.model, key: "", label: `Shop AI (${next.label})`,
      remember: false, via: { shopId },
    });
  }

  async function manage(action: "remove" | "history" | "replace", form?: HTMLFormElement) {
    setError("");
    setBusy(true);
    setConfirmRemove(false);
    try {
      if (action === "history") {
        setAudit(audit ? null : await listAudit(shopId));
      } else if (action === "remove") {
        setContext(await clearShopConnection(shopId));
        if (usingShared) setConnection(null);
        setRemoved(true);
      } else if (form) {
        const data = new FormData(form);
        const next = await setShopConnection(shopId, {
          provider: data.get("provider") as ProviderId,
          key: String(data.get("key")).trim(),
          model: String(data.get("model")).trim(),
          monthlyLimit: Number(data.get("limit")),
        });
        form.reset();
        setContext(next);
        setAudit(null);
        if (usingShared && next.connection) selectShared(next.connection);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update the shared connection.");
    } finally {
      setBusy(false);
    }
  }

  if (removed) return <p role="status">Shared AI access removed for everyone in this shop.</p>;
  if (!connection) return error ? (
    <div role="alert">{error} <button type="button" className={btnQuiet} onClick={() => setReload(reload + 1)}>Retry</button></div>
  ) : null;

  return (
    <section className="studio-panel studio-form max-w-2xl" aria-label="Shared AI">
      <h2 className="text-xl font-semibold">Shared AI</h2>
      <p role="status">
        {connection.label} · {connection.model} · key ending in {connection.last4} ·{" "}
        {context.usage?.requests ?? 0} of {connection.monthlyLimit} requests this month
      </p>
      {usingShared ? <p>This browser uses the shared key.</p> : (
        <button type="button" className={btnQuiet} disabled={busy} onClick={() => selectShared(connection)}>
          Use the shop's AI
        </button>
      )}
      {context.manager && (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnQuiet} disabled={busy} onClick={() => manage("history")}>
              {audit ? "Hide history" : "Show history"}
            </button>
            <button type="button" className={btnQuiet} disabled={busy}
              onClick={() => confirmRemove ? manage("remove") : setConfirmRemove(true)}>
              {confirmRemove ? "Confirm removal for everyone" : "Remove shared key"}
            </button>
            {confirmRemove && <button type="button" className={btnQuiet} onClick={() => setConfirmRemove(false)}>Cancel</button>}
          </div>
          {audit && (
            <ul className="max-h-60 overflow-auto">
              {audit.map((row, i) => <li key={i}>{new Date(row.at).toLocaleString()} · {row.who} · {kindLabel[row.kind] ?? row.kind}</li>)}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer">Replace shared key or update the limit</summary>
            <form key={connection.updatedAt} method="post" className="mt-3 flex flex-col gap-3"
              onSubmit={(event) => { event.preventDefault(); void manage("replace", event.currentTarget); }}>
              <label>Provider
                <select name="provider" defaultValue={connection.provider}>
                  {Object.entries(PROVIDERS).map(([id, provider]) => <option key={id} value={id}>{provider.name}</option>)}
                </select>
              </label>
              <label>Provider API key<input name="key" type="password" autoComplete="off" required /></label>
              <label>Model<input name="model" defaultValue={connection.model} /></label>
              <label>Monthly limit (requests)<input type="number" name="limit" min={1} max={1000000} defaultValue={connection.monthlyLimit} required /></label>
              <button type="submit" className={btnPrimary} disabled={busy}>Check and save for the shop</button>
            </form>
          </details>
          {error && <p role="alert" className="text-warn">{error}</p>}
        </>
      )}
    </section>
  );
}
