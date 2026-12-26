import { useId, useState, type ReactNode } from "react";
import { btnPrimary, btnQuiet } from "../ui/cls";
import "./viewer.css";

export const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  sent: { text: "Awaiting your decision", tone: "copper" },
  accepted: { text: "Accepted", tone: "good" },
  declined: { text: "Declined", tone: "warn" },
};

export function StatusBadge({ status }: { status?: string }) {
  const label = status ? STATUS_LABEL[status] : undefined;
  return label ? (
    <span className="vw-badge" data-tone={label.tone}>
      {label.text}
    </span>
  ) : null;
}

/** Brand strip for the pages a client opens from a link. */
export function PortalHeader({ subtitle, status }: { subtitle: string; status?: string }) {
  return (
    <header className="vw-brand justify-between flex-wrap">
      <div className="vw-brand">
        <span className="vw-brand-mark" aria-hidden="true">
          CS
        </span>
        <div>
          <strong>Cabinet Studio</strong>
          <small>{subtitle}</small>
        </div>
      </div>
      <StatusBadge status={status} />
    </header>
  );
}

/**
 * Review checklist and decision. The ticks are the client's own record while they read; they are
 * not sent anywhere and never block the decision. Only the name, Accept and Decline reach the backend.
 */
export function SignOff({
  items,
  open,
  status,
  signer,
  onSigner,
  onAccept,
  onDecline,
  busy = false,
  acceptDisabled = false,
  declineDisabled = false,
  error,
  hint,
}: {
  /** What this client was shown. Built from the real contents of the link. */
  items: string[];
  /** Whether a decision can still be given. */
  open: boolean;
  status?: string;
  signer: string;
  onSigner: (name: string) => void;
  onAccept: () => void;
  onDecline: () => void;
  busy?: boolean;
  acceptDisabled?: boolean;
  declineDisabled?: boolean;
  error?: string;
  hint?: ReactNode;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const group = useId();
  const outcome =
    status === "accepted" ? (
      <p className="vw-outcome">Accepted{signer ? ` by ${signer}` : ""}.</p>
    ) : status === "declined" ? (
      <p className="vw-outcome" data-tone="declined">
        Declined.
      </p>
    ) : null;
  return (
    <section className="vw-card space-y-3" aria-labelledby={group}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={group} className="text-lg font-semibold">
          Sign-off
        </h2>
        {open && items.length > 0 && (
          <span className="vw-progress-chip">
            {ticked.length} / {items.length} reviewed
          </span>
        )}
      </div>
      {open && items.length > 0 && (
        <fieldset className="grid gap-2 border-0 p-0 m-0 min-w-0">
          <legend className="sr-only">Things to review before you decide</legend>
          {items.map((item) => (
            <label key={item} className="vw-check">
              <input
                type="checkbox"
                checked={ticked.includes(item)}
                onChange={(e) => setTicked(e.target.checked ? [...ticked, item] : ticked.filter((x) => x !== item))}
              />
              <span>{item}</span>
            </label>
          ))}
        </fieldset>
      )}
      {open ? (
        <form
          className="studio-form"
          onSubmit={(e) => {
            e.preventDefault();
            onAccept();
          }}
        >
          <p className="text-sm text-mute">
            Checklist optional. Only your decision and name are saved.
            {hint ? <> {hint}</> : null}
          </p>
          <label>
            Your name
            <input maxLength={120} value={signer} onChange={(e) => onSigner(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || acceptDisabled} className={btnPrimary}>
              Accept
            </button>
            <button type="button" disabled={busy || declineDisabled} className={btnQuiet} onClick={onDecline}>
              Decline
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        (outcome ?? <p className="text-sm text-mute">This quote is not open for a decision yet.</p>)
      )}
    </section>
  );
}
