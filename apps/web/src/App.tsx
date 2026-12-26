import { proposalTerms } from "./job/proposal";
import { clearProviders, identityOf, loadProviders, removeProvider, upsertProvider } from "./ai/providers";
import { useWorkbook } from "./cutting/useWorkbook";
import { PublishDialog } from "./access/ManageAccess";
import { AiProviders } from "./ai/AiProviders";
import { Planner } from "./guided/Planner";
import type { GuidedJob } from "./guided/draft";
import { Work } from "./Work";
import { requestWork } from "./work";
import { shopSaves, type SaveStatus } from "./shop-saves";
import { Team } from "./Team";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { APP_DEFAULTS, SETTING_PATHS, legacyMelamine, resolveSettings, settingEntry, type GoalKey, type SettingPath, type Settings, type SettingsLayer } from "@cabinet-studio/settings";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Shell, type NavId } from "@/components/shell";
import { SAMPLE_RATES, callCommand, commandTools, importCabinetQuoteBackup, type CustomerQuote, type JobPart, type MaterialEstimate } from "@cabinet-studio/shop";
import { optimize } from "@cabinet-studio/cutlist";
import { addClient, addProject, listMembers, loadWorkspace, resetSample, saveLayer } from "./api";
import { getBackend, hasBackend, sampleSeedEnabled } from "./backend";
import { emptyBook, emptyDetails, loadBook, saveBook, type DocNote, type JobBook, type JobDetails, type SentQuote } from "./book";
import { ensureSample } from "./job/sample";
import { ProjectsScreen, type Start } from "./Projects";
import { WelcomeArt } from "./WelcomeArt";
import { jobLine } from "./copy";
import { Cutlist } from "./Cutlist";
import { ExpertSettings } from "./expert";
import {
  CustomerPage,
  DesignScreen,
  EstimateScreen,
  FilesPanel,
  ImportScreen,
  MembersScreen,
  QuoteScreen,
} from "./flow";
import { Guide, type Change, type Scope } from "./guide";
import {
  addDocument,
  finishPicture,
  loadRemoteBook,
  projectImages,
  replaceParts,
  saveCatalog,
} from "./job-api";
import { clearValue, loadState, saveState, seedState, toggleLock, writeLayer, type WorkspaceState } from "./model";
import { AskPanel, chatKey } from "./ask/AskPanel";
import { ShopAiPanel } from "./ai/ShopAiPanel";
import { ConnectSheet } from "./ai/ConnectSheet";
import { ConnectorConsent } from "./ai/ConnectorConsent";
import { AiContext, type AiContextValue } from "./ai/context";
import { connectionKey, clearConnection, loadConnection, migrateLegacyKey, saveConnection } from "./ai/connections";
import { DEFAULT_MODEL } from "./ai/model";
import { finishOpenRouterConnect, isOpenRouterCallback } from "./ai/openrouter";
import type { Connection } from "./ai/types";
import { sessionFromShop, writeback, type ShopWriteback } from "./ask/session";
import { BackupPanel } from "./job/BackupPanel";
import { sampleMaterials } from "./job/catalog";
import { JobFlow, type ProjectSurface } from "./job/JobFlow";
import { MaterialsScreen } from "./job/MaterialsScreen";
import { sceneFor } from "./job/Presentation";
import { runJob } from "./job/run-job";
import { ScopeSettings } from "./ScopeSettings";
import { AgentsPanel, ClientScreen, ClientsScreen, ShopScreen, type ShopTab } from "./screens";

type Notice = { tone: "info" | "error"; text: string };
type Place =
  | { id: "providers" | "projects" | "work" | "clients" | "project" | "client" | "cutlist" | "import" | "estimate" | "quote" | "design" | "ask" | "members" | "materials" }
  | { id: "shop"; tab?: ShopTab; step?: number }
  | { id: "guide"; scope: Scope; step: number }
  | { id: "expert"; scope: Scope };

function emptyState(): WorkspaceState {
  return { global: { values: {} }, clients: [], projects: [], clientId: "", projectId: "" };
}

function navOf(place: Place): NavId {
  if(place.id==="providers")return "providers";
  if(place.id==="work")return "work";
  if (place.id === "clients" || place.id === "client") return "clients";
  if (place.id === "shop" || place.id === "members" || place.id === "materials") return "shop";
  if ((place.id === "guide" || place.id === "expert") && place.scope === "shop") return "shop";
  if ((place.id === "guide" || place.id === "expert") && place.scope === "client") return "clients";
  return "projects";
}

function summaryOf(scope: Scope): Place {
  if (scope === "shop") return { id: "shop" };
  if (scope === "client") return { id: "client" };
  return { id: "project" };
}

const SCOPE_NOTE: Record<Scope, string> = {
  shop: "Whole shop",
  client: "This client",
  project: "This job",
};

export function App() {
  const remote = hasBackend();
  const businessId = useRef("");
  const mcpShopIds = useRef(new Map<string, string>());
  const applyRef = useRef<(change: ShopWriteback) => Promise<Map<string, string>>>(async () => new Map());
  const stateRef = useRef<WorkspaceState | null>(null);
  const bookRef = useRef<JobBook | null>(null);
  const [businessName, setBusinessName] = useState("The shop");
  const [auth, setAuth] = useState<"checking" | "out" | "in">(remote ? "checking" : "in");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<WorkspaceState>(() => (remote ? emptyState() : loadState()));
  const [book, setBook] = useState<JobBook>(() => {
    if (remote) return emptyBook();
    const loaded = loadBook();
    return ensureSample(loaded.materials.length ? loaded : { ...loaded, materials: sampleMaterials() });
  });
  const [shopId, setShopId] = useState("");
  const [creating, setCreating] = useState(false);
  const [guiding, setGuiding] = useState(false);
  const [members, setMembers] = useState<Array<{ userId: string; role: string }>>([]);
  const [pendingShare,setPendingShare] = useState<SentQuote>();
  const [draftQuote, setDraftQuote] = useState<CustomerQuote | null>(null);
  const [place, setPlace] = useState<Place>({ id: "projects" });
  useEffect(() => { if (place.id !== "projects") setGuiding(false); }, [place.id]);
  const [askOpen, setAskOpen] = useState(false);
  const [expert, setExpert] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [renderRequest,setRenderRequest]=useState(false);
  const [focusDiscussion,setFocusDiscussion]=useState("");
  const [surface, setSurface] = useState<ProjectSurface>("pieces");
  const resetToken = new URLSearchParams(window.location.search).get("token");
  const quoteToken = new URLSearchParams(window.location.search).get("quote");
  // Claude's connector sends the person here to approve it. The request id is ours; the server made it.
  const [connectorRequest, setConnectorRequest] = useState(
    () => new URLSearchParams(window.location.search).get("connector") ?? "",
  );
  function closeConnectorRequest() {
    const url = new URL(window.location.href);
    url.searchParams.delete("connector");
    window.history.replaceState(null, "", url);
    setConnectorRequest("");
  }

  // The person's own AI connection. Stored per shop in this browser, never sent to the shop backend.
  const aiScope = remote ? `shop:${shopId}` : "local";
  const aiReady = auth === "in" && (!remote || Boolean(shopId));
  const [aiConnection, setAiConnection] = useState<Connection | null>(null);
  const [connectOpen, setConnectOpen] = useState<"default" | "router" | null>(null);
  const [connectNotice, setConnectNotice] = useState("");
  const [arrived, setArrived] = useState<Connection | null>(null);
  useEffect(() => {
    if (!aiReady) return setAiConnection(null);
    const saved = loadConnection(aiScope) ?? migrateLegacyKey(aiScope);
    // Migrate only from the actual default store, never from a stale React render.
    if (saved && !loadProviders(aiScope).providers.some(p => identityOf(p.connection) === identityOf(saved))) {
      upsertProvider(aiScope, saved);
    }
    setAiConnection(saved);
    const refresh = (event: StorageEvent) => {
      if (!event.key || event.key === connectionKey(aiScope)) setAiConnection(loadConnection(aiScope));
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [aiReady, aiScope]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!isOpenRouterCallback(url)) return;
    // Drop the one-time code from the address bar and history before using it.
    const clean = new URL(url);
    for (const name of ["connect", "code", "state", "error"]) clean.searchParams.delete(name);
    window.history.replaceState(null, "", clean.pathname + clean.search + clean.hash);
    void finishOpenRouterConnect(url).then((result) => {
      setConnectOpen("router");
      if (result.ok) {
        setConnectNotice("Connected. You can change the limit on OpenRouter.");
        setArrived({ provider: "openrouter", key: result.key, model: DEFAULT_MODEL.openrouter, label: "OpenRouter (one click)", remember: false });
      } else {
        setConnectNotice(
          result.reason === "denied"
            ? "OpenRouter didn't connect. You can try again."
            : "That connection didn't finish. Start the connection again.",
        );
      }
    });
  }, []);
  useEffect(() => {
    if (!arrived || !aiReady) return;
    saveConnection(aiScope, arrived);
    upsertProvider(aiScope, arrived);
    setAiConnection(arrived);
    setArrived(null);
  }, [arrived, aiReady, aiScope]);
  const ai: AiContextValue = {
    scope: aiScope,
    connection: aiConnection,
    setConnection: (next) => {
      if (next) {
        saveConnection(aiScope, next);
        upsertProvider(aiScope, next);
      }
      else {
        clearConnection(aiScope);
        const saved = aiConnection && loadProviders(aiScope).providers.find(p => identityOf(p.connection) === identityOf(aiConnection));
        if (saved) removeProvider(aiScope, saved.id);
      }
      setAiConnection(next);
    },
    openConnect: () => {
      setConnectNotice("");
      setConnectOpen("default");
    },
    openOpenRouter: () => {
      setConnectNotice("");
      setConnectOpen("router");
    },
    openRouting: () => {
      setAskOpen(false);
      setPlace({ id: "providers" });
      window.scrollTo(0, 0);
    },
  };

  stateRef.current = state;
  bookRef.current = book;

  useEffect(() => {
    const view = window as Window & {
      cabinetMCP?: {
        tools: () => unknown;
        call: (name: string, args?: Record<string, unknown>, who?: string) => Promise<unknown>;
      };
    };
    view.cabinetMCP = {
      tools: () => commandTools(),
      async call(name, args = {}, who = "you") {
        const shop = stateRef.current;
        const saved = bookRef.current;
        if (!shop || !saved) return { error: "The shop is not open." };
        const materials = saved.materials.length ? saved.materials : sampleMaterials();
        const jobId = typeof args.jobId === "string" ? mcpShopIds.current.get(args.jobId) ?? args.jobId : undefined;
        const session = sessionFromShop({
          projects: shop.projects.map((project) => ({
            id: project.id,
            name: project.name,
            customer: shop.clients.find((item) => item.id === project.clientId)?.name ?? "",
          })),
          parts: saved.parts,
          materials,
          settings: null,
          locks: [...(shop.global.locks ?? [])],
          files: saved.documents.filter((note) => note.projectId === shop.projectId).map((note) => note.title),
          openJobId: shop.projectId,
        });
        const before = structuredClone(session);
        const outcome = callCommand(session, name, jobId ? { ...args, jobId } : args, who);
        if (!outcome.ok) return outcome.pending ?? outcome.result;
        const linked = await applyRef.current(writeback(before, outcome.session, materials));
        const result = outcome.result;
        if (result && typeof result === "object" && "id" in result) {
          const shopIdForJob = linked.get(String((result as { id: string }).id));
          if (shopIdForJob) return { ...result, id: shopIdForJob };
        }
        return result;
      },
    };
    return () => {
      delete view.cabinetMCP;
    };
  }, []);

  useEffect(() => {
    if (!remote) saveState(state);
  }, [remote, state]);

  const saves = useRef<ReturnType<typeof shopSaves> | null>(null);
  const [sync, setSync] = useState<SaveStatus>({pending:false});
  const [owner, setOwner] = useState(!remote);

  useEffect(() => {
    if (!sync.pending) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sync.pending]);

  useEffect(() => {
    if (remote) saves.current?.update(book);
    else {
      try { saveBook(book); } catch { setNotice({tone:"error",text:"Browser storage is full. Changes are not saved."}); }
    }
  }, [remote, book]);

  function openBook(loaded: JobBook, shop: {businessId:string; owner:boolean}) {
    setOwner(shop.owner);
    setSync({pending:false});
    saves.current = shopSaves(loaded, {
      project: (id, parts, details, write) => replaceParts(shop.businessId, id, parts, details, write),
      catalog: snapshot => saveCatalog(shop.businessId, snapshot),
    }, setSync);
    setBook(loaded);
  }

  useEffect(() => {
    if (!remote || !shopId) return;
    let cancel = false;
    listMembers(shopId)
      .then((rows) => {
        if (!cancel) setMembers(rows);
      })
      .catch(() => {
        if (!cancel) setMembers([]);
      });
    return () => {
      cancel = true;
    };
  }, [remote, shopId]);

  useEffect(() => {
    if (!remote || quoteToken) return;
    const client = getBackend();
    if (!client) {
      setAuth("out");
      return;
    }
    let cancel = false;
    client.auth.getSession().then(async ({ data }) => {
      if (cancel) return;
      const user = data?.session?.user;
      if (!user) {
        setAuth("out");
        return;
      }
      try {
        const loaded = await loadWorkspace();
        const jobs = await loadRemoteBook(loaded.businessId);
        if (cancel) return;
        openBook(jobs, loaded);
        businessId.current = loaded.businessId;
        setShopId(loaded.businessId);
        setBusinessName(loaded.businessName);
        setState(loaded.state);
        setAuth("in");
      } catch (error) {
        if (!cancel) {
          setNotice({
            tone: "error",
            text: error instanceof Error ? error.message : "The shop could not be loaded.",
          });
          setAuth("out");
        }
      }
    });
    return () => {
      cancel = true;
    };
  }, [remote]);

  const client = state.clients.find((item) => item.id === state.clientId) ?? state.clients[0];
  const project = client
    ? (state.projects.find((item) => item.id === state.projectId && item.clientId === client.id) ??
      state.projects.find((item) => item.clientId === client.id))
    : undefined;

  const openProjectId = place.id === "project" || place.id === "design" ? project?.id : undefined;
  useEffect(() => {
    if (!remote || !shopId || !openProjectId || surface==="tasks") return;
    let cancelled = false;
    projectImages(shopId, openProjectId).then(images => {
      if (cancelled || !images.length) return;
      const received=new Map(images.map(doc=>[doc.id,doc]));
      setBook(current => ({
        ...current,
        documents: [
          ...current.documents.map(note => note.projectId === openProjectId ? received.get(note.id) ?? note : note),
          ...images.filter(doc=>!current.documents.some(note=>note.id===doc.id)),
        ],
      }));
    }).catch(error => {
      if (!cancelled) setNotice({tone:"error",text:error instanceof Error ? error.message : "Project images could not be loaded."});
    });
    return () => { cancelled = true; };
  }, [remote, shopId, openProjectId, surface==="tasks"]);

  function patch(which: "global" | "client" | "project", id: string, layer: SettingsLayer) {
    if (which === "global" && !owner) {
      setNotice({tone:"error",text:"Only the owner can change shop settings."});
      return;
    }
    setState((current) => {
      if (which === "global") return { ...current, global: layer };
      if (which === "client") {
        return {
          ...current,
          clients: current.clients.map((item) => (item.id === id ? { ...item, layer } : item)),
        };
      }
      return {
        ...current,
        projects: current.projects.map((item) => (item.id === id ? { ...item, layer } : item)),
      };
    });
    if (remote && id) {
      saves.current?.layer(which + ":" + id, () => saveLayer(which,id,layer));
    }
  }

  function layerOf(scope: Scope): SettingsLayer | undefined {
    if (scope === "shop") return state.global;
    if (scope === "client") return client?.layer;
    return project?.layer;
  }

  function baselineOf(scope: Scope): Settings {
    if (scope === "shop") return APP_DEFAULTS;
    if (scope === "client" || !client) return resolveSettings({ defaults: APP_DEFAULTS, global: state.global }).settings;
    return resolveSettings({ defaults: APP_DEFAULTS, global: state.global, client: client.layer }).settings;
  }

  function effectiveOf(scope: Scope): Settings | undefined {
    if (scope === "shop") return resolveSettings({ defaults: APP_DEFAULTS, global: state.global }).settings;
    if (!client) return undefined;
    if (scope === "client") {
      return resolveSettings({ defaults: APP_DEFAULTS, global: state.global, client: client.layer }).settings;
    }
    if (!project) return undefined;
    return resolveSettings({
      defaults: APP_DEFAULTS,
      global: state.global,
      client: client.layer,
      project: project.layer,
    }).settings;
  }

  function lockedOf(scope: Scope, path: SettingPath) {
    if (scope !== "shop" && state.global.locks?.includes(path)) return true;
    if (scope === "project" && client?.layer.locks?.includes(path)) return true;
    return false;
  }

  function apply(scope: Scope, changes: Change[]) {
    const layer = layerOf(scope);
    if (!layer) return;
    let next = layer;
    for (const change of changes) {
      next = change.value === undefined ? clearValue(next, change.path) : writeLayer(next, change.path, change.value);
    }
    const which = scope === "shop" ? "global" : scope;
    const id = scope === "shop" ? businessId.current : scope === "client" ? (client?.id ?? "") : (project?.id ?? "");
    patch(which, id, next);
  }

  function setUnits(scope: Scope, units: Settings["units"]) {
    const base = baselineOf(scope);
    apply(scope, [
      { path: "units.display", value: units.display === base.units.display ? undefined : units.display },
      { path: "units.fraction", value: units.fraction === base.units.fraction ? undefined : units.fraction },
    ]);
  }

  async function onSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const backend = getBackend();
    if (!backend) return;
    setBusy(true);
    setNotice(null);
    const { error } = await backend.auth.signIn.email({ email, password });
    setBusy(false);
    if (error) {
      setNotice({
        tone: "error",
        text: error.code === "INVALID_EMAIL_OR_PASSWORD" ? "That email or password is not right." : "Sign-in did not complete.",
      });
      return;
    }
    setAuth("checking");
    try {
      const loaded = await loadWorkspace();
      openBook(await loadRemoteBook(loaded.businessId), loaded);
      setShopId(loaded.businessId);
      businessId.current = loaded.businessId;
      setBusinessName(loaded.businessName);
      setState(loaded.state);
      setAuth("in");
    } catch (loadError) {
      setNotice({
        tone: "error",
        text: loadError instanceof Error ? loadError.message : "The shop could not be loaded.",
      });
      setAuth("out");
    }
  }

  async function onReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const backend = getBackend();
    if (!backend || !resetToken) return;
    setBusy(true);
    const { error } = await backend.auth.resetPassword({ token: resetToken, newPassword: password });
    setBusy(false);
    if (error) {
      setNotice({ tone: "error", text: "That reset link did not work. Ask for a new one." });
      return;
    }
    window.history.replaceState({}, "", window.location.pathname);
    setNotice({ tone: "info", text: "Password saved. Sign in with it." });
  }

  async function onForgot() {
    const email = window.prompt("Email for the password reset");
    if (!email) return;
    const backend = getBackend();
    if (!backend) return;
    const { error } = await backend.auth.requestPasswordReset({
      email,
      redirectTo: window.location.origin + window.location.pathname,
    });
    setNotice(
      error
        ? { tone: "error", text: "The reset email was not sent." }
        : { tone: "info", text: "If that account exists, a reset link is on its way." },
    );
  }

  async function onSignOut() {
    if (saves.current && !(await saves.current.flush()) &&
        !window.confirm("Some changes are still unsaved. Sign out and discard them?")) return;
    saves.current = null;
    setSync({pending:false});
    const backend = getBackend();
    if (backend) await backend.auth.signOut();
    businessId.current = "";
    setShopId("");
    sessionStorage.removeItem("cabinet-studio-active-shop");
    localStorage.removeItem("cabinet-studio-claude-chat");
    localStorage.removeItem("cabinet-studio-claude-key");
    clearConnection(aiScope);
    clearProviders(aiScope);
    const history = chatKey(aiScope);
    for (const key of Object.keys(localStorage)) {
      if (key === history || key.startsWith(history + ":")) localStorage.removeItem(key);
    }
    setAiConnection(null);
    setBook(emptyBook());
    setAskOpen(false);
    setPendingShare(undefined);
    setDraftQuote(null);
    mcpShopIds.current.clear();
    setState(emptyState());
    setPlace({ id: "projects" });
    setAuth("out");
  }

  async function importBackup(text: string) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      setNotice({ tone: "error", text: "That file is not JSON." });
      return;
    }
    const imported = importCabinetQuoteBackup(data);
    if (!imported.jobs.length) {
      setNotice({ tone: "error", text: imported.errors[0] ?? "The backup has no jobs." });
      return;
    }
    const material = owner && imported.colors.length
      ? legacyMelamine(imported.colors.map((color) => ({ id: color.id, name: color.name, hex: color.hex, price: color.price })))
      : null;
    if (!remote || !businessId.current) {
      const clients = imported.jobs.map((job) => ({ id: crypto.randomUUID(), name: job.customer, layer: { values: {} } }));
      const projects = imported.jobs.map((job, index) => ({
        id: crypto.randomUUID(),
        clientId: clients[index].id,
        name: job.name,
        layer: { values: {} },
      }));
      const parts: Record<string, JobPart[]> = {};
      projects.forEach((projectRow, index) => {
        parts[projectRow.id] = imported.jobs[index].parts.map((part) => ({ ...part, id: crypto.randomUUID() }));
      });
      setState((current) => ({
        ...current,
        clients: [...current.clients, ...clients],
        projects: [...current.projects, ...projects],
        clientId: clients[0]?.id ?? current.clientId,
        projectId: projects[0]?.id ?? current.projectId,
      }));
      setBook((current) => ({
        ...current,
        materials: material ? [...current.materials.filter((item) => item.id !== material.id), material] : current.materials,
        parts: { ...current.parts, ...parts },
        details: {
          ...current.details,
          ...Object.fromEntries(projects.map((projectRow, index) => [
            projectRow.id,
            { ...emptyDetails(), quoteName: imported.jobs[index].name, phone: imported.jobs[index].phone, address: imported.jobs[index].address },
          ])),
        },
      }));
      setNotice({ tone: "info", text: `${imported.jobs.length} job${imported.jobs.length === 1 ? "" : "s"} imported.` });
      return;
    }
    const shop = businessId.current;
    setBusy(true);
    try {
      for (const job of imported.jobs) {
        const client = await addClient(shop, job.customer);
        const projectRow = await addProject(shop, client.id, job.name);
        setBook(current=>({...current,parts:{...current.parts,[projectRow.id]:job.parts.map(part=>({...part,id:crypto.randomUUID()}))}}));
        setState((current) => ({
          ...current,
          clients: [...current.clients, client],
          projects: [...current.projects, projectRow],
        }));
      }
      if (material) {
        setBook((current) => ({ ...current, materials: [...current.materials.filter((item) => item.id !== material.id), material] }));
      }
      setNotice({ tone: "info", text: `${imported.jobs.length} job${imported.jobs.length === 1 ? "" : "s"} imported.` });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "The backup was not imported." });
    } finally {
      setBusy(false);
    }
  }

  async function createClient(name: string) {
    if (remote) {
      if (!businessId.current) return;
      setBusy(true);
      try {
        const created = await addClient(businessId.current, name);
        setState((current) => ({ ...current, clients: [...current.clients, created], clientId: created.id }));
        setPlace({ id: "client" });
      } catch (error) {
        setNotice({ tone: "error", text: error instanceof Error ? error.message : "The client was not added." });
      } finally {
        setBusy(false);
      }
      return;
    }
    const created = { id: crypto.randomUUID(), name, layer: { values: {} } };
    setState((current) => ({ ...current, clients: [...current.clients, created], clientId: created.id }));
    setPlace({ id: "client" });
  }

  async function createProject(clientId: string, name: string, mode: Start, customer: string, guided?: GuidedJob) {
    setBusy(true);
    setNotice(null);
    try {
      if (!clientId) {
        const created = remote ? await addClient(shopId, customer) : { id: crypto.randomUUID(), name: customer, layer: { values: {} } };
        clientId = created.id;
        setState(current => ({ ...current, clients: [...current.clients, created] }));
      }
      const created = remote ? await addProject(shopId, clientId, name, guided?.layer.values) : { id: crypto.randomUUID(), clientId, name, layer: guided?.layer ?? { values: {} } };
      if (guided) {
        setBook(current => ({ ...current, parts: { ...current.parts, [created.id]: guided.parts }, details: { ...current.details, [created.id]: guided.details } }));
      }
      setState(current => ({ ...current, projects: [...current.projects, created], clientId, projectId: created.id }));
      setRenderRequest(false);
      setFocusDiscussion("");
      setCreating(false);
      setSurface(mode === "tasks" ? "tasks" : mode === "present" ? "design" : mode === "design" ? "designer" : "pieces");
      setStart(guided || mode==="tasks"||mode==="present"?null:mode);
      setPlace({ id: "project" });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "The project could not be created." });
    } finally {
      setBusy(false);
    }
  }

  const jobParts = project ? (book.parts[project.id] ?? []) : [];
  const workbook = useWorkbook(remote && openProjectId && jobParts.length ? book.details[openProjectId]?.savedGuide : undefined);

  async function saveParts(parts: JobPart[]) {
    if (!project) return;
    const projectId = project.id;
    setBook((current) => ({ ...current, parts: { ...current.parts, [projectId]: parts } }));
    setPlace({ id: "project" });

  }

  function jobMaterials(id?: string) {
    const catalog = book.materials.length ? book.materials : sampleMaterials();
    return id ? [...(book.details[id]?.projectMaterials ?? []), ...catalog] : catalog;
  }

  function jobDetails(projectId: string): JobDetails {
    const stored = book.details[projectId] ?? emptyDetails();
    const first = jobMaterials(projectId)[0];
    if (!first || stored.boxMaterialId) return stored;
    const color = first.colors[0]?.id ?? "";
    return { ...stored, boxMaterialId: first.id, boxColorId: color, frontMaterialId: first.id, frontColorId: color };
  }

  function kerfSource(clientName: string, projectName: string) {
    if (!client || !project) return "the app";
    const field = resolveSettings({
      defaults: APP_DEFAULTS,
      global: state.global,
      client: client.layer,
      project: project.layer,
    }).fields["stock.kerfIn"];
    const who = field.source === "default" ? "the app" : field.source === "global" ? "the shop" : field.source === "client" ? clientName : projectName;
    return field.locked ? `${who}, locked` : who;
  }

  async function sendQuote(shared: string[] = []) {
    if (!project || busy || sync.pending) return;
    const settings = effectiveOf("project");
    if (!settings) return;
    const details=jobDetails(project.id);
    if (workbook.state === "loading" || workbook.state === "error") {
      setNotice({tone:"error",text:"Check the original layout in Cut list before quoting."});
      return;
    }
    const estimate=runJob(jobParts,details,jobMaterials(project.id),settings,workbook.plan).estimate;
    if(estimate.total==null) {
      setNotice({tone:"error",text:"Resolve the missing items in Price before creating a quote."});
      return;
    }
    const quote = quoteFromJob(details.quoteName.trim() || project.name, estimate);
    quote.notes.push(...proposalTerms(estimate.total, settings.quote.depositPct, details.leadTime));
    const sent: SentQuote = {
      token: crypto.randomUUID(), projectId: project.id, projectName: quote.projectName, status: "sent", quote,
      scene: sceneFor(details,jobMaterials(project.id)),
      documents: book.documents.filter(note=>note.projectId===project.id && note.kind!=="price" && shared.includes(note.id))
        .map(({kind,title,image})=>({kind,title,image})),
      signer: "",
    };
    if(remote) setPendingShare(sent);
    else setBook(current=>({...current,quotes:[...current.quotes,sent]}));
  }

  async function fileNote(kind: DocNote["kind"], title: string, image?:string) {
    if (!project) return;
    const note: DocNote = { id: crypto.randomUUID(), projectId: project.id, kind, title, image };
    try {
      if (remote) note.id=await addDocument(shopId,note);
      setBook(current=>({...current,documents:[...current.documents,note]}));
      const waiting = book.pictures.find(job=>job.projectId===project.id && job.status==="queued");
      if (kind==="render" && image && waiting) {
        if(remote) await finishPicture(waiting.id,title);
        setBook(current=>({...current,pictures:current.pictures.map(job=>job.id===waiting.id ? {...job,status:"done",picture:title}:job)}));
      }
    } catch (error) {
      setNotice({tone:"error",text:error instanceof Error ? error.message : "The file could not be saved."});
    }
  }

  function appendPreview(note:DocNote) {
    setBook(current=>({...current,documents:[...current.documents,note]}));
  }

  function queuePicture() {
    if (!project) return;
    if (!remote) {
      const job = { id: crypto.randomUUID(), projectId: project.id, status: "queued" as const, picture: "" };
      setBook((current) => ({ ...current, pictures: [...current.pictures, job] }));
      return;
    }
    setRenderRequest(true);
    setSurface("tasks");
    setPlace({ id: "project" });
  }

  function coerceSetting(key: SettingPath, raw: unknown): unknown {
    const entry = settingEntry(key);
    if (entry?.type === "number" && typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    if (entry?.type === "bool" && raw === "true") return true;
    if (entry?.type === "bool" && raw === "false") return false;
    return raw;
  }

  async function applyClaude(change: ShopWriteback): Promise<Map<string, string>> {
    const linked = new Map<string, string>();
    for (const job of change.created) {
      const shopProjectId = await saveMcpJob(job, change.parts[job.id] ?? []);
      if (shopProjectId) linked.set(job.id, shopProjectId);
    }
    const liveState = stateRef.current ?? state;
    const liveBook = bookRef.current ?? book;
    const known = new Set([...liveState.projects.map((item) => item.id), ...linked.values()]);
    const changedParts = Object.entries(change.parts).filter(([id, list]) => {
      const shopProjectId = linked.get(id) ?? mcpShopIds.current.get(id) ?? id;
      if (linked.has(id)) return false;
      return known.has(shopProjectId) && JSON.stringify(liveBook.parts[shopProjectId] ?? []) !== JSON.stringify(list);
    });
    const catalogChanged = JSON.stringify(jobMaterials()) !== JSON.stringify(change.materials);
    if (catalogChanged && !owner) setNotice({tone:"error",text:"Only the owner can change the shop catalog."});
    if (changedParts.length || (catalogChanged && owner)) {
      setBook((current) => {
        const parts = { ...current.parts };
        for (const [id, list] of changedParts) parts[mcpShopIds.current.get(id) ?? id] = list;
        const materials = catalogChanged && owner ? change.materials : current.materials;
        const next = { ...current, parts, materials };
        bookRef.current = next;
        return next;
      });
    }
    for (const file of change.files) {
      const shopProjectId = linked.get(file.jobId) ?? mcpShopIds.current.get(file.jobId) ?? file.jobId;
      if (shopProjectId === project?.id || !known.has(shopProjectId)) continue;
      const note: DocNote = { id: crypto.randomUUID(), projectId: shopProjectId, kind: "plan", title: file.title };
      setBook((current) => {
        const next = { ...current, documents: [...current.documents, note] };
        bookRef.current = next;
        return next;
      });
      if (remote && shopId) {
        void addDocument(shopId, note).catch((error: unknown) => {
          setNotice({ tone: "error", text: error instanceof Error ? error.message : "The note was not filed." });
        });
      }
    }
    // A command can target any job, including one created in this batch.
    for (const { jobId, command } of change.queued) {
      const id = linked.get(jobId) ?? mcpShopIds.current.get(jobId) ?? jobId;
      const target = liveState.projects.find(item => item.id === id);
      const customer = liveState.clients.find(item => item.id === target?.clientId);
      if (!target || !customer) {
        setNotice({tone:"error",text:"The requested project is no longer available."});
        continue;
      }
      try {
        if (command === "cad.export") {
          await requestWork(target, "plan", "Export CAD drawing", "Return a PNG or JPEG preview of the exported drawing.");
        } else {
          const details = jobDetails(id);
          const materials = [...(details.projectMaterials ?? []), ...(owner ? change.materials : jobMaterials())];
          const parts = change.parts[jobId] ?? liveBook.parts[id] ?? [];
          const settings = resolveSettings({
            defaults: APP_DEFAULTS, global: liveState.global, client: customer.layer, project: target.layer,
          }).settings;
          const scene = runJob(parts, details, materials, settings).layoutChanged ? undefined : sceneFor(details, materials);
          await requestWork(target, "render", "Render cabinet layout", "", null, "", scene);
        }
        setNotice({tone:"info",text:"Task added to Work for " + target.name + "."});
      } catch {
        setNotice({tone:"error",text:"The task could not be saved for " + target.name + ". Try again in Work."});
      }
    }
    if (!project) return linked;
    let layer = project.layer;
    for (const [key, raw] of Object.entries(change.settingsChanged)) {
      if (!SETTING_PATHS.includes(key as SettingPath)) continue;
      layer = writeLayer(layer, key as SettingPath, coerceSetting(key as SettingPath, raw));
    }
    for (const key of change.settingsCleared) {
      if (SETTING_PATHS.includes(key as SettingPath)) layer = clearValue(layer, key as SettingPath);
    }
    for (const key of change.locksAdded) {
      if (SETTING_PATHS.includes(key as SettingPath) && !(layer.locks ?? []).includes(key as SettingPath)) layer = toggleLock(layer, key as SettingPath);
    }
    for (const key of change.locksRemoved) {
      if ((layer.locks ?? []).includes(key as SettingPath)) layer = toggleLock(layer, key as SettingPath);
    }
    if (layer !== project.layer) patch("project", project.id, layer);
    for (const rename of change.renames) {
      if (!known.has(rename.id) || !rename.name) continue;
      setState((current) => ({
        ...current,
        projects: current.projects.map((item) => (item.id === rename.id ? { ...item, name: rename.name } : item)),
      }));
    }
    const materialId = change.boxMaterial[project.id];
    if (materialId) {
      const projectId = project.id;
      setBook((current) => ({
        ...current,
        details: {
          ...current.details,
          [projectId]: { ...(current.details[projectId] ?? emptyDetails()), boxMaterialId: materialId },
        },
      }));
    }
    for (const file of change.files) {
      if (file.jobId === project.id) void fileNote("plan", file.title);
    }
    if (change.quotesSent.includes(project.id)) void sendQuote();
    return linked;
  }
  applyRef.current = applyClaude;

  async function saveMcpJob(
    job: { id: string; name: string; customer: string },
    parts: JobPart[],
  ): Promise<string | null> {
    const live = stateRef.current ?? state;
    const liveBook = bookRef.current ?? book;
    const name = job.name || "New job";
    const customer = job.customer || name;
    if (live.projects.some((item) => item.id === job.id)) return job.id;
    if (remote) {
      if (!businessId.current) return null;
      const client =
        live.clients.find((item) => item.name === customer) ?? (await addClient(businessId.current, customer));
      const created = await addProject(businessId.current, client.id, name);

      mcpShopIds.current.set(job.id, created.id);
      const currentState = stateRef.current ?? live;
      const currentBook = bookRef.current ?? liveBook;
      const nextState: WorkspaceState = {
        ...currentState,
        clients: currentState.clients.some((item) => item.id === client.id) ? currentState.clients : [client, ...currentState.clients],
        projects: [created, ...currentState.projects],
      };
      const nextBook: JobBook = { ...currentBook, parts: { ...currentBook.parts, [created.id]: parts } };
      stateRef.current = nextState;
      bookRef.current = nextBook;
      setState(nextState);
      setBook(nextBook);
      return created.id;
    }
    const client = live.clients.find((item) => item.name === customer) ?? {
      id: crypto.randomUUID(),
      name: customer,
      layer: { values: {} },
    };
    const created = { id: job.id, clientId: client.id, name, layer: { values: {} } };
    mcpShopIds.current.set(job.id, created.id);
    const nextState: WorkspaceState = {
      ...live,
      clients: live.clients.some((item) => item.id === client.id) ? live.clients : [client, ...live.clients],
      projects: [created, ...live.projects],
    };
    const nextBook: JobBook = { ...liveBook, parts: { ...liveBook.parts, [created.id]: parts } };
    stateRef.current = nextState;
    bookRef.current = nextBook;
    setState(nextState);
    setBook(nextBook);
    return created.id;
  }

  async function resetShop() {
    if (!remote) {
      setState(seedState());
      setBook(emptyBook());
      setPlace({ id: "projects" });
      return;
    }
    if (!owner || !sampleSeedEnabled() || !shopId || busy || sync.pending) return;
    setBusy(true);
    try {
      await resetSample(shopId);
      const loaded = await loadWorkspace();
      setState(loaded.state);
      openBook(await loadRemoteBook(shopId), loaded);
      setPlace({ id: "projects" });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "The sample was not reset." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (expert || place.id !== "shop") return;
    if (place.tab === "settings" || place.tab === "agents" || place.tab === "data") {
      setPlace({ id: "shop", tab: "setup" });
    }
  }, [expert, place]);

  if (quoteToken) {
    return <CustomerPage token={quoteToken} remote={remote} />;
  }

  if (remote && auth === "checking" && !resetToken) {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-8">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (remote && resetToken) {
    return (
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4 px-4 pt-8">
        <div className="flex flex-col gap-1">
          <h1 id="reset-title" className="text-2xl font-semibold tracking-tight">
            Choose a password
          </h1>
          <p className="text-sm text-muted-foreground">Use at least 12 characters.</p>
        </div>
        {notice ? <Notice notice={notice} /> : null}
        <Card>
          <CardContent>
            <form aria-labelledby="reset-title" onSubmit={onReset}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="new-password">New password</FieldLabel>
                  <Input id="new-password" name="password" type="password" autoComplete="new-password" required minLength={12} />
                </Field>
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving…" : "Save password"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (remote && auth !== "in") {
    return (
      <div className="welcome">
        <WelcomeArt />
        <div className="mx-auto flex w-full max-w-sm flex-col gap-5 p-6">
        <div className="flex flex-col gap-1">
          <h1 id="signin-title" className="text-2xl font-semibold tracking-tight">
            Sign in to the shop
          </h1>
          <p className="text-sm text-muted-foreground">Use your invitation email and password to open your projects.</p>
          {connectorRequest ? <p role="status" className="text-sm">Sign in to connect Claude to your shop.</p> : null}
        </div>
        {notice ? <Notice notice={notice} /> : null}
        <Card>
          <CardHeader>
            <CardTitle>Shop account</CardTitle>
          </CardHeader>
          <CardContent>
            <form aria-labelledby="signin-title" onSubmit={onSignIn}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input id="email" name="email" type="email" autoComplete="username" required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input id="password" name="password" type="password" autoComplete="current-password" required />
                </Field>
                <Button type="submit" disabled={busy}>
                  {busy ? "Signing in…" : "Sign in"}
                </Button>
                <Button type="button" variant="link" onClick={onForgot}>
                  Forgot password
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        <a className="examples-entry" href="?guide">Plan a cabinet job without signing in →</a>
        <a className="examples-entry" href="?examples">Explore examples without signing in <span aria-hidden="true">→</span></a>
        </div>
      </div>
    );
  }

  if (remote && connectorRequest && shopId) {
    return (
      <div className="welcome">
        <div className="mx-auto flex w-full max-w-md flex-col gap-3 p-6">
          <ConnectorConsent requestId={connectorRequest} shops={[{ id: shopId, name: businessName }]} defaultShop={shopId} />
          <Button type="button" variant="link" onClick={closeConnectorRequest}>Go to the shop</Button>
        </div>
      </div>
    );
  }

  const scope = place.id === "guide" || place.id === "expert" ? place.scope : undefined;
  const goalFallback: GoalKey[] = !scope
    ? APP_DEFAULTS.cutting.goalOrder
    : scope === "shop"
      ? APP_DEFAULTS.cutting.goalOrder
      : scope === "client" || !client
        ? resolveSettings({ defaults: APP_DEFAULTS, global: state.global }).settings.cutting.goalOrder
        : resolveSettings({ defaults: APP_DEFAULTS, global: state.global, client: client.layer }).settings.cutting.goalOrder;

  function openJob(clientId:string, projectId:string, view:ProjectSurface = "pieces") {
    setStart(null);
    setGuiding(false);
    setRenderRequest(false);
    setState(current => ({...current, clientId, projectId}));
    setFocusDiscussion("");
    setSurface(view);
    setPlace({id:"project"});
    window.scrollTo(0,0);
  }
  function newProject() {
    setPlace({id:"projects"});
    setGuiding(false);
    setCreating(true);
  }

  return (
    <AiContext.Provider value={ai}>
    <Shell
      section={navOf(place)}
      active={place.id !== "project" ? undefined : surface === "install" ? "install" : surface === "design" || surface === "designer" ? "design" : "cut"}
      onJob={view => {
        const target = project ?? state.projects[0];
        if (target) openJob(target.clientId,target.id,view);
        else newProject();
      }}
      onNew={newProject}
      onNavigate={(id) => {
        window.scrollTo(0,0);
        setGuiding(false);
        if (id === "shop") setPlace({ id: "shop", tab: "materials" });
        else setPlace({ id });
      }}
      showSignOut={remote}
      onSignOut={onSignOut}
      onAsk={() => setAskOpen(true)}
      expert={expert}
      onExpert={setExpert}
      ask={
        askOpen ? (
          <AskPanel
            projects={state.projects.map((item) => ({
              id: item.id,
              name: item.name,
              customer: state.clients.find((client) => client.id === item.clientId)?.name ?? "",
            }))}
            parts={book.parts}
            materials={jobMaterials()}
            settings={(project ? effectiveOf("project") : effectiveOf("shop")) ?? null}
            locks={project?.layer.locks ?? []}
            openJobId={project?.id ?? ""}
            shopId={remote ? shopId : undefined}
            onWrite={applyClaude}
            onClose={() => setAskOpen(false)}
          />
        ) : null
      }
    >
      {pendingShare && <PublishDialog key={pendingShare.token} pid={pendingShare.projectId} title={"Quote · "+pendingShare.projectName}
        draft={{kind:"quote",snapshot:{quote:pendingShare.quote,scene:pendingShare.scene,documents:pendingShare.documents}}}
        onCreated={()=>setBook(current=>({...current,quotes:[...current.quotes,pendingShare]}))}
        onClose={()=>setPendingShare(undefined)}/>}
      {sync.error ? (
        <div className="saving max-w-sm border border-edge shadow" role="alert">
          <p>Unsaved changes. {sync.error}</p>
          <button type="button" className="studio-action mt-2" onClick={() => saves.current?.retry()}>Retry save</button>
        </div>
      ) : sync.pending && <span className="saving" role="status">Saving…</span>}
      {notice ? <Notice notice={notice} /> : null}
      {place.id === "providers" && <AiProviders />}
      {place.id === "work" && <Work projects={state.projects} onPreview={appendPreview} onOpen={(id,discussion)=>{
        const target=state.projects.find(p=>p.id===id);
        if(!target)return;
        setState(current=>({...current,clientId:target.clientId,projectId:id}));
        setStart(null);
        setFocusDiscussion(discussion??"");
        setSurface(discussion?"design":"pieces");
        setPlace({id:"project"});
      }}/>}
      {place.id === "projects" ? (
        <ProjectsScreen
          creating={creating}
          setCreating={setCreating}
          currentId={state.projectId}
          guiding={guiding}
          onGuide={setGuiding}
          guide={<Planner global={state.global} clients={state.clients} catalog={book.materials} savedMap={book.materialMap} busy={busy}
            onSave={(id,name,customer,job)=>createProject(id,name,"manual",customer,job)} />}
          sample={!remote}
          savedSites={sync.savedSites}
          clients={state.clients}
          groups={state.clients.map((item) => ({
            client: item,
            projects: state.projects
              .filter((job) => job.clientId === item.id)
              .map((job) => {
                const settings = resolveSettings({defaults: APP_DEFAULTS, global:state.global, client:item.layer, project:job.layer}).settings;
                return {
                  project:job,
                  line:jobLine(settings),
                  run:()=>runJob(book.parts[job.id] ?? [], jobDetails(job.id), jobMaterials(job.id), settings),
                };
              }),
          }))}
          book={book}
          busy={busy}
          onOpen={openJob}
          onCreate={createProject}
          onReset={() => {
            setState(seedState());
            setBook((current) => ensureSample(current, true));
            setPlace({ id: "projects" });
          }}
          onQuickCut={() => setPlace({ id: "cutlist" })}
        />
      ) : null}
      {place.id === "project" && client && project && effectiveOf("project") ? (
        <JobFlow
          projects={state.projects.map(job => ({
            id: job.id, name: job.name, client: state.clients.find(item => item.id === job.clientId)?.name,
          }))}
          onSwitch={id=>{
            const target = state.projects.find(p=>p.id===id);
            if(target) openJob(target.clientId,id,surface==="designer"?"design":surface);
          }}
          workbook={workbook}
          siteSaved={!remote || sync.savedSites?.[project.id] === book.details[project.id]?.site}
          key={project.id}
          projectId={project.id}
          start={start}
          remote={remote}
          locked={path => lockedOf("project", path)}
          change={(path, value) => apply("project", [{ path, value }])}
          projectName={project.name}
          clientName={client.name}
          settings={effectiveOf("project")!}
          kerfSource={kerfSource(client.name, project.name)}
          parts={jobParts}
          details={book.details[project.id]}
          materials={jobMaterials(project.id)}
          materialMap={book.materialMap}
          quoteLink={(() => {
            const sent = [...book.quotes].reverse().find((item) => item.projectId === project.id);
            return sent && !remote ? `${window.location.origin}${window.location.pathname}?quote=${sent.token}` : "";
          })()}
          onParts={(parts) => {
            const projectId = project.id;
            setBook((current) => ({ ...current, parts: { ...current.parts, [projectId]: parts } }));
          }}
          onDetails={(details) => {
            const projectId = project.id;
            setBook((current) => ({ ...current, details: { ...current.details, [projectId]: details } }));
          }}
          onMap={(map) => {
            if (!owner) return;
            const materialMap = Object.fromEntries(Object.entries(map).filter(([, entry]) =>
              jobMaterials().some(material => material.id === entry.materialId)
            ));
            setBook(current => JSON.stringify(current.materialMap) === JSON.stringify(materialMap) ? current : { ...current, materialMap });
          }}
          documents={book.documents.filter(n=>n.projectId===project.id && n.kind!=="price" && n.image)}
          sending={busy || sync.pending}
          onSend={(ids) => void sendQuote(ids)}
          onAsk={() => setAskOpen(true)}
          onUnits={(units) => setUnits("project", units)}
          onProjects={() => setPlace({ id: "projects" })}
          expert={expert}
          surface={surface}
          onPreview={appendPreview}
          renderRequest={renderRequest}
          focusDiscussion={focusDiscussion}
          onSurface={next=>{setFocusDiscussion("");setRenderRequest(false);setSurface(next);}}
          design={
            <DesignScreen
              documents={book.documents.filter((note) => note.projectId === project.id)}
              pictures={book.pictures.filter((job) => job.projectId === project.id)}
              onAdd={(kind, title, image) => void fileNote(kind, title, image)}
              onQueue={() => void queuePicture()}
            />
          }
          files={
            <FilesPanel
              documents={book.documents.filter((note) => note.projectId === project.id)}
              pictures={book.pictures.filter((job) => job.projectId === project.id)}
            />
          }
        />
      ) : null}
      {place.id === "clients" ? (
        <ClientsScreen
          clients={state.clients.map((item) => ({
            client: item,
            line: jobLine(resolveSettings({ defaults: APP_DEFAULTS, global: state.global, client: item.layer }).settings),
            projects: state.projects.filter((job) => job.clientId === item.id).length,
          }))}
          onOpen={(clientId) => {
            setState((current) => ({ ...current, clientId }));
            setPlace({ id: "client" });
          }}
          onCreate={(name) => void createClient(name)}
        />
      ) : null}
      {place.id === "client" && client ? (
        <ClientScreen
          name={client.name}
          settings={effectiveOf("client")!}
          onSetup={() => setPlace({ id: "guide", scope: "client", step: 0 })}
          onExpert={() => setPlace({ id: "expert", scope: "client" })}
        />
      ) : null}
      {place.id === "shop" && effectiveOf("shop") ? (
        <ShopScreen
          name={businessName}
          expert={expert}
          tab={place.tab ?? "setup"}
          onTab={(tab) => setPlace({ id: "shop", tab })}
        >
          {(place.tab ?? "setup") === "setup" ? (
            <Guide
              key="shop-setup"
              variant="quick"
              businessName={businessName}
              step={place.step ?? 0}
              scopeNote={SCOPE_NOTE.shop}
              effective={effectiveOf("shop")!}
              baseline={baselineOf("shop")}
              locked={(path) => lockedOf("shop", path)}
              onStep={(step) => setPlace({ id: "shop", tab: "setup", step })}
              onApply={(changes) => apply("shop", changes)}
              onDone={() => setPlace({ id: "projects" })}
            />
          ) : null}
          {place.tab === "prices" ? <ScopeSettings owner={owner} clients={state.clients} projects={state.projects}
            client={client} project={project} effective={effectiveOf} baseline={baselineOf} locked={lockedOf} apply={apply}
            select={(clientId, projectId) => setState(current => ({ ...current, clientId, projectId }))} /> : null}
          {place.tab === "materials" ? <MaterialsScreen readOnly={!owner} mode="materials" units={effectiveOf("shop")!.units} onUnits={(units) => setUnits("shop", units)} materials={jobMaterials()} onChange={(materials) => setBook((current) => ({ ...current, materials }))} /> : null}
          {place.tab === "book" ? <MaterialsScreen readOnly={!owner} mode="book" units={effectiveOf("shop")!.units} onUnits={(units) => setUnits("shop", units)} materials={jobMaterials()} onChange={(materials) => setBook((current) => ({ ...current, materials }))} /> : null}
          {place.tab === "settings" ? (
            <ExpertSettings
              layer={state.global}
              units={effectiveOf("shop")!.units}
              canLock
              blocked={(path) => lockedOf("shop", path)}
              goalFallback={APP_DEFAULTS.cutting.goalOrder}
              onLayer={(layer) => patch("global", businessId.current, layer)}
            />
          ) : null}
          {place.tab === "team" && (
            <>
              <Team shopId={shopId} saving={sync.pending} />
              {remote && shopId && <ShopAiPanel key={shopId} shopId={shopId} />}
            </>
          )}
          {place.tab === "agents" ? <AgentsPanel /> : null}
          {place.tab === "data" ? (
            <div className="flex max-w-lg flex-col gap-4">
              <BackupPanel onImport={(text) => void importBackup(text)} />
              <MembersScreen members={remote ? members : [{ userId: "this browser", role: "owner" }]} />
              {!remote || (owner && sampleSeedEnabled()) ? (
                <Button type="button" variant="ghost" className="self-start" disabled={remote && (busy || sync.pending)} onClick={() => void resetShop()}>
                  Reset sample clients
                </Button>
              ) : null}
            </div>
          ) : null}
        </ShopScreen>
      ) : null}
      {place.id === "guide" && effectiveOf(place.scope) ? (
        <Guide
          key={place.scope}
          step={place.step}
          scopeNote={SCOPE_NOTE[place.scope]}
          effective={effectiveOf(place.scope)!}
          baseline={baselineOf(place.scope)}
          locked={(path) => lockedOf(place.scope, path)}
          onStep={(step) => setPlace({ id: "guide", scope: place.scope, step })}
          onApply={(changes) => apply(place.scope, changes)}
          onDone={() => setPlace(summaryOf(place.scope))}
        />
      ) : null}
      {place.id === "expert" && layerOf(place.scope) ? (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">All settings</h1>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Level</legend>
            <LevelChoice
              name="Shop"
              detail={businessName}
              checked={place.scope === "shop"}
              onChoose={() => setPlace({ id: "expert", scope: "shop" })}
            />
            {client ? (
              <LevelChoice
                name={client.name}
                detail="This client"
                checked={place.scope === "client"}
                onChoose={() => setPlace({ id: "expert", scope: "client" })}
              />
            ) : null}
            {project ? (
              <LevelChoice
                name={project.name}
                detail="This job"
                checked={place.scope === "project"}
                onChoose={() => setPlace({ id: "expert", scope: "project" })}
              />
            ) : null}
          </fieldset>
          <ExpertSettings
            key={place.scope}
            layer={layerOf(place.scope)!}
            units={effectiveOf(place.scope)!.units}
            canLock={place.scope !== "project"}
            blocked={(path) => lockedOf(place.scope, path)}
            goalFallback={goalFallback}
            onLayer={(layer) => {
              const which = place.scope === "shop" ? "global" : place.scope;
              const id = place.scope === "shop" ? businessId.current : place.scope === "client" ? client!.id : project!.id;
              patch(which, id, layer);
            }}
          />
        </div>
      ) : null}
      {place.id === "import" && project ? (
        <ImportScreen count={jobParts.length} onSave={(parts) => void saveParts(parts)} onBack={() => setPlace({ id: "project" })} />
      ) : null}
      {place.id === "estimate" && project && effectiveOf("project") ? (
        <EstimateScreen
          parts={jobParts}
          settings={effectiveOf("project")!}
          sheetCount={
            optimize(
              {
                parts: jobParts,
                stock: {
                  lengthIn: effectiveOf("project")!.stock.sheetLengthIn,
                  widthIn: effectiveOf("project")!.stock.sheetWidthIn,
                  quantity: effectiveOf("project")!.stock.quantity,
                  cost: effectiveOf("project")!.stock.sheetCost,
                },
                kerfIn: effectiveOf("project")!.stock.kerfIn,
                trimIn: effectiveOf("project")!.stock.trimIn,
                mode: effectiveOf("project")!.cutting.mode,
                grain: jobParts.some((part) => part.grain),
              },
              effectiveOf("project")!.cutting.goalOrder,
            ).sheetCount
          }
          cutLengthIn={
            optimize(
              {
                parts: jobParts,
                stock: {
                  lengthIn: effectiveOf("project")!.stock.sheetLengthIn,
                  widthIn: effectiveOf("project")!.stock.sheetWidthIn,
                  quantity: effectiveOf("project")!.stock.quantity,
                  cost: effectiveOf("project")!.stock.sheetCost,
                },
                kerfIn: effectiveOf("project")!.stock.kerfIn,
                trimIn: effectiveOf("project")!.stock.trimIn,
                mode: effectiveOf("project")!.cutting.mode,
                grain: jobParts.some((part) => part.grain),
              },
              effectiveOf("project")!.cutting.goalOrder,
            ).cutLengthIn
          }
          sheetLocked={lockedOf("project", "stock.sheetCost")}
          onUseSheetPrice={() => {
            if (!project || lockedOf("project", "stock.sheetCost")) return;
            patch("project", project.id, writeLayer(project.layer, "stock.sheetCost", SAMPLE_RATES.whiteSheetUsd));
          }}
          onQuote={(quote) => {
            setDraftQuote(quote);
            setPlace({ id: "quote" });
          }}
          onBack={() => setPlace({ id: "project" })}
        />
      ) : null}
      {place.id === "quote" && project ? (
        <QuoteScreen
          projectName={project.name}
          quote={draftQuote}
          link={(() => {
            const sent = [...book.quotes].reverse().find((item) => item.projectId === project.id);
            return sent && !remote ? `${window.location.origin}${window.location.pathname}?quote=${sent.token}` : "";
          })()}
          onSend={() => void sendQuote()}
          onBack={() => setPlace({ id: "project" })}
        />
      ) : null}
      {place.id === "design" && project ? (
        <DesignScreen
          documents={book.documents.filter((note) => note.projectId === project.id)}
          pictures={book.pictures.filter((job) => job.projectId === project.id)}
          onAdd={(kind, title, image) => void fileNote(kind, title, image)}
          onQueue={() => void queuePicture()}
          onBack={() => setPlace({ id: "project" })}
        />
      ) : null}
      {place.id === "materials" ? (
        <MaterialsScreen readOnly={!owner}
          materials={jobMaterials()}
          units={effectiveOf("shop")!.units}
          onUnits={(units) => setUnits("shop", units)}
          onChange={(materials) => setBook((current) => ({ ...current, materials }))}
          onBack={() => setPlace({ id: "shop" })}
        />
      ) : null}
      {place.id === "members" ? (
        <MembersScreen
          members={remote ? members : [{ userId: "this browser", role: "owner" }]}
          onBack={() => setPlace({ id: "shop" })}
        />
      ) : null}
      {place.id === "cutlist" ? (
        client && project && effectiveOf("project") ? (
          <Cutlist
            clientName={client.name}
            projectName={project.name}
            settings={effectiveOf("project")!}
            parts={jobParts}
            onImport={() => setPlace({ id: "import" })}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Open a project first</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )
      ) : null}
      <ConnectSheet
        open={!!connectOpen}
        openRouter={connectOpen === "router"}
        notice={connectNotice}
        onClose={() => setConnectOpen(null)}
        shopId={remote && shopId ? shopId : undefined}
        shopName={businessName}
      />
    </Shell>
    </AiContext.Provider>
  );
}

function LevelChoice({
  name,
  detail,
  checked,
  onChoose,
}: {
  name: string;
  detail: string;
  checked: boolean;
  onChoose: () => void;
}) {
  return (
    <label className="choice">
      <input type="radio" name="settings-level" checked={checked} onChange={onChoose} />
      <span>
        <span className="font-medium">{name}</span>
        <span className="block text-sm text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

function quoteFromJob(projectName: string, estimate: MaterialEstimate): CustomerQuote {
  const cents = (id: string, label: string) => {
    const amount = estimate.lines.find((item) => item.id === id)?.amount;
    if (amount == null || amount === 0) return [];
    return [{ label, cents: Math.round(amount * 100) }];
  };
  return {
    projectName,
    lines: [
      ...(estimate.sell != null ? [{ label: "Cabinets", cents: Math.round(estimate.sell * 100) }] : []),
      ...cents("installation", "Installation"),
      ...cents("discount", "Discount"),
      ...cents("tax", "Sales tax"),
    ],
    totalCents: estimate.total == null ? null : Math.round(estimate.total * 100),
    notes: estimate.missing.map((item) => `PRICE NEEDED: ${item.what}`),
  };
}

function Notice({ notice }: { notice: Notice }) {
  return (
    <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
      <AlertDescription>{notice.text}</AlertDescription>
    </Alert>
  );
}
