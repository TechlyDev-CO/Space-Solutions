import {
  APP_DEFAULTS,
  resolveSettings,
  type DeepPartial,
  type SettingPath,
  type Settings,
  type SettingsLayer,
} from "@cabinet-studio/settings";
import { SAMPLE_CLIENT_ID, SAMPLE_PROJECT_ID, sampleCover } from "./job/sample";

export interface ClientRecord {
  id: string;
  name: string;
  layer: SettingsLayer;
}

export interface ProjectRecord {
  id: string;
  clientId: string;
  name: string;
  layer: SettingsLayer;
  cover?: string;
}

export interface WorkspaceState {
  global: SettingsLayer;
  clients: ClientRecord[];
  projects: ProjectRecord[];
  clientId: string;
  projectId: string;
}

const STORAGE_KEY = "cabinet-studio-settings-v1";

export function seedState(): WorkspaceState {
  return {
    global: { values: {}, locks: ["stock.thicknessIn"] },
    clients: [
      { id: SAMPLE_CLIENT_ID, name: "Sample kitchen", layer: { values: {} } },
      {
        id: "builders",
        name: "Demo Builders",
        layer: { values: { installation: { enabled: true, method: "per_box", rate: 75 } } },
      },
      { id: "homes", name: "Demo Homes", layer: { values: {} } },
    ],
    projects: [
      {
        id: SAMPLE_PROJECT_ID,
        clientId: SAMPLE_CLIENT_ID,
        name: "Sample kitchen",
        cover: sampleCover,
        layer: { values: { cutting: { mode: "cnc" } } },
      },
      {
        id: "builders-kitchen",
        clientId: "builders",
        name: "Kitchen",
        layer: { values: { cutting: { mode: "cnc" }, stock: { kerfIn: 0.25 } } },
      },
      { id: "builders-bath", clientId: "builders", name: "Bath", layer: { values: {} } },
      {
        id: "homes-loft",
        clientId: "homes",
        name: "Loft",
        layer: { values: { cutting: { mode: "subcontract" } } },
      },
    ],
    clientId: SAMPLE_CLIENT_ID,
    projectId: SAMPLE_PROJECT_ID,
  };
}

/** Keep a browser that already has the sample shop, and add the sample job if it is missing. */
export function withSample(state: WorkspaceState): WorkspaceState {
  const seeded = seedState();
  const client = seeded.clients[0];
  const project = seeded.projects[0];
  const clients = state.clients.some((item) => item.id === SAMPLE_CLIENT_ID) ? state.clients : [client, ...state.clients];
  const projects = state.projects.some((item) => item.id === SAMPLE_PROJECT_ID)
    ? state.projects.map((item) => (item.id === SAMPLE_PROJECT_ID && !item.cover ? { ...item, cover: sampleCover } : item))
    : [project, ...state.projects];
  return { ...state, clients, projects };
}

export function loadState(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw) as WorkspaceState;
    if (!parsed.clients?.length || !parsed.projects?.length) return seedState();
    return withSample(parsed);
  } catch {
    return seedState();
  }
}

export function saveState(state: WorkspaceState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resolveWorkspace(state: WorkspaceState) {
  const client = state.clients.find((item) => item.id === state.clientId) ?? state.clients[0];
  const projects = state.projects.filter((item) => item.clientId === client.id);
  const project = projects.find((item) => item.id === state.projectId) ?? projects[0];
  const resolved = resolveSettings({
    defaults: APP_DEFAULTS,
    global: state.global,
    client: client.layer,
    project: project.layer,
  });
  return { client, project, projects, resolved };
}

function setAt(values: DeepPartial<Settings>, path: SettingPath, value: unknown): DeepPartial<Settings> {
  const [group, leaf] = path.split(".") as [keyof Settings, string];
  const block = { ...(values[group] as object | undefined), [leaf]: value };
  return { ...values, [group]: block };
}

function clearAt(values: DeepPartial<Settings>, path: SettingPath): DeepPartial<Settings> {
  const [group, leaf] = path.split(".") as [keyof Settings, string];
  const block = { ...(values[group] as Record<string, unknown> | undefined) };
  delete block[leaf];
  return { ...values, [group]: block };
}

export function writeLayer(
  layer: SettingsLayer,
  path: SettingPath,
  value: unknown,
): SettingsLayer {
  return { ...layer, values: setAt(layer.values, path, value) };
}

export function clearValue(layer: SettingsLayer, path: SettingPath): SettingsLayer {
  return { ...layer, values: clearAt(layer.values, path) };
}

export function resetLayer(layer: SettingsLayer, path: SettingPath): SettingsLayer {
  const locks = (layer.locks ?? []).filter((item) => item !== path);
  return { ...clearValue(layer, path), locks };
}

export function toggleLock(layer: SettingsLayer, path: SettingPath): SettingsLayer {
  const locks = new Set(layer.locks ?? []);
  if (locks.has(path)) locks.delete(path);
  else locks.add(path);
  return { ...layer, locks: [...locks] };
}
