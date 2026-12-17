import { getBackend } from "./backend";
import { panels, type Scene } from "./job/design";

export const kinds = {
  design: "Design",
  render: "Render",
  plan: "Plan or CAD preview",
  build: "Fabrication",
  install: "Installation",
  other: "Other",
};
export type Kind = keyof typeof kinds;
export type Task = {
  id: string;
  projectId: string;
  project: string;
  shop: string;
  shopId: string;
  title: string;
  kind: Kind;
  brief: string;
  due: string | null;
  state: "queued" | "working" | "done";
  ticket: string | null;
  result: string;
  hasScene: boolean;
  startedByMe: boolean;
  assigned: boolean;
  forMe: boolean;
  member: boolean;
};
export type Action = "take" | "release" | "finish" | "cancel";
const localKey = "cabinet-studio-sample-work";
export type WorkSource = {
  db: ReturnType<typeof getBackend>;
  read: () => Task[];
  write: (items: Task[]) => void;
};
export function workspace(): WorkSource {
  return {
    db: getBackend(),
    read: () => JSON.parse(localStorage.getItem(localKey) ?? "[]"),
    write: (items) => localStorage.setItem(localKey, JSON.stringify(items)),
  };
}

export async function listWork(source = workspace()): Promise<Task[]> {
  const { db } = source;
  if (!db) return source.read();
  const response = await db.rpc("work_inbox", {});
  if (response.error || !Array.isArray(response.data))
    throw Error("Could not load tasks. Check your connection and refresh.");
  return response.data as Task[];
}
export async function requestWork(
  project: { id: string; name: string },
  kind: Kind,
  title: string,
  brief = "",
  due: string | null = null,
  recipient = "",
  scene?: Scene,
  source = workspace(),
) {
  const { db } = source;
  if (!db) {
    source.write([
      {
        id: crypto.randomUUID(),
        title,
        kind,
        brief,
        due,
        projectId: project.id,
        project: project.name,
        shop: "Sample shop",
        shopId: "",
        state: "queued",
        ticket: null,
        startedByMe: false,
        assigned: false,
        member: true,
        forMe: false,
        hasScene: false,
        result: "",
      },
      ...source.read(),
    ]);
    return;
  }
  const drawing = scene && kind === "render" ? { version: 1, units: "in", ...scene, panels: panels(scene.run) } : null;
  const { error } = await db.rpc("request_work", {
    pid: Number(project.id),
    task_kind: kind,
    heading: title,
    instructions: brief,
    deadline: due,
    recipient,
    drawing,
  });
  if (error) throw Error("Could not create the task. Check the account ID and connection, then try again.");
}

export async function changeWork(
  task: Task,
  action: Action,
  note = "",
  preview: string | null = null,
  source = workspace(),
) {
  const { db } = source;
  if (db) {
    const { data, error } = await db.rpc("change_work", { item: task.id, action, claim: task.ticket, note, preview });
    if (error || data !== true) throw Error("Could not update this task. Refresh to check if someone else changed it.");
    return;
  }
  const items = source.read();
  const current = items.find((item) => item.id === task.id);
  if (!current || current.state !== task.state || current.ticket !== task.ticket)
    throw Error("Refresh to see the latest tasks.");
  if (action === "cancel") return source.write(items.filter((item) => item !== current));
  current.state = action === "take" ? "working" : action === "release" ? "queued" : "done";
  current.ticket = action === "take" ? crypto.randomUUID() : null;
  current.startedByMe = action !== "release";
  current.result = note;
  source.write(items);
}
