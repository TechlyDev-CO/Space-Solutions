import { readLink } from "../access/api";
import { sampleToken, sampleView, threadKey, withViews } from "./sample-view";
import { useEffect, useRef, useState } from "react";
import { getBackend } from "../backend";
import { btnPrimary, btnQuiet } from "../ui/cls";

export type Message = { author: string; team: boolean; body: string; sent: string };
type Waiting = { token: string; id: string; name: string; body: string };
const enabled = (tok: string) => sampleView(tok)?.feedback === true;
const localMessages = (tok: string): Message[] => JSON.parse(localStorage.getItem(threadKey(tok)) ?? "[]");

export function WaitingForReply({
  projects,
  onOpen,
}: {
  projects: { id: string; name: string }[];
  onOpen: (id: string, token: string) => void;
}) {
  const [rows, setRows] = useState<Waiting[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    async function read() {
      const db = getBackend();
      if (db) {
        const { data, error } = await db.rpc("awaiting_reply", {});
        if (error) throw Error();
        return (data as Waiting[]).filter((row) => projects.some((p) => p.id === row.id));
      }
      return projects.flatMap(({ id, name }) => {
        const tok = sampleToken(id);
        const last = tok && enabled(tok) ? localMessages(tok).at(-1) : null;
        return last && !last.team ? [{ id, name, token: tok, body: last.body.slice(0, 140) }] : [];
      });
    }
    read()
      .then((result) => {
        if (active) {
          setRows(result);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [projects]);
  if (error) return <p role="alert">Could not check client replies. Refresh to try again.</p>;
  if (!rows.length) return null;
  return (
    <section className="studio-panel">
      <h3 className="font-semibold">Waiting for your reply</h3>
      {rows.map((row) => (
        <button
          className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left"
          key={row.id}
          onClick={() => onOpen(row.id, row.token)}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <strong>{row.name}</strong> · {row.body}
          </span>
          <span className="underline">View discussion</span>
        </button>
      ))}
    </section>
  );
}

export function Discussion({
  token,
  team = false,
  passphrase = "",
  focus = false,
  example,
}: {
  token: string;
  team?: boolean;
  passphrase?: string;
  focus?: boolean;
  example?: { messages: Message[]; post: (message: Message) => void };
}) {
  const [saved, setMessages] = useState<Message[] | null>();
  const messages = example?.messages ?? saved;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const counter = useRef(0);
  const target = useRef<HTMLElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (focus && messages && !focused.current) {
      target.current?.scrollIntoView({ block: "start" });
      focused.current = true;
    }
  }, [focus, messages]);
  const backend = example ? null : getBackend();
  async function refresh() {
    if (example) return;
    const current = ++counter.current;
    try {
      const response = backend
        ? { data: await readLink<Message[] | null>(token, passphrase, "thread", "", "", team), error: null }
        : { data: enabled(token) ? localMessages(token) : null, error: null };
      if (response.error || (response.data && !Array.isArray(response.data))) throw Error();
      if (current === counter.current) {
        setMessages(response.data as Message[] | null);
        setError("");
      }
    } catch {
      if (current === counter.current) setError("Could not load messages. Refresh to try again.");
    }
  }
  useEffect(() => {
    void refresh();
    return () => {
      counter.current++;
    };
  }, [token]);
  if (messages === undefined && !error) return null;
  if (messages === null && !error)
    return team && !focus ? null : <p role="alert">Discussion unavailable or link expired.</p>;
  return (
    <section ref={target} id="discussion" className="scroll-mt-24 studio-panel space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Design discussion</h2>
        {!example && (
          <button className={btnQuiet} disabled={busy} onClick={() => void refresh()}>
            Refresh messages
          </button>
        )}
      </div>
      <p className="text-sm text-mute">
        {example
          ? "Practice conversation · Only you can see these messages."
          : "Anyone with this link can read and post. Guest names are unverified. Keep private details out of the conversation."}
      </p>
      {messages?.length === 0 && <p>No comments yet. Ask a question or suggest a change.</p>}
      <ol className="space-y-3">
        {messages?.map((message, i) => (
          <li
            key={i}
            className={"max-w-[92%] rounded-xl p-3 " + (message.team ? "ml-auto bg-saw-soft" : "bg-ply")}
          >
            <div className="mb-1 text-sm">
              <strong>{message.team ? "Project team" : "Guest · " + message.author}</strong> ·{" "}
              <time dateTime={message.sent}>{new Date(message.sent).toLocaleString()}</time>
            </div>
            <p className="whitespace-pre-wrap">{message.body}</p>
          </li>
        ))}
      </ol>
      {error && <p role="alert">{error}</p>}
      {messages && messages.length >= 100 ? (
        <p>This discussion is full. Ask the designer for a new link.</p>
      ) : (
        messages && (
          <form
            className="studio-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fields = new FormData(form);
              const sender = team ? "Project team" : String(fields.get("name")).trim();
              const message = String(fields.get("comment")).trim();
              if (!message || !sender) {
                setError("Complete all fields before sending.");
                return;
              }
              setBusy(true);
              try {
                if (example) {
                  example.post({ author: sender, team, body: message, sent: new Date().toISOString() });
                  setError("");
                } else if (backend) {
                  const data = await readLink(token, passphrase, "comment", sender, message, team);
                  if (!Array.isArray(data)) throw Error();
                } else {
                  await withViews(() => {
                    const current = localMessages(token);
                    if (!enabled(token) || current.length >= 100) throw Error();
                    localStorage.setItem(
                      threadKey(token),
                      JSON.stringify([
                        ...current,
                        { author: sender, team, body: message, sent: new Date().toISOString() },
                      ]),
                    );
                  });
                }
                form.reset();
                await refresh();
              } catch {
                setError("Message not sent. Check the link or refresh the discussion.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {!team && (
              <label>
                Your name
                <input name="name" required maxLength={60} />
              </label>
            )}
            <label>
              {team ? "Reply to everyone with this link" : "Comment"}
              <textarea required name="comment" rows={3} maxLength={1000} />
            </label>
            <button className={btnPrimary + " self-start"} disabled={busy}>
              {team ? "Send reply" : "Post comment"}
            </button>
          </form>
        )
      )}
    </section>
  );
}
