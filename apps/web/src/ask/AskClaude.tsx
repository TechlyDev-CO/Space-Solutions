import { MODEL } from "./model";
import { useRef, useState, type FormEvent } from "react";
import type { Material, Settings } from "@cabinet-studio/settings";
import { callCommand, commandTools, type JobPart, type ShopSession } from "@cabinet-studio/shop";
import { sessionFromShop, writeback, type ShopWriteback } from "./session";

const KEY = "cabinet-studio-claude-key";
const CHAT = "cabinet-studio-claude-chat";

interface ShownMessage {
  role: "user" | "assistant";
  text: string;
  tools?: Array<{ name: string; status: string }>;
}

interface Pending {
  name: string;
  args: Record<string, unknown>;
}

interface Attachment {
  name: string;
  note: string;
  image?: { mediaType: string; data: string };
}

function loadKey() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function loadChat(): ShownMessage[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT) ?? "[]") as ShownMessage[];
    return Array.isArray(parsed) ? parsed.slice(-40) : [];
  } catch {
    return [];
  }
}

function saveChat(messages: ShownMessage[]) {
  localStorage.setItem(CHAT, JSON.stringify(messages.slice(-40)));
}

async function readFile(file: File): Promise<Attachment> {
  if (file.type.startsWith("image/") && file.size < 4_000_000) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { name: file.name, note: `Image attached: ${file.name}`, image: { mediaType: file.type, data } };
  }
  const textName = /\.(txt|csv|json|cut|md|xml|dxf)$/i.test(file.name);
  if (file.size < 200_000 && (textName || /text|json|csv|xml/.test(file.type))) {
    const text = await file.text();
    return { name: file.name, note: `File ${file.name}:\n${text}` };
  }
  return { name: file.name, note: `File attached by name only: ${file.name}. Its contents were not read.` };
}

interface AskClaudeProps {
  projects: Array<{ id: string; name: string; customer: string }>;
  parts: Record<string, JobPart[]>;
  materials: Material[];
  settings: Settings | null;
  locks: string[];
  openJobId: string;
  onWrite: (change: ShopWriteback) => void;
  onClose: () => void;
}

/** Conversation with Claude. The tools are the same list the MCP server exposes. */
export function AskClaude(props: AskClaudeProps) {
  const [messages, setMessages] = useState<ShownMessage[]>(loadChat);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [key, setKey] = useState(loadKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const api = useRef<Array<{ role: "user" | "assistant"; content: unknown }>>([]);
  const session = useRef<ShopSession | null>(null);
  const baseline = useRef<ShopSession | null>(null);
  const stop = useRef<AbortController | null>(null);

  function remember(next: ShownMessage[]) {
    setMessages(next);
    saveChat(next);
  }

  function snapshot() {
    return sessionFromShop({
      projects: props.projects,
      parts: props.parts,
      materials: props.materials,
      settings: props.settings,
      locks: props.locks,
      files: files.map((file) => file.name),
      openJobId: props.openJobId,
    });
  }

  function persist(next: ShopSession) {
    const before = baseline.current ?? next;
    props.onWrite(writeback(before, next, props.materials));
    baseline.current = JSON.parse(JSON.stringify(next)) as ShopSession;
  }

  async function run(userContent: unknown, shown: ShownMessage) {
    const apiKey = key.trim();
    if (!apiKey) {
      setError("Add your Claude API key. It stays in this browser and is not saved to the shop.");
      return;
    }
    setError("");
    setBusy(true);
    const nextShown = [...messages, shown];
    remember(nextShown);
    api.current = [...api.current, { role: "user", content: userContent }];
    if (!session.current) {
      session.current = snapshot();
      baseline.current = JSON.parse(JSON.stringify(session.current)) as ShopSession;
    }
    const control = new AbortController();
    stop.current = control;
    try {
      const answer = await talk(apiKey, systemPrompt(props), api.current, session.current, control.signal);
      session.current = answer.session;
      api.current = answer.history;
      if (!answer.pending) persist(answer.session);
      setPending(answer.pending);
      remember([...nextShown, { role: "assistant", text: answer.text || (answer.pending ? "This needs your approval." : ""), tools: answer.tools }]);
    } catch (caught) {
      if (!(caught instanceof DOMException && caught.name === "AbortError")) {
        setError(caught instanceof Error ? caught.message : "Claude did not answer.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text && files.length === 0) return;
    const notes = files.map((file) => file.note).join("\n\n");
    const body = [text, notes].filter(Boolean).join("\n\n");
    const content = files.some((file) => file.image)
      ? [
          ...files.filter((file) => file.image).map((file) => ({ type: "image", source: { type: "base64", media_type: file.image!.mediaType, data: file.image!.data } })),
          { type: "text", text: body },
        ]
      : body;
    setDraft("");
    setFiles([]);
    await run(content, { role: "user", text: text || files.map((file) => file.name).join(", ") });
  }

  async function decide(approved: boolean) {
    if (!pending || !session.current) return;
    const waiting = pending;
    setPending(null);
    if (!approved) {
      await run(`The person declined ${waiting.name}.`, { role: "user", text: `Declined ${waiting.name}.` });
      return;
    }
    const outcome = callCommand(session.current, waiting.name, { ...waiting.args, approved: true }, "claude");
    session.current = outcome.session;
    if (outcome.ok) persist(outcome.session);
    await run(`The person approved ${waiting.name}. Result: ${JSON.stringify(outcome.result)}`, { role: "user", text: `Approved ${waiting.name}.` });
  }

  return (
    <aside className="ask-panel" aria-label="Ask Claude">
      <header className="flex items-center gap-2 border-b border-edge px-3 py-2">
        <h2 className="text-lg font-semibold">Ask Claude</h2>
        <button type="button" className="ml-auto min-h-11 rounded-full px-3 text-sm" onClick={() => { api.current = []; session.current = null; baseline.current = null; setPending(null); remember([]); }}>New chat</button>
        <button type="button" className="min-h-11 rounded-full px-3 text-sm" onClick={props.onClose}>Close</button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 py-3">
        {messages.length === 0 ? <p className="text-sm text-mute">Ask about this job. A change waits for approval.</p> : null}
        {messages.map((message, index) => (
          <article key={`${message.role}-${index}`} className={`rounded-card border border-edge px-3 py-2 ${message.role === "user" ? "bg-ply" : "bg-panel"}`}>
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.tools?.length ? <p className="mt-1 text-[13px] text-mute">{message.tools.map((tool) => `${tool.name} (${tool.status})`).join(", ")}</p> : null}
          </article>
        ))}
        {pending ? (
          <div className="rounded-card border border-saw bg-saw-soft px-3 py-2">
            <p className="font-medium">Approve {pending.name}?</p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="min-h-11 rounded-full bg-saw px-4 font-semibold text-white" onClick={() => void decide(true)}>Approve</button>
              <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={() => void decide(false)}>Not now</button>
            </div>
          </div>
        ) : null}
        {error ? <p className="text-sm text-warn">{error}</p> : null}
      </div>
      <form className="flex flex-col gap-2 border-t border-edge px-3 py-3" onSubmit={(event) => void send(event)}>
        {files.length ? <p className="text-[13px] text-mute">{files.map((file) => file.name).join(", ")}</p> : null}
        <textarea className="min-h-20 rounded-card border border-edge bg-panel px-3 py-2" aria-label="Message" placeholder="Add 6 shelves 14 x 36, in White" value={draft} onChange={(event) => setDraft(event.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-11 cursor-pointer items-center rounded-full border border-edge px-4">
            Attach
            <input
              className="sr-only"
              type="file"
              multiple
              aria-label="Attach files"
              onChange={(event) => {
                const list = [...(event.target.files ?? [])];
                event.target.value = "";
                void Promise.all(list.map(readFile)).then((read) => setFiles((current) => [...current, ...read]));
              }}
            />
          </label>
          {busy ? <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={() => stop.current?.abort()}>Stop</button> : <button type="submit" className="min-h-11 rounded-full bg-saw px-4 font-semibold text-white" disabled={!draft.trim() && files.length === 0}>Send</button>}
        </div>
        <label className="flex flex-col gap-1 text-[13px] text-mute">
          Claude API key, kept in this browser
          <input
            type="password"
            autoComplete="off"
            className="min-h-11 rounded-card border border-edge bg-panel px-3"
            aria-label="Claude API key"
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              localStorage.setItem(KEY, event.target.value.trim());
            }}
          />
        </label>
      </form>
    </aside>
  );
}

function systemPrompt(props: AskClaudeProps) {
  const open = props.projects.find((project) => project.id === props.openJobId);
  return [
    "You are Ask Claude inside Cabinet Studio, a cabinet shop app.",
    "Use the tools to read and change the shop. Do not invent prices. A blank price is Price needed, never zero.",
    "A .cvj file has no part list and is refused. Collada (.dae) and CUT files can be imported. Design, render, and CAD tools only queue work for the paired PC.",
    "Writes wait until the person approves them. Use job ids from jobs.list. Do not invent a job id.",
    "A blank price stays Price needed. Do not invent a thickness for a new material.",
    open ? `The open job is ${open.name} for ${open.customer}. Its id is ${open.id}.` : "No job is open. Use jobs.list.",
  ].join(" ");
}

interface ApiBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

async function talk(
  apiKey: string,
  system: string,
  history: Array<{ role: "user" | "assistant"; content: unknown }>,
  start: ShopSession,
  signal: AbortSignal,
) {
  let session = start;
  const messages = [...history];
  const tools: Array<{ name: string; status: string }> = [];
  let text = "";
  let pending: Pending | null = null;
  for (let round = 0; round < 6; round += 1) {
    const data = await post(apiKey, system, messages, signal);
    const content = (data.content ?? []) as ApiBlock[];
    messages.push({ role: "assistant", content });
    text = content.filter((block) => block.type === "text").map((block) => block.text ?? "").join("\n");
    const uses = content.filter((block) => block.type === "tool_use");
    if (uses.length === 0) break;
    const results: Array<{ type: "tool_result"; tool_use_id: string; content: string }> = [];
    let waiting = false;
    for (const use of uses) {
      if (waiting) {
        results.push({ type: "tool_result", tool_use_id: use.id ?? "", content: "Not run. Waiting on an earlier approval." });
        continue;
      }
      const args = { ...(use.input ?? {}) };
      delete args.approved;
      delete args.who;
      const outcome = callCommand(session, use.name ?? "", args, "claude");
      session = outcome.session;
      if (outcome.pending) {
        pending = { name: outcome.pending.command, args: outcome.pending.args };
        tools.push({ name: use.name ?? "", status: "waiting" });
        results.push({ type: "tool_result", tool_use_id: use.id ?? "", content: "Waiting for the person to approve this." });
        waiting = true;
        continue;
      }
      tools.push({ name: use.name ?? "", status: outcome.ok ? "done" : "failed" });
      results.push({ type: "tool_result", tool_use_id: use.id ?? "", content: JSON.stringify(outcome.result).slice(0, 20000) });
    }
    messages.push({ role: "user", content: results });
    if (pending) break;
  }
  return { text, tools, session, pending, history: messages };
}

async function post(apiKey: string, system: string, messages: Array<{ role: string; content: unknown }>, signal: AbortSignal) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4096,
      system,
      tools: commandTools().map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema })),
      messages,
    }),
  });
  const data = (await response.json()) as { content?: ApiBlock[]; error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message || "Claude did not answer.");
  return data;
}
