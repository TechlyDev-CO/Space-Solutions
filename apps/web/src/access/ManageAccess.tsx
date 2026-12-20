import { useEffect, useRef, useState } from "react";
import LockKeyhole from "lucide-react/icons/lock-keyhole";
import Link2 from "lucide-react/icons/link-2";
import Users from "lucide-react/icons/users";
import History from "lucide-react/icons/history";
import ShieldCheck from "lucide-react/icons/shield-check";
import { getBackend } from "../backend";
import { Dialog } from "../ui/Dialog";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { Discussion } from "../job/Discussion";
import { call, modes, shareURL, type Draft, type Summary } from "./api";
import { ResourcePreview } from "./SharedResource";

const refresh = "studio-access-changed";
function LinkAddress({ token }: { token: string }) {
  const url = shareURL(token);
  const [message, setMessage] = useState("Copy link");
  return (
    <div className="space-y-2">
      <a className="block break-all text-sm underline" href={url} target="_blank" rel="noreferrer">
        {url}
      </a>
      <button
        type="button"
        className={btnQuiet}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setMessage("Copied");
          } catch {
            setMessage("Select the link above to copy");
          }
        }}
      >
        {message}
      </button>
    </div>
  );
}

type Publication = { pid: string; title: string; draft: Draft; onClose: () => void; onCreated?: () => void };
export function PublishDialog({ pid, title, draft, onClose, onCreated }: Publication) {
  const [token, setToken] = useState("");
  const [locked, setLocked] = useState(false);
  const [comments, setComments] = useState(false);
  const [files, setFiles] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const includeFiles = draft.kind !== "cut" || !!(draft.snapshot.pdf || draft.snapshot.excel);
  return (
    <Dialog
      open
      title={token ? "Link created" : "Share outside the project"}
      onClose={() => {
        onClose();
      }}
    >
      {token ? (
        <div className="studio-form">
          <strong>{title}</strong>
          <LinkAddress token={token} />
          <p>Use Manage access to replace or revoke this link.{locked ? " Share the password separately." : ""}</p>
          <button className={btnPrimary} onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        <div className="studio-form">
          <p className="break-words font-semibold">{title}</p>
          <p className="rounded-xl bg-ply p-3 text-sm">
            Anyone with the link{locked ? " and password" : ""} can open this snapshot without signing in. The rest
            of the project stays private. No email will be sent.
          </p>
          <details>
            <summary>Preview what they’ll see</summary>
            <div className="my-2 space-y-3">
              <ResourcePreview resource={{ ...draft, comments, downloads: files }} />
            </div>
          </details>
          <form
            className="studio-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const form = new FormData(e.currentTarget);
              const passphrase = String(form.get("password") ?? "");
              if (locked && (passphrase.trim().length < 12 || new TextEncoder().encode(passphrase).length > 72)) {
                setError("Use at least 12 characters and no more than 72 bytes.");
                return;
              }
              setError("");
              setBusy(true);
              try {
                const next = await call<string>("share_resource", {
                  pid: Number(pid),
                  title: title.slice(0, 200),
                  ...(draft.kind === "quote" && draft.offerId
                    ? { category: "existing_quote", snapshot: { quoteId: draft.offerId } }
                    : draft.kind === "cut" && draft.sourceGuide
                      ? { category: "saved_cut", snapshot: { guideId: draft.sourceGuide, plan: draft.snapshot } }
                      : { category: draft.kind, snapshot: draft.snapshot }),
                  lifetime: Number(form.get("days")),
                  passphrase,
                  files,
                  feedback: comments,
                });
                if (!next) throw Error();
                setToken(next);
                onCreated?.();
                window.dispatchEvent(new Event(refresh));
              } catch {
                setError("Link not created. Check your sharing permissions, connection and file sizes.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Expires after
              <select name="days" defaultValue="7">
                {[1, 7, 14, 30, 90].map((d) => (
                  <option key={d} value={d}>
                    {d} {d === 1 ? "day" : "days"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
              Require a password
            </label>
            {locked && (
              <label>
                Link password
                <input
                  autoComplete="new-password"
                  name="password"
                  type="password"
                  minLength={12}
                  required
                  placeholder="At least 12 characters"
                />
              </label>
            )}
            {includeFiles && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={files} onChange={(e) => setFiles(e.target.checked)} />
                {draft.kind === "cut" ? "Include PDF and Excel downloads" : "Show download buttons"}
              </label>
            )}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />
              Allow comments
            </label>
            <p className="text-sm text-mute">
              People can still capture visible content. Revoking a link stops future access.
            </p>
            {error && <p role="alert">{error}</p>}
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy ? "Creating…" : "Create shared link"}
            </button>
          </form>
        </div>
      )}
    </Dialog>
  );
}

export function PublishButton({
  pid,
  title,
  prepare,
  label,
}: {
  pid: string;
  title: string;
  prepare: () => Draft | Promise<Draft>;
  label: string;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button
        type="button"
        className={btnQuiet + " print:hidden"}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          try {
            setDraft(await prepare());
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Link2 size={16} />
        {busy ? "Preparing…" : label}
      </button>
      {error && <p role="alert">Could not load this resource. Check your access and try again.</p>}
      {draft && <PublishDialog draft={draft} pid={pid} title={title} onClose={() => setDraft(undefined)} />}
    </>
  );
}

type Tab = "People" | "Links" | "Activity";
export function ManageAccess({
  pid,
  name,
  onPermission,
  focusDiscussion,
}: {
  pid: string;
  name: string;
  onPermission: (v: boolean) => void;
  focusDiscussion: string;
}) {
  const [info, setInfo] = useState<Summary>();
  const [offer, setOffer] = useState<Extract<Draft, { kind: "quote" }>>();
  const offerRequest = useRef(0);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("People");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    let live = true;
    const update = () => reload((n) => n + 1);
    window.addEventListener(refresh, update);
    call<Summary>("access_summary", { pid: Number(pid) })
      .then((data) => {
        if (!live) return;
        if (!data?.mode) throw Error();
        setInfo(data);
        onPermission(data.publish);
        setError("");
      })
      .catch(() => {
        if (live) {
          setInfo(undefined);
          setError("Could not check access. Reopen this project to retry.");
          onPermission(false);
        }
      });
    return () => {
      live = false;
      window.removeEventListener(refresh, update);
    };
  }, [pid, revision, onPermission]);
  useEffect(() => {
    if (focusDiscussion) {
      setTab("Links");
      setOpen(true);
    }
  }, [focusDiscussion]);
  async function previewOffer(id: string) {
    const request = ++offerRequest.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await getBackend()!
        .from("quotes")
        .select("snapshot")
        .eq("id", id)
        .eq("project_id", Number(pid))
        .eq("status", "sent");
      const snapshot = data?.[0]?.snapshot;
      if (error || !Array.isArray(snapshot?.quote?.lines) || !Array.isArray(snapshot?.documents)) throw Error();
      if (request === offerRequest.current) setOffer({ kind: "quote", offerId: id, snapshot });
    } catch {
      if (request === offerRequest.current)
        setError("Could not load the original quote. Reopen Manage access to check its status.");
    } finally {
      setBusy(false);
    }
  }
  async function perform(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
      const data = await call<Summary>("access_summary", { pid: Number(pid) });
      setInfo(data);
      onPermission(data.publish);
      setNotice(message);
    } catch {
      setError("Could not confirm the change. Reopen Manage access to check current permissions.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className={btnQuiet + " max-w-full flex-wrap py-2 print:hidden"}
        type="button"
        aria-label="Manage access"
        onClick={() => {
          setInfo(undefined);
          setOpen(true);
          setTab("People");
          setNotice("");
          reload((n) => n + 1);
        }}
      >
        <LockKeyhole size={16} />
        Manage access
        {info && (
          <span className="text-xs font-normal">
            {modes[info.mode]} · {info.links.length} active {info.links.length === 1 ? "link" : "links"}
          </span>
        )}
      </button>
      {open && (
        <Dialog
          open
          title="Manage access"
          onClose={() => {
            offerRequest.current++;
            setOpen(false);
            setOffer(undefined);
          }}
        >
          <div className="space-y-4 text-sm">
            <h4 className="break-words text-base font-semibold">{name}</h4>
            <div className="flex flex-wrap gap-1 rounded-xl bg-ply p-1">
              {(["People", "Links", "Activity"] as const).map((t, i) => {
                if (i === 2 && !info?.manage) return null;
                const Icon = [Users, Link2, History][i];
                return (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    className={
                      "inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-2 " +
                      (tab === t ? "bg-panel font-semibold shadow-sm" : "")
                    }
                    onClick={() => {
                      setNotice("");
                      setTab(t);
                    }}
                  >
                    <Icon size={15} />
                    {t}
                  </button>
                );
              })}
            </div>
            {error && <p role="alert">{error}</p>}
            {notice && (
              <p role="status" className="rounded-lg bg-saw-soft p-3">
                {notice}
              </p>
            )}
            {!info && !error && <p>Checking permissions…</p>}
            {info && tab === "People" && (
              <Audience
                key={info.version + "-" + info.people.map((p) => p.id).join(",")}
                info={info}
                busy={busy}
                save={(audience, people) =>
                  perform(
                    () => call("set_project_access", { pid: Number(pid), prior: info.version, audience, people }),
                    "Project access saved.",
                  )
                }
              />
            )}
            {info?.canMakePrivate && info.links.length > 0 && tab !== "Activity" && (
              <button
                type="button"
                className={btnQuiet}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Remove designer access and revoke all external links? Existing task assignments will remain.",
                    )
                  ) {
                    void perform(
                      () => call("make_private", { pid: Number(pid), prior: info.version }),
                      "Project is private. All external links revoked.",
                    );
                  }
                }}
              >
                Make private and revoke all links
              </button>
            )}
            {info && tab === "Links" && (
              <>
                <p>Links share individual snapshots. They work independently of project membership.</p>
                {!info.links.length && (
                  <p className="rounded-xl bg-ply p-4">
                    No active links. Choose Share on a cut guide, design, image or quote to create one.
                  </p>
                )}
                {!!info.offers?.length && (
                  <section className="space-y-2 border-t pt-3">
                    <strong>Pending quotes without a link</strong>
                    <p>
                      Review the original price and files before creating a new link. Changes to the project won’t
                      affect this quote.
                    </p>
                    {info.offers.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={btnQuiet}
                        disabled={busy}
                        onClick={() => void previewOffer(item.id)}
                      >
                        Reissue quote #{item.id} · {item.name || name}
                      </button>
                    ))}
                  </section>
                )}
                {info.links.map((link, i) => (
                  <section className="space-y-3 border-t py-3" key={link.token ?? i}>
                    <strong className="block break-words">{link.label}</strong>
                    <p>
                      {link.kind} · {link.locked ? "Password required" : "Anyone with the link"} · Expires{" "}
                      {new Date(link.expires).toLocaleString()}
                    </p>
                    <p>
                      Downloads {link.downloads ? "on" : "off"} · Comments {link.comments ? "on" : "off"}
                    </p>
                    {link.token && (
                      <>
                        <LinkAddress token={link.token} />
                        <div className="flex flex-wrap gap-2">
                          {[true, false].map((regenerate) => (
                            <button
                              type="button"
                              className={btnQuiet}
                              disabled={busy}
                              key={String(regenerate)}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    regenerate
                                      ? "Disable this address and start a new discussion? The password and expiry stay the same."
                                      : "Stop everyone using this link? The project and saved files will stay in place.",
                                  )
                                )
                                  return;
                                void perform(
                                  () =>
                                    call("change_link", {
                                      pid: Number(pid),
                                      current_token: link.token,
                                      regenerate,
                                    }),
                                  regenerate ? "Old link disabled. Copy the replacement below." : "Link revoked.",
                                );
                              }}
                            >
                              {regenerate ? "Regenerate link" : "Revoke link"}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {link.comments && link.token && (
                      <Discussion token={link.token} team focus={focusDiscussion === link.token} />
                    )}
                  </section>
                ))}
              </>
            )}
            {info && tab === "Activity" && (
              <>
                <p>Last 50 events. Signed-out viewers appear as guests.</p>
                {info.history.length === 0 && <p>No activity yet.</p>}
                {info.history.map((item, i) => (
                  <div key={i} className="break-words border-t pt-2">
                    <b>{item.event}</b> · {item.resource}
                    <p className="text-mute">
                      {item.actor || "Guest"} · {new Date(item.happened).toLocaleString()}
                    </p>
                  </div>
                ))}
              </>
            )}
          </div>
        </Dialog>
      )}
      {open && offer && (
        <PublishDialog
          pid={pid}
          draft={offer}
          title={"Quote · " + offer.snapshot.quote.projectName}
          onClose={() => setOffer(undefined)}
        />
      )}
    </>
  );
}

function Audience({
  info,
  busy,
  save,
}: {
  info: Summary;
  busy: boolean;
  save: (mode: string, people: { id: string; share: boolean }[]) => void;
}) {
  const [mode, setMode] = useState(info.mode);
  const [members, setMembers] = useState(info.people);
  const designers = members.filter((m) => m.role === "member" && !m.creator);
  return (
    <div className="studio-form">
      <div className="flex items-start gap-2">
        <ShieldCheck size={18} className="shrink-0" />
        <p>
          Private projects are visible to the shop owner and creator. Administrators manage non-private projects.
          Assigned workers only see their tasks.
        </p>
      </div>
      {info.manage ? (
        <label>
          Project access
          <select value={mode} onChange={(e) => setMode(e.target.value as Summary["mode"])}>
            {Object.entries(modes).map(([v, label]) => (
              <option value={v} key={v} disabled={v === "private" && info.canMakePrivate === false}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>{modes[mode]} · Ask a project manager to change permissions.</p>
      )}
      {info.manage && mode !== "private" && (
        <>
          <p>
            {mode === "selected"
              ? "Choose which designers may edit this project."
              : "All company designers may edit this project."}{" "}
            Editors can see costs. Sharing outside the company requires separate permission.
          </p>
          {!designers.length && (
            <p>Invite a designer under Shop → Team using their verified email or account ID.</p>
          )}
          {designers.map((person) => (
            <div key={person.id} className="rounded-xl bg-ply p-3">
              <label className="flex items-center gap-2 break-all">
                <input
                  type="checkbox"
                  disabled={mode === "company"}
                  checked={mode === "company" || person.included}
                  onChange={(e) =>
                    setMembers(
                      members.map((m) => (m === person ? { ...m, included: e.target.checked, share: false } : m)),
                    )
                  }
                />
                {person.name ? person.name + " · " + person.id : person.id}
              </label>
              {(mode === "company" || person.included) && (
                <label className="mt-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={person.share}
                    onChange={(e) =>
                      setMembers(members.map((m) => (m === person ? { ...m, share: e.target.checked } : m)))
                    }
                  />
                  Can create and revoke external links
                </label>
              )}
            </div>
          ))}
        </>
      )}
      {info.links.length > 0 && (
        <p className="rounded-xl bg-ply p-3">
          Changing membership leaves {info.links.length} external {info.links.length === 1 ? "link" : "links"}{" "}
          active. Revoke them under Links.
        </p>
      )}
      {info.manage && (
        <button
          type="button"
          disabled={busy}
          className={btnPrimary}
          onClick={() =>
            save(
              mode,
              designers.filter((p) => mode === "company" || p.included).map(({ id, share }) => ({ id, share })),
            )
          }
        >
          Save changes
        </button>
      )}
    </div>
  );
}
