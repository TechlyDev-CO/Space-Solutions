import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  listConnectors as listConnectorsReal,
  revokeConnector as revokeConnectorReal,
  type ConnectorGrant,
} from "./shopApi";
import { btnQuiet } from "../ui/cls";

export function AddToClaude(props: {
  origin: string;
  api?: Partial<{ listConnectors: typeof listConnectorsReal; revokeConnector: typeof revokeConnectorReal }>;
}): JSX.Element {
  const { origin, api } = props;
  const listConns = api?.listConnectors ?? listConnectorsReal;
  const revokeCon = api?.revokeConnector ?? revokeConnectorReal;

  const connectorUrl = `${origin}/mcp`;

  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(null);

  const [loading, setLoading] = useState(true);
  const [connectors, setConnectors] = useState<ConnectorGrant[]>([]);
  const [connError, setConnError] = useState("");

  const loadConns = useCallback(async () => {
    setLoading(true);
    setConnError("");
    try {
      setConnectors(await listConns());
    } catch (e: unknown) {
      setConnError((e as Error).message);
    }
    setLoading(false);
  }, [listConns]);

  useEffect(() => {
    loadConns();
  }, [loadConns]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(connectorUrl).then(
      () => {
        setCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2000);
      },
      () => setCopyError("Couldn't copy. Select the address and copy it."),
    );
  }, [connectorUrl]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const handleDisconnect = useCallback(
    async (id: string) => {
      try {
        await revokeCon(id);
        loadConns();
      } catch (e: unknown) {
        setConnError((e as Error).message);
      }
    },
    [revokeCon, loadConns],
  );

  return (
    <div>
      <p className="mb-4 text-[15px] text-mute">
        Use Claude with your live shop. Claude can read your jobs and, if you allow it, suggest
        changes that wait for your approval here.
      </p>

      <label className="mb-3 block">
        <span className="mb-1 block text-[15px] font-medium">Connector URL</span>
        <div className="flex gap-2">
          <input
            type="text"
            className="min-h-11 w-full rounded-xl border border-edge bg-panel px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink"
            readOnly
            value={connectorUrl}
          />
          <button
            type="button"
            className={btnQuiet}
            onClick={handleCopy}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </label>

      {copyError && (
        <p role="alert" className="mb-3 text-[15px] text-warn">
          {copyError}
        </p>
      )}

      <ol className="mb-4 ml-5 list-decimal space-y-4 text-[15px]">
        <li>
          In Claude (claude.ai or Claude Desktop), open Settings → Connectors.
        </li>
        <li>
          Choose Add custom connector, name it Cabinet Studio, and paste the URL.
        </li>
        <li>
          Choose Connect. Sign in to Cabinet Studio, pick the shop, and allow it.
        </li>
        <li>
          In a chat, turn on Cabinet Studio from the tools menu. On your phone, connectors you add
          on claude.ai show up in the Claude app.
        </li>
      </ol>

      <p className="mb-4 text-[15px] text-mute">
        Team and Enterprise plans: an owner adds the connector for the organization first.
      </p>

      <h3 className="mb-2 text-[15px] font-medium">Connected apps</h3>

      {connError && (
        <p role="alert" className="mb-3 text-[15px] text-warn">
          {connError}
        </p>
      )}

      {loading ? (
        <p className="text-[15px] text-mute">Loading…</p>
      ) : connectors.length === 0 ? (
        <p className="text-[15px] text-mute">Nothing connected yet.</p>
      ) : (
        <ul className="space-y-2">
          {connectors.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between rounded-xl border border-edge bg-panel px-4 py-3"
            >
              <span className="text-[15px]">
                {c.client} · {c.shop} ·{" "}
                {c.scope.includes("shop:write")
                  ? "Can suggest changes"
                  : "Read only"}
              </span>
              <button
                type="button"
                className={btnQuiet}
                onClick={() => handleDisconnect(c.id)}
              >
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}