import { useState, useEffect } from "react";
import { Presentation } from "../job/Presentation";
import { GuideButton } from "../cutting/GuideButton";
import { Discussion } from "../job/Discussion";
import { QuoteLines } from "../flow";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { readLink, type Shared } from "./api";

export function ResourcePreview({
  resource,
  token,
  passphrase = "",
}: {
  resource: Shared;
  token?: string;
  passphrase?: string;
}) {
  const [status, setStatus] = useState(resource.status);
  const [signer, setSigner] = useState(resource.signer ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const answer = async (decision: string) => {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await readLink<Shared | null>(token, passphrase, decision, signer.trim());
      if (!next?.status) throw Error();
      setStatus(next.status);
      setSigner(next.signer ?? "");
    } catch {
      setError("Could not save your decision. Check that the link is still active.");
    } finally {
      setBusy(false);
    }
  };
  if (resource.kind === "cut") {
    const plan = resource.snapshot;
    return (
      <section className="studio-panel space-y-3">
        <h2 className="text-xl font-semibold">{plan.title}</h2>
        <p>
          {plan.sheets.length} sheets · {plan.sheets.reduce((n, s) => n + s.placements.length, 0)} panels
        </p>
        <GuideButton
          projectId={token ?? "preview"}
          snapshot={resource.downloads ? plan : { ...plan, pdf: undefined, excel: undefined }}
        />
        {resource.downloads && (plan.pdf || plan.excel) && (
          <p className="text-sm">
            Includes {[plan.pdf && "PDF", plan.excel && "Excel"].filter(Boolean).join(" and ")} downloads.
          </p>
        )}
      </section>
    );
  }
  const { snapshot } = resource;
  const images = ("images" in snapshot ? snapshot.images : snapshot.documents).filter(
    (image) => image.image && /^data:image\/(?:jpeg|png|webp);base64,/i.test(image.image),
  );
  return (
    <>
      <h1 className="text-2xl font-semibold">
        {"quote" in snapshot ? snapshot.quote.projectName : snapshot.name}
      </h1>
      {snapshot.scene && <Presentation scene={snapshot.scene} downloads={resource.downloads} />}
      {"quote" in snapshot && <QuoteLines quote={snapshot.quote} />}
      {images.map((image, i) => (
        <figure key={i}>
          {image.image && <img className="w-full rounded-xl" src={image.image} alt={image.title} />}
          <figcaption className="flex flex-wrap justify-between gap-2 py-2">
            {image.title}
            {image.image && resource.downloads && (
              <a className="underline" href={image.image} download={image.title + ".jpg"}>
                Download image
              </a>
            )}
          </figcaption>
        </figure>
      ))}
      {resource.kind === "quote" &&
        (status === "sent" || !token ? (
          <div className="studio-form">
            <label>
              Your name
              <input maxLength={120} value={signer} onChange={(e) => setSigner(e.target.value)} />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !token || !signer.trim()}
                className={btnPrimary}
                onClick={() => void answer("accepted")}
              >
                Accept
              </button>
              <button
                type="button"
                disabled={busy || !token}
                className={btnQuiet}
                onClick={() => void answer("declined")}
              >
                Decline
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        ) : (
          <p>{status === "accepted" ? "Accepted by " + signer : "Declined"}</p>
        ))}
    </>
  );
}

export function SharedResource({ token }: { token: string }) {
  const [item, setItem] = useState<Shared>();
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  async function load(pass: string) {
    setBusy(true);
    setError("");
    try {
      const result = await readLink<Shared | { locked: true } | null>(token, pass);
      if (!result) throw Error();
      if ("locked" in result) {
        setLocked(true);
        if (pass) setError("Incorrect password.");
        return;
      }
      setLocked(false);
      setPassword(pass);
      setItem(result);
    } catch {
      setLocked(false);
      setError("This link is unavailable. It may have expired or been revoked. Ask the sender for a new link.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load("");
  }, [token]);
  return (
    <main className="ss-ui mx-auto max-w-3xl space-y-5 p-5">
      {busy ? (
        <p>Opening link…</p>
      ) : locked ? (
        <form
          className="studio-panel studio-form mx-auto max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void load(String(new FormData(e.currentTarget).get("pass")));
          }}
        >
          <h1 className="text-xl font-semibold">Password required</h1>
          <label>
            Link password
            <input autoComplete="off" type="password" name="pass" required />
          </label>
          <button className={btnPrimary}>Open link</button>
        </form>
      ) : null}
      {error && <p role="alert">{error}</p>}
      {item && (
        <>
          <ResourcePreview resource={item} token={token} passphrase={password} />
          {item.comments && <Discussion token={token} passphrase={password} />}
        </>
      )}
    </main>
  );
}
