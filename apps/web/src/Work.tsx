import { WaitingForReply } from "./job/Discussion";
import { useEffect, useRef, useState } from "react";
import { backendConfig } from "./backend";
import {
  workspace,
  type WorkSource,
  kinds,
  listWork,
  requestWork,
  changeWork,
  type Kind,
  type Task,
  type Action,
} from "./work";
import { Dialog } from "./ui/Dialog";
import { btnPrimary, btnQuiet } from "./ui/cls";
import { downloadText } from "./job/money";
import { imagePreview } from "./flow";
import type { Scene } from "./job/design";
import type { DocNote } from "./book";
import { ListChecksIcon } from "./lib/icons";

type Project = { id: string; name: string };
type Props = {
  example?: WorkSource;
  projects: Project[];
  project?: Project;
  scene?: Scene;
  initialRender?: boolean;
  onOpen?: (id: string, discussion?: string) => void;
  onPreview: (doc: DocNote) => void;
  onDesign?: () => void;
};
const stages = { all: "All tasks", queued: "To do", working: "In progress", done: "Completed" };
const isImage = (task: Task) => task.kind === "plan" || task.kind === "render";

export function Work({ example, projects, project, scene, initialRender, onOpen, onPreview, onDesign }: Props) {
  const [source] = useState(() => example ?? workspace());
  const backend = source.db;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stage, filter] = useState<keyof typeof stages>("all");
  const [mine, setMine] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [me, setMe] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, create] = useState(!!initialRender);
  const [kind, setKind] = useState<Kind>(initialRender ? "render" : "design");
  const [finish, complete] = useState<Task>();
  const [dialogError, showError] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    listWork(source)
      .then((rows) => {
        if (active) {
          setTasks(rows);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    if (backend)
      void backend.auth
        .getSession()
        .then((result) => {
          if (active) setMe(result.data?.session?.user.id ?? "");
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [backend, source, revision]);
  const dialogSaving = useRef(false);
  function close() {
    dialogSaving.current = false;
    create(false);
    complete(undefined);
    showError("");
  }
  async function save(fn: () => Promise<void>, dialog = false) {
    if (busy) return;
    dialogSaving.current = dialog;
    setBusy(true);
    setError("");
    showError("");
    try {
      await fn();
      close();
      reload((n) => n + 1);
    } catch (e) {
      (dialogSaving.current ? showError : setError)(e instanceof Error ? e.message : "Could not save your changes.");
    } finally {
      setBusy(false);
    }
  }
  function update(task: Task, action: Action) {
    if (action === "cancel" && !confirm("Cancel this task for everyone? Any work in progress will no longer sync.")) return;
    void save(() => changeWork(task, action, "", null, source));
  }
  const visible = tasks.filter(
    (t) =>
      (backend || projects.some((p) => p.id === t.projectId)) &&
      (!project || t.projectId === project.id) &&
      (!mine || t.startedByMe || t.forMe),
  );
  const shown = visible.filter((t) => stage === "all" || t.state === stage);
  const canCreate = projects.length > 0;
  return (
    <section className="work-board mx-auto w-full max-w-4xl space-y-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {project ? (
            <h2 className="text-3xl font-semibold">Project tasks</h2>
          ) : (
            <h1 className="text-3xl font-semibold">Team work</h1>
          )}
          <p className="mt-1 text-sm text-mute">
            {project
              ? "Plan the next handoff or request a desktop preview."
              : "Across your shops and tasks assigned directly to you."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={btnQuiet} onClick={() => reload((n) => n + 1)} disabled={busy || loading}>
            Refresh
          </button>
          {canCreate && (
            <button
              className={btnPrimary}
              disabled={busy}
              onClick={() => {
                setKind("design");
                create(true);
              }}
            >
              + New task
            </button>
          )}
        </div>
      </div>
      {onOpen && <WaitingForReply key={revision} projects={projects} onOpen={onOpen} />}
      <div className="work-stages" role="group" aria-label="Task status">
        {(Object.keys(stages) as (keyof typeof stages)[]).map((key) => (
          <button key={key} aria-pressed={key === stage} onClick={() => filter(key)}>
            <span>{stages[key]}</span>
            <strong>{key === "all" ? visible.length : visible.filter((t) => t.state === key).length}</strong>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Assigned to me or started by me
        </label>
        {project && backend && (
          <button
            className="studio-action"
            disabled={busy}
            onClick={() => {
              setKind("render");
              create(true);
            }}
          >
            Request render
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p role="status">Loading tasks…</p>
      ) : !error && !shown.length ? (
        <div className="work-empty studio-panel">
          <ListChecksIcon className="size-8" />
          <h3 className="text-lg font-semibold">{visible.length || mine ? "No matching tasks" : "No tasks yet"}</h3>
          <p className="text-sm text-mute">
            {mine || visible.length
              ? "Try another status or clear the assignment filter."
              : canCreate
                ? "Create a design brief, ask for a floor plan or schedule an installation."
                : "Create a project or share your account ID to receive a task."}
          </p>
        </div>
      ) : null}
      <ul className="space-y-3">
        {shown.map((task) => (
          <li key={task.id} className="studio-panel work-item">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="stage" data-stage={task.state}>
                {stages[task.state]}
              </span>
              <span>{kinds[task.kind]}</span>
              {task.hasScene && <span>· Blender scene</span>}
              {task.due && (
                <time
                  dateTime={task.due}
                  className={
                    task.state !== "done" && new Date(task.due + "T23:59:59") < new Date() ? "text-warn font-semibold" : ""
                  }
                >
                  · Due{" "}
                  {new Date(task.due + "T12:00:00").toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </time>
              )}
            </div>
            <h3 className="mt-3 text-xl font-semibold">{task.title}</h3>
            <p className="text-sm text-mute">
              {!project && task.shop + " / " + task.project + " · "}
              {task.ticket
                ? "Started by you"
                : task.forMe
                  ? "Assigned to you"
                  : task.assigned
                    ? "Assigned individually"
                    : "Shop team"}
            </p>
            {task.brief && <p className="mt-3 whitespace-pre-wrap">{task.brief}</p>}
            {task.result && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-ply p-3">{task.result}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {task.state === "queued" && (!task.assigned || task.forMe) && (
                <button disabled={busy} className={btnPrimary} onClick={() => update(task, "take")}>
                  Start task
                </button>
              )}
              {task.ticket && (
                <>
                  <button className={btnPrimary} disabled={busy} onClick={() => complete(task)}>
                    {isImage(task) ? "Upload result" : "Complete task"}
                  </button>
                  <button className={btnQuiet} disabled={busy} onClick={() => update(task, "release")}>
                    Release
                  </button>
                </>
              )}
              {task.state === "done" && onDesign && isImage(task) && (
                <button className={btnQuiet} onClick={onDesign}>
                  View project images
                </button>
              )}
              {onOpen && task.member && projects.some((p) => p.id === task.projectId) && (
                <button className={btnQuiet} onClick={() => onOpen(task.projectId)}>
                  Open project
                </button>
              )}
              {task.member && task.state !== "done" && (
                <button
                  className="min-h-11 px-2 text-sm text-mute underline"
                  disabled={busy}
                  onClick={() => update(task, "cancel")}
                >
                  Cancel task
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {backend ? (
        <aside className="work-connect">
          <div>
            <h3 className="font-semibold">Cabinet Studio Desktop</h3>
            <p>
              Import the connection file on your workstation and sign in. Original files and rendering stay on that computer.
            </p>
            {me && (
              <p className="mt-2">
                Your account ID · <code className="select-all">{me}</code>
              </p>
            )}
          </div>
          <button
            className={btnQuiet}
            onClick={() => downloadText("studio-connection.json", JSON.stringify(backendConfig()), "application/json")}
          >
            Download connection
          </button>
        </aside>
      ) : (
        <p className="text-sm text-mute">
          {example
            ? "Practice tasks reset when you leave this example."
            : "Sample mode · Tasks stay in this browser. Sign in to assign work and connect a workstation."}
        </p>
      )}
      <Dialog open={creating} title="New task" onClose={close}>
        {creating && (
          <form
            className="studio-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const selected = project ?? projects.find((p) => p.id === form.get("project"));
              if (!selected) return;
              void save(async () => {
                await requestWork(
                  selected,
                  kind,
                  String(form.get("title")).trim(),
                  String(form.get("brief")).trim(),
                  String(form.get("due")) || null,
                  String(form.get("recipient") ?? "").trim(),
                  form.has("drawing") ? scene : undefined,
                  source,
                );
                filter("all");
                setMine(false);
              }, true);
            }}
          >
            {!project && (
              <label>
                Project
                <select required name="project" defaultValue="">
                  <option value="" disabled>
                    Choose a project
                  </option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Type of work
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                {Object.entries(kinds).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {kind === "render" &&
              backend &&
              (scene ? (
                <label className="flex items-center gap-2">
                  <input name="drawing" type="checkbox" defaultChecked />
                  Include the current cabinet layout and finishes for Blender
                </label>
              ) : (
                <p className="text-sm text-mute">
                  The assignee can upload an exported render. To include a Blender scene, create this task inside a project
                  with an up-to-date layout.
                </p>
              ))}
            <label>
              Task title
              <input
                name="title"
                required
                pattern=".*\S.*"
                maxLength={120}
                placeholder="Check the wall measurements"
                defaultValue={initialRender && kind === "render" ? "Render cabinet layout" : ""}
              />
            </label>
            <label>
              Instructions
              <textarea name="brief" rows={3} maxLength={1500} placeholder="What should the next person know?" />
            </label>
            <label>
              Due date (optional)
              <input type="date" name="due" />
            </label>
            {backend && (
              <>
                <label>
                  Assign by account ID (optional)
                  <input name="recipient" placeholder="Leave blank for the project team" maxLength={200} />
                </label>
                <p className="text-sm text-mute">
                  Anyone assigned can see this task, shop and project names, plus any attached scene. Ask them for their ID
                  from Work.
                </p>
              </>
            )}
            {dialogError && <p role="alert">{dialogError}</p>}
            <button className={btnPrimary} disabled={busy}>
              Create task
            </button>
          </form>
        )}
      </Dialog>
      <Dialog open={!!finish} title="Complete task" onClose={close}>
        {finish && (
          <form
            className="studio-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void save(async () => {
                const file = form.get("image") as File | null;
                if (
                  file &&
                  (!file.size || file.size > 20000000 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))
                )
                  throw Error("Choose a PNG, JPEG or WebP under 20 MB.");
                const preview = file ? await imagePreview(file) : null;
                await changeWork(finish, "finish", String(form.get("result")).trim(), preview, source);
                if (preview && !backend)
                  onPreview({
                    id: crypto.randomUUID(),
                    title: finish.title,
                    projectId: finish.projectId,
                    kind: finish.kind === "plan" ? "plan" : "render",
                    image: preview,
                  });
                filter("all");
                setMine(false);
              }, true);
            }}
          >
            <p>{finish.title}</p>
            {isImage(finish) && (
              <label>
                Project image
                <input name="image" type="file" required accept="image/png,image/jpeg,image/webp" />
              </label>
            )}
            <label>
              Completion note
              <textarea name="result" maxLength={500} rows={3} />
            </label>
            {dialogError && <p role="alert">{dialogError}</p>}
            <button className={btnPrimary} disabled={busy}>
              Mark complete
            </button>
          </form>
        )}
      </Dialog>
    </section>
  );
}
