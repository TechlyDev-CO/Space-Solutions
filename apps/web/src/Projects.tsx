import { useState, type ReactNode } from "react";
import type { ClientRecord, ProjectRecord } from "./model";
import type { JobBook } from "./book";
import { Dialog } from "./ui/Dialog";
import { btnPrimary } from "./ui/cls";
import { ArrowRightIcon, BoxIcon, ChevronRightIcon, CuboidIcon, FolderIcon, GridIcon, ImageIcon, ListChecksIcon, PlusIcon, SearchIcon, SparklesIcon, UploadIcon } from "./lib/icons";
import { CabinetArt } from "./WelcomeArt";

export type Start = "import" | "design" | "manual" | "tasks" | "present";
const choices = {
  design: ["Design cabinets", "Start with wall measurements. AI suggestions are optional.", CuboidIcon],
  import: ["Import Cabinet Vision", "Load a CUT, Collada or CSV file.", UploadIcon],
  manual: ["Enter pieces manually", "Start with an empty list or spreadsheet.", BoxIcon],
  present: ["Share an existing design", "Add drawings or images from another tool.", ImageIcon],
  tasks: ["Plan team work", "Create a task list for the shop.", ListChecksIcon],
} as const;

export function ProjectsScreen({
  guide, guiding, onGuide, currentId,
  clients,
  groups,
  sample,
  onOpen,
  onCreate,
  onReset,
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
  currentId: string;
  onGuide: (active: boolean) => void;
  onQuickCut: () => void;
}) {
  const [query, search] = useState("");
  const [creating, setCreating] = useState(false);
  const [start, choose] = useState<Start | null>(null);
  const [clientId, pick] = useState("");
  const projects = groups.flatMap(({ client, projects }) => projects.map((job) => ({ ...job, client })));
  const filtered = projects.filter(({ client, project }) =>
    [client.name, project.name, book.details[project.id]?.joistReference].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const current = projects.find(({ project }) => project.id === currentId) ?? projects[0];
  const count = (id: string) => (book.parts[id] ?? []).reduce((n, p) => n + p.qty, 0);
  function close() {
    setCreating(false);
    choose(null);
    pick("");
  }
  function option(id: Start) {
    const [label, hint, Icon] = choices[id];
    return (
      <button className="start-option" onClick={() => choose(id)}>
        <Icon />
        <span><strong>{label}</strong><small>{hint}</small></span>
        <ChevronRightIcon />
      </button>
    );
  }
  if (guiding) return (
    <div className="mx-auto w-full max-w-5xl">
      <button className="min-h-11 font-medium text-saw-ink" onClick={() => onGuide(false)}>← Projects</button>
      {guide}
    </div>
  );
  const quantity = current ? count(current.project.id) : 0;
  return (
    <div className="projects mx-auto w-full max-w-5xl">
      <div className="project-heading">
        <h1>Projects</h1>
        <button className="quick-cut" onClick={onQuickCut}><GridIcon /> Quick cut list</button>
        <button className="new-project" onClick={() => setCreating(true)}><PlusIcon /> New project</button>
      </div>
      <section className="project-feature">
        <div>
          <p className="feature-label">{current ? "Continue working" : "Cabinet Studio"}</p>
          <h2>{current?.project.name ?? "Start your first project"}</h2>
          <p className="feature-info">
            {current ? [
              current.client.name !== current.project.name && current.client.name,
              quantity > 0 && quantity + (quantity === 1 ? " piece" : " pieces"),
              current.line.split(" · ")[0],
            ].filter(Boolean).join("  ·  ") : "Design a cabinet run, import a file or enter your pieces."}
          </p>
          <button onClick={() => current ? onOpen(current.client.id, current.project.id) : setCreating(true)}>
            {current ? "Open project" : "Get started"} <ArrowRightIcon />
          </button>
        </div>
        <CabinetArt />
      </section>
      {projects.length > 0 && (
        <section>
          <div className="project-toolbar">
            <h2>All projects <span>{projects.length}</span></h2>
            <label>
              <SearchIcon />
              <input type="search" aria-label="Search projects" placeholder="Search projects, clients or Joist #" value={query} onChange={(e) => search(e.target.value)} />
            </label>
          </div>
          <ul className="project-list">
            {filtered.map(({ client, project, line }) => {
              const pieces = count(project.id);
              const reference = book.details[project.id]?.joistReference;
              const quote = book.quotes.filter((q) => q.projectId === project.id).at(-1);
              return (
                <li key={project.id}>
                  <button aria-label={`Open ${project.name} ${line} · ${client.name}${reference ? " · Joist #" + reference : ""}`} onClick={() => onOpen(client.id, project.id)}>
                    {project.cover ? <img src={project.cover} alt="" /> : <span className="folder"><FolderIcon className="size-5" /></span>}
                    <span>
                      <strong>{project.name}</strong>
                      <small>{client.name === project.name ? line.split(" · ").slice(0, 2).join(" · ") : client.name}</small>
                    </span>
                    <span className="method">{reference ? "Joist #" + reference : client.name === project.name ? "" : line}</span>
                    <span className="stage" data-active={!!(pieces || quote || reference)}>
                      {reference ? <span className="mobile-reference">Joist #{reference}</span> : null}
                      {quote ? "Quote " + quote.status : pieces ? pieces + (pieces === 1 ? " piece" : " pieces") : "New"}
                    </span>
                    <ChevronRightIcon className="size-4" />
                  </button>
                </li>
              );
            })}
            {!filtered.length && <li className="p-6 text-mute">No projects match your search. <button className="underline" onClick={() => search("")}>Clear search</button></li>}
          </ul>
        </section>
      )}
      {sample && (
        <p className="mt-4 text-sm text-mute">
          Sample workspace · Saved in this browser only.{" "}
          <button className="underline" onClick={onReset}>Reset sample</button>
        </p>
      )}
      <Dialog open={creating} title={start ? choices[start][0] : "New project"} onClose={close}>
        {!start ? (
          <div className="grid gap-2">
            {option("design")}
            {option("import")}
            {option("manual")}
            <button className="start-option" onClick={() => onGuide(true)}>
              <SparklesIcon />
              <span><strong>Guided setup</strong><small>Describe the job and work through it step by step.</small></span>
              <ChevronRightIcon />
            </button>
            <details>
              <summary className="text-sm text-mute">More options</summary>
              <div className="grid gap-2">{option("present")}{option("tasks")}</div>
            </details>
          </div>
        ) : (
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
            <button type="button" className="self-start text-sm font-medium text-saw-ink" onClick={() => choose(null)}>← Change starting point</button>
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
