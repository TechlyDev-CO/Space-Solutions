import { useCallback, useEffect, useState, type JSX } from "react";
import {
  describeConnectorRequest as describeConnectorRequest_,
  answerConnectorRequest as answerConnectorRequest_,
  type ConnectorRequest,
} from "./shopApi";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";

export function ConnectorConsent(props: {
  requestId: string;
  shops: Array<{ id: string; name: string }>;
  defaultShop: string;
  api?: Partial<{ describeConnectorRequest: typeof describeConnectorRequest_; answerConnectorRequest: typeof answerConnectorRequest_ }>;
  navigate?: (url: string) => void;
}): JSX.Element {
  const { requestId, shops, defaultShop, api, navigate } = props;
  const describe = api?.describeConnectorRequest ?? describeConnectorRequest_;
  const answer = api?.answerConnectorRequest ?? answerConnectorRequest_;
  const go = navigate ?? ((url) => window.location.assign(url));

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [request, setRequest] = useState<ConnectorRequest | null>(null);
  const [shop, setShop] = useState(defaultShop);
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError("");
    describe(requestId).then(
      (r) => {
        setRequest(r);
        setLoading(false);
      },
      (e: unknown) => {
        setLoadError(e instanceof Error ? e.message : "Couldn't load the request.");
        setLoading(false);
      },
    );
  }, [requestId, describe]);

  const handleAllow = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const result = await answer({ request: requestId, shop, write, approve: true });
      go(result.redirect);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      setBusy(false);
    }
  }, [requestId, shop, write, answer, go]);

  const handleNotNow = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const result = await answer({ request: requestId, shop, write, approve: false });
      go(result.redirect);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      setBusy(false);
    }
  }, [requestId, shop, write, answer, go]);

  // A page that frames this one could trick a click on Allow. A meta CSP can't forbid framing, so refuse here.
  if (window.top !== window.self) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-card border border-edge bg-panel p-6 shadow-card">
        <h2 className="mb-2 text-lg font-semibold">Connect Claude to Cabinet Studio</h2>
        <p role="alert" className="text-warn">Open this page in its own tab to connect.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-card border border-edge bg-panel p-6 shadow-card">
        <h2 className="mb-2 text-lg font-semibold">Connect Claude to Cabinet Studio</h2>
        <p role="status">Loading…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-card border border-edge bg-panel p-6 shadow-card">
        <h2 className="mb-2 text-lg font-semibold">Connect Claude to Cabinet Studio</h2>
        <p role="alert" className="text-warn">{loadError}</p>
      </div>
    );
  }

  if (request?.expired) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-card border border-edge bg-panel p-6 shadow-card">
        <h2 className="mb-2 text-lg font-semibold">Connect Claude to Cabinet Studio</h2>
        <p>This request expired. Start again from Claude.</p>
      </div>
    );
  }

  const scopeWrite = request?.scope.includes("shop:write") ?? false;

  return (
    <div className="mx-auto mt-10 max-w-md rounded-card border border-edge bg-panel p-6 shadow-card">
      <h2 className="mb-2 text-lg font-semibold">Connect Claude to Cabinet Studio</h2>
      <p className="mb-4 text-[15px] text-mute">
        {request?.client ?? "Claude"} wants to use your shop.
      </p>
      {request?.returnsTo ? (
        <p className="mb-4 text-[15px]">
          Allowing sends you back to <strong>{request.returnsTo}</strong>. If that isn't the app you started from, choose
          Not now.
        </p>
      ) : null}

      <ul className="mb-4 ml-5 list-disc space-y-1 text-[15px] text-mute">
        <li>Read jobs, pieces and materials you can access across the whole shop.</li>
        {scopeWrite && <li>Suggest changes. Each one waits for your approval in Ask AI.</li>}
      </ul>

      {shops.length > 1 ? (
        <label className="mb-4 block">
          <span className="mb-1 block text-[15px] font-medium">Shop</span>
          <select
            className={`min-h-11 w-full rounded-xl border border-edge bg-panel px-3 ${focusRing}`}
            value={shop}
            onChange={(e) => setShop(e.target.value)}
          >
            {shops.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
      ) : shops.length === 1 ? (
        <p className="mb-4 text-[15px]">{shops[0].name}</p>
      ) : null}

      {scopeWrite && (
        <label className="mb-4 flex items-center gap-2">
          <input
            type="checkbox"
            checked={write}
            onChange={(e) => setWrite(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-[15px]">Let Claude suggest changes</span>
        </label>
      )}

      {error && (
        <p role="alert" className="mb-3 text-[15px] text-warn">{error}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy} onClick={handleAllow}>
          {busy ? "Working…" : "Allow"}
        </button>
        <button type="button" className={btnQuiet} disabled={busy} onClick={handleNotNow}>
          Not now
        </button>
      </div>

      <p className="mt-4 text-[15px] text-mute">
        You can remove it any time in Connect your AI → Connect to Claude.
      </p>
    </div>
  );
}