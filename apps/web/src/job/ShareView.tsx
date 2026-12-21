import { publishSample, sampleToken, sampleView } from "./sample-view";
import { Discussion } from "./Discussion";
import { useEffect, useState } from "react";
import { getBackend } from "../backend";
import type { DocNote } from "../book";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { Presentation } from "./Presentation";
import { PortalHeader } from "./SignOff";
import "./viewer.css";
import type { Scene } from "./design";

interface View {
  feedback?: boolean;
  name: string;
  scene?: Scene;
  images: { title: string; image: string }[];
}

export function ShareView({
  focusDiscussion,
  projectId,
  projectName,
  scene,
  documents,
}: {
  focusDiscussion: string;
  projectId: string;
  projectName: string;
  scene?: Scene;
  documents: DocNote[];
}) {
  const backend = getBackend();
  const [stale, setStale] = useState(false);
  const [feedback, allowFeedback] = useState(false);
  const [copied, setCopied] = useState(false);
  const [token, setToken] = useState("");
  const [included, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancel = false;
    async function load() {
      if (!backend) return sampleToken(projectId);
      const { data, error } = await backend.from("projects").select("view_token").eq("id", Number(projectId));
      if (error) throw Error("Could not check the current link.");
      return String((data?.[0] as { view_token?: string })?.view_token ?? "");
    }
    load()
      .then((result) => {
        if (cancel) return;
        if (focusDiscussion && result !== focusDiscussion) setStale(true);
        else setToken(result);
      })
      .catch(() => {
        if (!cancel) setError("Could not check the current link.");
      })
      .finally(() => {
        if (!cancel) setBusy(false);
      });
    return () => {
      cancel = true;
    };
  }, [backend, projectId, focusDiscussion]);

  async function save(publish: boolean) {
    setBusy(true);
    setError("");
    const next = publish ? crypto.randomUUID() : "";
    const view: View = {
      name: projectName,
      feedback,
      scene,
      images: documents
        .filter((doc) => included.includes(doc.id) && doc.image)
        .map((doc) => ({ title: doc.title, image: doc.image! })),
    };
    try {
      const result = backend
        ? await backend.rpc("publish_view", {
            pid: Number(projectId),
            expected: token || null,
            replacement: next || null,
            snapshot: publish ? view : null,
          })
        : { data: await publishSample(projectId, token, next, view), error: null };
      if (result.error) throw Error();
      if (result.data !== true) {
        setStale(true);
        return;
      }
      setToken(next);
      setCopied(false);
    } catch {
      setError("Could not change the link. Check your connection or try fewer images.");
    } finally {
      setBusy(false);
    }
  }
  if (stale)
    return (
      <section
        ref={(node) => {
          node?.scrollIntoView({ block: "center" });
        }}
        className="studio-panel"
        role="alert"
      >
        This link has changed or expired. Reopen Design to review the current link before sharing or replying.
      </section>
    );
  if (!scene && !documents.length && !token && !error) return null;
  const link = location.origin + location.pathname + "?view=" + token;
  return (
    <section className="studio-panel space-y-3">
      <h2 className="font-semibold text-lg">Share with a client or installer</h2>
      <p className="text-sm text-mute">
        Clients open a guided 3D walkthrough, the floor plan and a split view of both{feedback ? ", with a place to leave feedback" : ""}.
      </p>
      <p className="text-sm text-mute">
        Anyone with this link can see the saved layout, finishes and selected images. It contains no prices or contact
        details. Replacing the link closes its discussion and starts a new one.
      </p>
      {!backend && <p className="text-sm text-warn">Sample mode · This link works in this browser only.</p>}
      {documents.map((doc) => (
        <label key={doc.id} className="vw-check items-center">
          <input
            type="checkbox"
            checked={included.includes(doc.id)}
            onChange={(e) => select(e.target.checked ? [...included, doc.id] : included.filter((id) => id !== doc.id))}
          />
          <img src={doc.image} alt="" className="h-10 w-14 rounded object-cover" />
          {doc.title}
        </label>
      ))}
      <label className="vw-check">
        <input type="checkbox" checked={feedback} onChange={(event) => allowFeedback(event.target.checked)} />
        Allow anyone with the {token ? "new " : ""}link to read and post comments
      </label>
      {token && (
        <a className="vw-card block break-all text-saw-ink underline" href={link} target="_blank" rel="noreferrer">
          {link}
        </a>
      )}
      {token && (
        <button
          className={btnQuiet}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setError("Select the link above to copy it.");
            }
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button className={btnPrimary} disabled={busy || (!scene && !included.length)} onClick={() => void save(true)}>
          {token ? "Replace view link" : feedback ? "Create feedback link" : "Create view-only link"}
        </button>
        {token && (
          <button className={btnQuiet} disabled={busy} onClick={() => void save(false)}>
            Revoke link
          </button>
        )}
      </div>
      {token && <Discussion key={token} token={token} team focus={focusDiscussion === token} />}
    </section>
  );
}

export function SharedView({ token }: { token: string }) {
  const [view, setView] = useState<View | null>();
  useEffect(() => {
    let cancel = false;
    async function load() {
      const backend = getBackend();
      if (!backend) return sampleView(token);
      const { data, error } = await backend.rpc("cabinet_view", { tok: token });
      return error ? null : data;
    }
    load()
      .then((result) => {
        if (!cancel) setView(result);
      })
      .catch(() => setView(null));
    return () => {
      cancel = true;
    };
  }, [token]);
  const discussion = view?.feedback === true;
  return (
    <main className="vw-page mx-auto max-w-6xl space-y-5 p-5">
      <PortalHeader subtitle="Shared design" />
      {view ? (
        <>
          <h1 className="text-3xl font-semibold">{view.name}</h1>
          <div className={discussion ? "vw-columns" : undefined}>
            <div className="vw-main">
              {view.scene && <Presentation scene={view.scene} />}
              {view.images.length > 0 && (
                <div className="vw-gallery">
                  {view.images.map((item, i) => (
                    <figure key={i}>
                      <img src={item.image} alt={item.title} />
                      <figcaption>{item.title}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
            {discussion && (
              <aside className="vw-aside" aria-label="Feedback">
                <Discussion token={token} />
              </aside>
            )}
          </div>
        </>
      ) : (
        <p>{view === undefined ? "Opening design…" : "This view is unavailable. Ask the designer for a current link."}</p>
      )}
    </main>
  );
}
