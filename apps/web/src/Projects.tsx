import { useState } from "react";
import type { ClientRecord, ProjectRecord } from "./model";
import type { JobBook } from "./book";
import { Dialog } from "./ui/Dialog";
import { btnPrimary, btnQuiet } from "./ui/cls";
import { FolderIcon } from "./lib/icons";

export type Start = "import" | "design" | "manual" | "tasks" | "present";
const choices = {
  import: ["Import Cabinet Vision", "Bring in a CUT, Collada or CSV export."],
  design: ["Design with AI", "Turn wall measurements into a cabinet run."],
  tasks: ["Plan team work","Start with a task list."],
  present: ["Share an existing design","Start with images from your own tools."],
  manual: ["Enter pieces manually", "Start with a blank cut list."],
};

function Diagram({ cut }: { cut: boolean }) {
  return (
    <svg
      viewBox="0 0 170 130"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
    >
      {cut ? (
        <g transform="translate(22 3) rotate(10 65 65)">
          <path d="M4 20h119v85H4z" fill="#ecddc4" />
          <path d="M9 25h34v75H9zM48 25h34v75H48z" fill="#d0aa72" />
          <path d="M87 25h31v22H87zM87 52h31v22H87zM87 79h31v21H87z" fill="#fff9ee" />
          <path d="M4 14V8m0 3h119m0-3v6M45.5 18v91M84.5 18v91" strokeDasharray="3 2" />
          <path d="M24 42v41l-4-5m4 5 4-5M65 42v41l-4-5m4 5 4-5" />
        </g>
      ) : (
        <g>
          <path d="m22 34 44-21 82 20-45 22z" fill="#e1efe4" />
          <path d="M22 34v68l81 21V55z" fill="#a5c9b8" />
          <path d="m103 55 45-22v67l-45 23z" fill="#6ba68c" />
          <path d="M28 42v55l32 8V50zm38 10v55l31 8V60z" fill="#f3f9f4" />
          <path d="m28 68 32 8m-7 1v9m20-5v9M66 13v-6m82 26v-7m0 0L66 7" />
          <path d="m13 12 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}

export function ProjectsScreen({
  clients,
  groups,
  sample,
  onOpen,
  onCreate,
  onReset,
  onMaterials,
  onQuickCut,
  book,
  busy,
}: {
  groups: Array<{ client: ClientRecord; projects: Array<{ project: ProjectRecord; line: string }> }>;
  clients: ClientRecord[];
  book: JobBook;
  sample: boolean;
  busy: boolean;
  onOpen: (clientId: string, projectId: string) => void;
  onCreate: (clientId: string, name: string, start: Start, customer: string) => Promise<void>;
  onReset: () => void;
  onMaterials: () => void;
  onQuickCut: () => void;
}) {
  const [query, search] = useState("");
  const [start, choose] = useState<Start | null>(null);
  const [clientId, pick] = useState("");
  const projects = groups.flatMap(({ client, projects }) => projects.map((job) => ({ ...job, client })));
  const filtered = projects.filter(({ client, project }) =>
    (client.name + " " + project.name).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="projects mx-auto w-full max-w-5xl">
      <div className="flex items-center justify-between gap-3">
        <h1>Projects</h1>
        <button className={btnQuiet} onClick={onQuickCut}>
          Quick cut list
        </button>
      </div>
      <p className="mt-2 text-mute">Start with a design, a few measurements or a task for your team.{" "}
        <a className="font-semibold underline underline-offset-4" href="?examples">Explore examples</a></p>
      <div className="launchers">
        {(["import", "design"] as const).map((mode) => (
          <button key={mode} onClick={() => choose(mode)}>
            <span>
              <strong>{choices[mode][0]}</strong>
              {choices[mode][1]}
              <b aria-hidden="true">↗</b>
            </span>
            <Diagram cut={mode === "import"} />
          </button>
        ))}
      </div>
      <div className="project-shortcuts">
        <button onClick={()=>choose("tasks")}>Plan team work</button>
        <button onClick={()=>choose("present")}>Share an existing design</button>
        <button onClick={() => choose("manual")}>
          Enter pieces manually
        </button>
        <button onClick={onMaterials}>
          Manage materials
        </button>
      </div>
      <section className="mt-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            Your projects <span className="text-mute">{filtered.length}</span>
          </h2>
          <input
            type="search"
            aria-label="Search projects"
            className="studio-input"
            placeholder="Search by project or client"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        </div>
        <ul className="project-list">
          {filtered.map(({ client, project, line }) => {
            const count = (book.parts[project.id] ?? []).reduce((n, p) => n + p.qty, 0);
            const quote = book.quotes.filter((q) => q.projectId === project.id).at(-1);
            return (
              <li key={project.id}>
                <button
                  aria-label={`${projects[0]?.project.id === project.id ? "Next up · " : ""}Open ${project.name} ${line}`}
                  onClick={() => onOpen(client.id, project.id)}
                >
                  {project.cover ? (
                    <img src={project.cover} alt="" />
                  ) : (
                    <span className="folder">
                      <FolderIcon className="size-5" />
                    </span>
                  )}
                  <span>
                    <strong>{project.name}</strong>
                    <small>{client.name}</small>
                  </span>
                  <span className="method">{line}</span>
                  <span className="stage">
                    {quote ? "Quote " + quote.status : count ? count + " piece" + (count === 1 ? "" : "s") : "New"}
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            );
          })}
          {!filtered.length && (
            <li className="p-6 text-mute">
              {query
                ? "No matching projects. Try a client name."
                : "Choose a starting point above to create your first project."}
            </li>
          )}
        </ul>
        {sample && (
          <p className="mt-4 text-sm text-mute">
            Sample workspace · Saved in this browser only.{" "}
            <button className="underline" onClick={onReset}>
              Reset sample
            </button>
          </p>
        )}
      </section>
      <Dialog open={!!start} title={start ? choices[start][0] : ""} onClose={() => choose(null)}>
        {start && (
          <form
            className="studio-form"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const name = String(data.get("project")).trim();
              const customer = String(data.get("customer") ?? "").trim();
              if (name && (clientId || customer)) void onCreate(clientId, name, start, customer);
            }}
          >
            <label>
              Project name
              <input name="project" placeholder="Pantry cabinets" required maxLength={120} />
            </label>
            <label>
              Client
              <select value={clientId} onChange={(e) => pick(e.target.value)}>
                <option value="">New client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {!clientId && (
              <label>
                Client name
                <input name="customer" required maxLength={120} />
              </label>
            )}
            <button className={btnPrimary} disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </button>
          </form>
        )}
      </Dialog>
    </div>
  );
}
