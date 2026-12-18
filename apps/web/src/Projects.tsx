import { useState, type ReactNode } from "react";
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

export function ProjectsScreen({
  guide, guiding,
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
  guide: ReactNode;
  guiding: boolean;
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
      {!guiding && <div className="flex items-center justify-between gap-3">
        <h1>Projects</h1>
        <button className={btnQuiet} onClick={onQuickCut}>
          Quick cut list
        </button>
      </div>}
      {guide}
      {!guiding && <>
      <div className="project-shortcuts">
        <button onClick={()=>choose("import")}>Import Cabinet Vision</button>
        <button onClick={()=>choose("design")}>Design with AI</button>
        <button onClick={()=>choose("tasks")}>Plan team work</button>
        <button onClick={()=>choose("present")}>Share an existing design</button>
        <button onClick={() => choose("manual")}>
          Enter pieces manually
        </button>
        <button onClick={onMaterials}>
          Manage materials
        </button>
      </div>
      <a className="mt-3 inline-block font-semibold underline underline-offset-4" href="?examples">Explore examples</a>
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
      </>}
    </div>
  );
}
