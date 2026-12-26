import { useMemo, useState, type ReactNode } from "react";
import type { ClientRecord, ProjectRecord } from "./model";
import type { JobBook } from "./book";
import { Dialog } from "./ui/Dialog";
import { btnPrimary } from "./ui/cls";
import {
  BoxIcon,
  ChevronRightIcon,
  CuboidIcon,
  FolderIcon,
  GridIcon,
  ImageIcon,
  ListChecksIcon,
  SearchIcon,
  SparklesIcon,
  UploadIcon,
} from "./lib/icons";
import { stageFor, stages, sampleImage } from "./job/pipeline";
import type { ProjectSurface } from "./job/JobFlow";
import type { JobRun } from "./job/run-job";
import Calendar from "lucide-react/icons/calendar-check";
import Ruler from "lucide-react/icons/ruler";
import Review from "lucide-react/icons/message-square-text";
import { Elevation } from "./job/Elevation";
import { CabinetArt } from "./WelcomeArt";
import { usd } from "./job/money";

export type Start = "import" | "design" | "manual" | "tasks" | "present";
const choices = {
  design: ["Design cabinets", "Start with wall measurements. AI suggestions are optional.", CuboidIcon],
  import: ["Import Cabinet Vision", "Load a CUT, Collada or CSV file.", UploadIcon],
  manual: ["Enter pieces manually", "Start with an empty list or spreadsheet.", BoxIcon],
  present: ["Share an existing design", "Add drawings or images from another tool.", ImageIcon],
  tasks: ["Plan team work", "Create a task list for the shop.", ListChecksIcon],
} as const;

export function ProjectsScreen({
  guide,
  guiding,
  onGuide,
  currentId,
  creating,
  setCreating,
  clients,
  groups,
  sample,
  savedSites,
  onOpen,
  onCreate,
  onReset,
  onQuickCut,
  book,
  busy,
}: {
  guide: ReactNode;
  creating: boolean;
  setCreating: (value: boolean) => void;
  guiding: boolean;
  groups: Array<{ client: ClientRecord; projects: Array<{ project: ProjectRecord; line: string; run: () => JobRun }> }>;
  clients: ClientRecord[];
  book: JobBook;
  sample: boolean;
  savedSites?: import("./shop-saves").SaveStatus["savedSites"];
  busy: boolean;
  onOpen: (clientId: string, projectId: string, view?: ProjectSurface) => void;
  onCreate: (clientId: string, name: string, start: Start, customer: string) => Promise<void>;
  onReset: () => void;
  currentId: string;
  onGuide: (active: boolean) => void;
  onQuickCut: () => void;
}) {
  const [query, search] = useState("");
  const [stage, filter] = useState<keyof typeof stages>("all");
  const [start, choose] = useState<Start | null>(null);
  const [clientId, pick] = useState("");
  const projects = useMemo(
    () =>
      groups.flatMap(({ client, projects }) =>
        projects.map(({ project, line, run }) => {
          const id = project.id;
          const details = book.details[id];
          const pieces = (book.parts[id] ?? []).reduce((n, p) => n + p.qty, 0);
          const quote = book.quotes.filter((q) => q.projectId === id).at(-1);
          const needsVerification = !!pieces && !!details?.savedGuide?.materialKey;
          const result = pieces && !needsVerification ? run() : null;
          const sheets = result?.groups.reduce((sum, g) => sum + g.sheetCount, 0) ?? 0;
          const stock = result?.groups.map((group) => group.label).join(" · ");
          const cover =
            book.documents.filter((d) => d.projectId === id && d.image && d.kind === "render").at(-1)?.image ??
            (sample ? sampleImage(id) : undefined) ??
            project.cover;
          return {
            client,
            project,
            line,
            pieces,
            needsVerification,
            sheets,
            stock,
            cover,
            layout: result?.layoutChanged ? undefined : details?.run,
            reference: details?.joistReference,
            stage: stageFor(details, quote?.status, sample || savedSites?.[id] === details?.site),
            date: details?.site?.date,
            price: result?.estimate.total,
          };
        }),
      ),
    [groups, book, sample, savedSites],
  );
  const filtered = projects.filter(
    (job) =>
      (stage === "all" || job.stage === stage) &&
      [job.client.name, job.project.name, job.reference, job.stock, job.line]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const current = projects.find(({ project }) => project.id === currentId) ?? projects[0];
  const active = projects.filter((p) => p.stage !== "done");
  const priced = active.filter((p) => p.price != null);
  const design = active.filter((p) => p.stage === "design");
  const installs = active.filter((p) => p.stage === "install");
  const next = installs
    .map((p) => p.date)
    .filter(Boolean)
    .sort()[0];
  const dateLabel = (date: string) =>
    new Date(date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const metrics = [
    [
      "Active pipeline",
      active.length,
      priced.length
        ? usd.format(priced.reduce((n, p) => n + (p.price ?? 0), 0)) + (priced.length < active.length ? " priced" : "")
        : "",
      FolderIcon,
    ],
    ["In 3D & cutlist", design.length, design.some(p => p.needsVerification) ? "Open jobs to verify sheets" : design.reduce((n, p) => n + p.sheets, 0) + " sheets", Ruler],
    ["Client review", active.filter((p) => p.stage === "review").length, "Pending", Review],
    ["Install ready", installs.length, next ? "Next · " + dateLabel(next) : "", Calendar],
  ] as const;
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
        <span>
          <strong>{label}</strong>
          <small>{hint}</small>
        </span>
        <ChevronRightIcon />
      </button>
    );
  }
  if (guiding)
    return (
      <div className="mx-auto w-full max-w-5xl">
        <button className="min-h-11 font-medium text-saw-ink" onClick={() => onGuide(false)}>
          ← Projects
        </button>
        {guide}
      </div>
    );
  return (
    <div className="pipeline">
      <div className="hub-heading">
        <h1 aria-label="Projects">Project hub &amp; job pipeline</h1>
        <button className="pill" onClick={onQuickCut}>
          <GridIcon />
          Quick cut list
        </button>
      </div>
      <section className="hub-stats" aria-label="Pipeline overview">
        {metrics.map(([title, n, detail, Icon]) => (
          <div key={title}>
            <span>
              {title}
              <Icon />
            </span>
            <span>
              <b>
                {n} {n === 1 ? "job" : "jobs"}
              </b>
              <small>{detail}</small>
            </span>
          </div>
        ))}
      </section>
      <div className="hub-toolbar">
        <div role="group" aria-label="Filter by pipeline stage">
          {(Object.keys(stages) as (keyof typeof stages)[]).map((id) =>
            id === "done" && active.length === projects.length ? null : (
              <button key={id} aria-pressed={id === stage} onClick={() => filter(id)}>
                {stages[id]}
                {id === "all" && <span> {projects.length}</span>}
              </button>
            ),
          )}
        </div>
        <label>
          <SearchIcon />
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Project, client, stock or Joist #"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <section className="job-gallery" aria-label="Projects">
        {filtered.map((job) => {
          const { project, client, line, price, pieces, sheets, reference, cover } = job;
          const open = (view: ProjectSurface) => onOpen(client.id, project.id, view);
          const install = job.stage === "install" || job.stage === "done";
          return (
            <article className="gallery-card" key={project.id}>
              <button
                className="job-cover"
                aria-label={`Open ${project.name} ${line} · ${client.name}`}
                onClick={() => open("pieces")}
              >
                {cover ? (
                  <img loading="lazy" src={cover} alt="" />
                ) : job.layout ? (
                  <Elevation run={job.layout} />
                ) : (
                  <CabinetArt />
                )}
                <span data-stage={job.stage}>
                  {job.stage === "install" && job.date ? "Install " + dateLabel(job.date) : stages[job.stage]}
                </span>
              </button>
              <div className="card-title">
                <div>
                  <h2>
                    <button
                      aria-label={job === current ? "Open project" : "View " + project.name + " pieces"}
                      onClick={() => open("pieces")}
                    >
                      {project.name}
                    </button>
                  </h2>
                  <p>
                    {sample && sampleImage(project.id) && client.name === project.name
                      ? "Sample workspace"
                      : client.name}
                    {reference && " · Joist #" + reference}
                  </p>
                </div>
                <strong>{job.needsVerification ? "Open to verify" : price == null ? "Draft" : usd.format(price)}</strong>
              </div>
              <p className="card-stock">
                {job.stock || line.split(" · ").slice(0, 2).join(" · ")}
                {sheets > 0 && " · " + sheets + (sheets === 1 ? " sheet" : " sheets")}
              </p>
              <footer>
                <span>
                  {pieces} {pieces === 1 ? "piece" : "pieces"}
                </span>
                <button onClick={() => open(install ? "design" : pieces ? "cut" : "pieces")}>
                  {install ? "Floor plan" : pieces ? "Open cutlist" : "Add pieces"}
                </button>
                <button
                  onClick={() =>
                    open(install ? "install" : job.stage === "review" ? "design" : pieces ? "price" : "designer")
                  }
                >
                  {install ? "Site checklist" : job.stage === "review" ? "Review design" : pieces ? "Quote" : "Design"}
                </button>
              </footer>
            </article>
          );
        })}
      </section>
      {!filtered.length && (
        <div className="studio-panel text-center">
          {projects.length ? (
            <>
              No matching projects.{" "}
              <button
                className="underline"
                onClick={() => {
                  search("");
                  filter("all");
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <button className={btnPrimary} onClick={() => setCreating(true)}>
              Start your first project
            </button>
          )}
        </div>
      )}
      {sample && (
        <p className="mt-4 text-sm text-mute">
          Sample workspace · Saved in this browser only.{" "}
          <button className="underline" onClick={onReset}>
            Reset sample
          </button>
        </p>
      )}
      <Dialog open={creating} title={start ? choices[start][0] : "New project"} onClose={close}>
        {!start ? (
          <div className="grid gap-2">
            {option("design")}
            {option("import")}
            {option("manual")}
            <button
              className="start-option"
              onClick={() => {
                close();
                onGuide(true);
              }}
            >
              <SparklesIcon />
              <span>
                <strong>Guided setup</strong>
                <small>Describe the job and work through it step by step.</small>
              </span>
              <ChevronRightIcon />
            </button>
            <details>
              <summary className="text-sm text-mute">More options</summary>
              <div className="grid gap-2">
                {option("present")}
                {option("tasks")}
              </div>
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
            <button type="button" className="self-start text-sm font-medium text-saw-ink" onClick={() => choose(null)}>
              ← Change starting point
            </button>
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
