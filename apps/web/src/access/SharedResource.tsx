import { useState, useEffect, type ReactNode } from "react";
import { Presentation } from "../job/Presentation";
import { GuideButton } from "../cutting/GuideButton";
import { GuideSheets } from "../cutting/GuideSheets";
import { Discussion } from "../job/Discussion";
import { QuoteLines } from "../flow";
import { btnPrimary } from "../ui/cls";
import { PortalHeader, SignOff, StatusBadge } from "../job/SignOff";
import "../job/viewer.css";
import { readLink, type Shared } from "./api";

export function ResourcePreview({
  resource,
  token,
  passphrase = "",
  children,
}: {
  resource: Shared;
  token?: string;
  passphrase?: string;
  /** Extra content for the side column, such as the discussion. */
  children?: ReactNode;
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
    const plan = resource.downloads ? resource.snapshot : { ...resource.snapshot, pdf: undefined, excel: undefined };
    const projectId = token ?? "preview";
    return (
      <section className="studio-panel space-y-3">
        <h2 className="text-xl font-semibold">{plan.title}</h2>
        <p>
          {plan.sheets.length} sheets · {plan.sheets.reduce((n, s) => n + s.placements.length, 0)} panels
        </p>
        <GuideButton projectId={projectId} snapshot={plan} />
        {resource.downloads && (plan.pdf || plan.excel) && (
          <p className="text-sm">
            Includes {[plan.pdf && "PDF", plan.excel && "Excel"].filter(Boolean).join(" and ")} downloads.
          </p>
        )}
        <GuideSheets projectId={projectId} snapshot={plan} />
        {children}
      </section>
    );
  }
  const { snapshot } = resource;
  const images = ("images" in snapshot ? snapshot.images : snapshot.documents).filter(
    (image) => image.image && /^data:image\/(?:jpeg|png|webp);base64,/i.test(image.image),
  );
  const quote = "quote" in snapshot ? snapshot.quote : undefined;
  const decide = resource.kind === "quote";
  // The checklist names only what this link actually contains.
  const items = [
    ...(snapshot.scene ? ["The layout and dimensions look right", "The materials and finishes look right"] : []),
    ...(images.length ? [images.length === 1 ? "I have looked at the image" : `I have looked at all ${images.length} images`] : []),
    ...(quote ? ["I have read the quote lines and total"] : []),
  ];
  const side = quote || decide || children;
  return (
    <div className="vw-page space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{quote ? quote.projectName : "name" in snapshot ? snapshot.name : ""}</h1>
        {decide && <StatusBadge status={status} />}
      </div>
      <div className={side ? snapshot.scene || images.length ? "vw-columns" : "mx-auto w-full max-w-xl" : undefined}>
        <div className="vw-main">
          {snapshot.scene && <Presentation scene={snapshot.scene} downloads={resource.downloads} />}
          {images.length > 0 && (
            <div className="vw-gallery">
              {images.map((image, i) => (
                <figure key={i}>
                  {image.image && <img src={image.image} alt={image.title} />}
                  <figcaption>
                    {image.title}
                    {image.image && resource.downloads && (
                      <a className="underline" href={image.image} download={image.title + ".jpg"}>
                        Download image
                      </a>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
        {side && (
          <aside className="vw-aside" aria-label="Quote and decision">
            {quote && (
              <section className="vw-card">
                <QuoteLines quote={quote} />
              </section>
            )}
            {decide && (
              <SignOff
                items={items}
                open={status === "sent" || !token}
                status={status}
                signer={signer}
                onSigner={setSigner}
                onAccept={() => void answer("accepted")}
                onDecline={() => void answer("declined")}
                busy={busy}
                acceptDisabled={!token || !signer.trim()}
                declineDisabled={!token}
                error={error}
                hint={resource.comments ? "Questions or changes? Use the discussion below before you decide." : undefined}
              />
            )}
            {children}
          </aside>
        )}
      </div>
    </div>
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
    <main className="ss-ui mx-auto max-w-6xl space-y-5 p-5">
      <PortalHeader subtitle="Shared with you" />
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
          <ResourcePreview resource={item} token={token} passphrase={password}>
            {item.comments && <Discussion token={token} passphrase={password} />}
          </ResourcePreview>
        </>
      )}
    </main>
  );
}
