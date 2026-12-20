import type { DeepPartial, SettingPath, Settings, SettingsLayer } from "@cabinet-studio/settings";
import { getBackend, sampleSeedEnabled } from "./backend";
import type { ClientRecord, ProjectRecord, WorkspaceState } from "./model";

type Row = {
  id: number;
  name: string;
  settings: unknown;
  locks: unknown;
  owner_id?: string;
  business_id?: number;
  client_id?: number;
};

function asLayer(settings: unknown, locks: unknown): SettingsLayer {
  const values =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as DeepPartial<Settings>)
      : {};
  const list = Array.isArray(locks)
    ? locks.filter((item): item is SettingPath => typeof item === "string")
    : [];
  return { values, locks: list };
}

function explain(error: { code?: string; message?: string; status?: number } | null, fallback: string) {
  if (!error) return fallback;
  if (error.status === 0) return "The shop database could not be reached.";
  if (error.code === "INVALID_EMAIL_OR_PASSWORD") return "That email or password is not right.";
  if (error.code === "EMAIL_PASSWORD_SIGN_UP_DISABLED") return "Sign-up is closed. Use the account you were invited with.";
  if (error.code === "PASSWORD_TOO_SHORT") return "Use at least 12 characters.";
  return fallback;
}

function backend() {
  const client = getBackend();
  if (!client) throw new Error("This build has no shop database.");
  return client;
}

const SAMPLE_CLIENTS: Array<{ name: string; layer: SettingsLayer; projects: Array<{ name: string; layer: SettingsLayer }> }> = [
  {
    name: "Sample kitchen",
    layer: { values: {} },
    projects: [{ name: "Sample kitchen", layer: { values: { cutting: { mode: "cnc" } } } }],
  },
  {
    name: "Demo Builders",
    layer: { values: { installation: { enabled: true, method: "per_box", rate: 75 } } },
    projects: [
      { name: "Kitchen", layer: { values: { cutting: { mode: "cnc" }, stock: { kerfIn: 0.25 } } } },
      { name: "Bath", layer: { values: {} } },
    ],
  },
  {
    name: "Demo Homes",
    layer: { values: {} },
    projects: [{ name: "Loft", layer: { values: { cutting: { mode: "subcontract" } } } }],
  },
];

async function insertLayer(
  table: "clients" | "projects",
  row: Record<string, unknown>,
): Promise<Row> {
  const { data, error } = await backend().from(table).insert(row).select("id,name,settings,locks,business_id,client_id");
  if (error || !data?.[0]) throw new Error(explain(error, "That record was not saved."));
  return data[0] as Row;
}

export async function loadWorkspace(): Promise<{ businessId: string; businessName: string; owner: boolean; state: WorkspaceState }> {
  const { data: businesses, error } = await backend()
    .from("businesses")
    .select("id,name,settings,locks,owner_id")
    .order("id");
  if (error) throw new Error(explain(error, "The shop could not be loaded."));

  const available=(businesses ?? []) as Row[];
  const active=sessionStorage.getItem("cabinet-studio-active-shop");
  let business = available.find(row=>String(row.id)===active) ?? available[0];
  if (!business) {
    const created = await backend()
      .from("businesses")
      .insert({ name: "My shop", settings: {}, locks: ["stock.thicknessIn"] })
      .select("id,name,settings,locks,owner_id");
    if (created.error || !created.data?.[0]) {
      throw new Error(explain(created.error, "The shop could not be created."));
    }
    business = created.data[0] as Row;
    const member = await backend().from("memberships").insert({ business_id: business.id, role: "owner" });
    if (member.error) throw new Error(explain(member.error, "The shop membership could not be saved."));
    if (sampleSeedEnabled()) {
    for (const sample of SAMPLE_CLIENTS) {
      const client = await insertLayer("clients", {
        business_id: business.id,
        name: sample.name,
        settings: sample.layer.values,
        locks: sample.layer.locks ?? [],
      });
      for (const project of sample.projects) {
        await insertLayer("projects", {
          business_id: business.id,
          client_id: client.id,
          name: project.name,
          settings: project.layer.values,
          locks: project.layer.locks ?? [],
        });
      }
    }
    }
  }

  const clientsResult = await backend()
    .from("clients")
    .select("id,name,settings,locks,business_id")
    .eq("business_id", business.id)
    .order("id");
  if (clientsResult.error) throw new Error(explain(clientsResult.error, "Clients could not be loaded."));
  const projectsResult = await backend()
    .from("projects")
    .select("id,name,settings,locks,business_id,client_id")
    .eq("business_id", business.id)
    .order("id");
  if (projectsResult.error) throw new Error(explain(projectsResult.error, "Projects could not be loaded."));

  const clients: ClientRecord[] = ((clientsResult.data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    name: row.name,
    layer: asLayer(row.settings, row.locks),
  }));
  const projects: ProjectRecord[] = ((projectsResult.data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    clientId: String(row.client_id),
    name: row.name,
    layer: asLayer(row.settings, row.locks),
  }));
  const { data: session } = await backend().auth.getSession();
  const firstClient = clients[0];
  const firstProject = projects.find((item) => item.clientId === firstClient?.id) ?? projects[0];
  return {
    businessId: String(business.id),
    businessName: business.name,
    owner: !!business.owner_id && business.owner_id === session?.session?.user.id,
    state: {
      global: asLayer(business.settings, business.locks),
      clients,
      projects,
      clientId: firstClient?.id ?? "",
      projectId: firstProject?.id ?? "",
    },
  };
}

export async function saveLayer(
  which: "global" | "client" | "project",
  id: string,
  layer: SettingsLayer,
) {
  const table = which === "global" ? "businesses" : which === "client" ? "clients" : "projects";
  const { error,data } = await backend()
    .from(table)
    .update({ settings: layer.values, locks: layer.locks ?? [] })
    .eq("id", Number(id)).select("id");
  if (error || !data?.length) throw new Error(explain(error, "That change was not saved. Check your shop permissions."));
}

export async function addClient(businessId: string, name: string): Promise<ClientRecord> {
  const row = await insertLayer("clients", {
    business_id: Number(businessId),
    name,
    settings: {},
    locks: [],
  });
  return { id: String(row.id), name: row.name, layer: asLayer(row.settings, row.locks) };
}

export async function listMembers(businessId: string): Promise<Array<{ userId: string; role: string }>> {
  const { data, error } = await backend()
    .from("memberships")
    .select("user_id,role")
    .eq("business_id", Number(businessId));
  if (error) throw new Error(explain(error, "People could not be loaded."));
  return ((data ?? []) as Array<{ user_id: string; role: string }>).map((row) => ({
    userId: row.user_id,
    role: row.role,
  }));
}

export async function resetSample(businessId: string) {
  const existing = await backend().from("clients").select("id,name").eq("business_id", Number(businessId));
  if (existing.error) throw new Error(explain(existing.error, "The sample could not be reset."));
  for (const row of (existing.data ?? []) as Array<{ id: number; name: string }>) {
    if (row.name !== "Sample kitchen" && row.name !== "Demo Builders" && row.name !== "Demo Homes") continue;
    const removed = await backend().from("clients").delete()
      .eq("business_id", Number(businessId)).eq("id", row.id).select("id");
    if (removed.error) throw new Error(explain(removed.error, "The sample could not be reset."));
    if (removed.data?.length !== 1 || String(removed.data[0].id) !== String(row.id)) {
      throw new Error("The sample changed or you no longer have permission to reset it. Reload and try again.");
    }
  }
  for (const sample of SAMPLE_CLIENTS) {
    const client = await insertLayer("clients", {
      business_id: Number(businessId),
      name: sample.name,
      settings: sample.layer.values,
      locks: sample.layer.locks ?? [],
    });
    for (const project of sample.projects) {
      await insertLayer("projects", {
        business_id: Number(businessId),
        client_id: client.id,
        name: project.name,
        settings: project.layer.values,
        locks: project.layer.locks ?? [],
      });
    }
  }
}

export async function addProject(businessId: string, clientId: string, name: string, settings: SettingsLayer["values"] = {}): Promise<ProjectRecord> {
  const row = await insertLayer("projects", {
    business_id: Number(businessId),
    client_id: Number(clientId),
    name,
    settings,
    locks: [],
  });
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: row.name,
    layer: asLayer(row.settings, row.locks),
  };
}
