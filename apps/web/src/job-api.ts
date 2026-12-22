import type { CustomerQuote, JobPart } from "@cabinet-studio/shop";
import type { SiteWrite } from "./shop-saves";
import { getBackend } from "./backend";
import {
  emptyBook,
  type AskRecord,
  type DocNote,
  type JobBook,
  type JobDetails,
  type PictureJob,
  type SentQuote,
} from "./book";

type Db = NonNullable<ReturnType<typeof getBackend>>;

function client(): Db {
  const backend = getBackend();
  if (!backend) throw new Error("This build has no shop database.");
  return backend;
}

function fail(fallback: string): never {
  throw new Error(fallback);
}

// A partial list would silently delete the remaining parts on the next save.
async function loadParts(backend:Db,bid:number) {
  const rows:Record<string,unknown>[]=[];
  let after=0;
  while (true) {
    const {data,error}=await backend.from("parts").select("id,piece_key,project_id,label,length_in,width_in,qty,grain,band_long,band_short")
      .eq("business_id",bid).gt("id",after).order("id").limit(500);
    if(error || !data) fail("Parts could not be loaded.");
    if(!data.length) return rows;
    rows.push(...data);
    after=Number(data.at(-1)!.id);
  }
}

export async function loadRemoteBook(businessId: string): Promise<JobBook> {
  const bid = Number(businessId);
  const backend = client();
  const [parts, documents, pictures, quotes, asks, projects, shops] = await Promise.all([
    loadParts(backend,bid),
    backend.from("documents").select("id,project_id,kind,title").eq("business_id", bid).order("id"),
    backend.from("picture_jobs").select("id,project_id,status,picture").eq("business_id", bid),
    backend.from("quotes").select("token,project_id,status").eq("business_id", bid).order("id"),
    backend.from("approvals").select("id,project_id,action,detail,status").eq("business_id", bid),
    backend.from("projects").select("id,job_details,site_revision").eq("business_id",bid),
    backend.from("businesses").select("catalog").eq("id",bid),
  ]);
  if (projects.error || shops.error) fail("Project settings could not be loaded.");
  const catalog = (shops.data?.[0] as {catalog?:Pick<JobBook,"materials"|"materialMap">})?.catalog;
  if (documents.error) fail("Documents could not be loaded.");
  if (pictures.error) fail("Picture jobs could not be loaded.");
  if (quotes.error) fail("Quotes could not be loaded.");
  if (asks.error) fail("Approvals could not be loaded.");
  // Request just the newest render per project, under the same shop and document access rules.
  const latest = new Map<number, number>();
  for (const doc of documents.data ?? []) {
    if (doc.kind === "render") latest.set(Number(doc.project_id), Number(doc.id));
  }
  const covers = new Map<number, string>();
  const ids = [...latest.values()];
  for (let i = 0; i < ids.length; i += 25) {
    const { data } = await backend.from("documents").select("id,image")
      .eq("business_id", bid).eq("kind", "render").in("id", ids.slice(i, i + 25));
    for (const doc of data ?? []) if (typeof doc.image === "string") covers.set(Number(doc.id), doc.image);
  }
  const grouped: JobBook["parts"] = {};
  for (const row of parts) {
    const projectId = String(row.project_id);
    const part: JobPart = {
      id: String(row.piece_key ?? ("legacy-"+row.id)),
      label: String(row.label),
      lengthIn: Number(row.length_in),
      widthIn: Number(row.width_in),
      qty: Number(row.qty),
      grain: Boolean(row.grain),
      bandLong: Number(row.band_long),
      bandShort: Number(row.band_short),
    };
    (grouped[projectId] ??= []).push(part);
  }
  return {
    materials: catalog?.materials ?? [],
    siteRevisions: Object.fromEntries((projects.data ?? []).map(row => [String(row.id), Number(row.site_revision ?? 0)])),
    details: Object.fromEntries(((projects.data ?? []) as Array<{id:number;job_details:JobDetails|null}>)
      .filter(row=>row.job_details).map(row=>[String(row.id),row.job_details!])),
    materialMap: catalog?.materialMap ?? {},
    parts: grouped,
    documents: ((documents.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      kind: row.kind as DocNote["kind"],
      image: covers.get(Number(row.id)),
      title: String(row.title),
    })),
    pictures: ((pictures.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      status: row.status as PictureJob["status"],
      picture: String(row.picture ?? ""),
    })),
    quotes: ((quotes.data ?? []) as Array<Record<string, unknown>>).map(row => ({
      projectId: String(row.project_id),
      token: String(row.token),
      status: row.status as SentQuote["status"],
    })),
    asks: ((asks.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      action: row.action as AskRecord["action"],
      detail: String(row.detail),
      status: row.status as AskRecord["status"],
    })),
  };
}

// Quote snapshots are fetched by token. Load the remaining images for the open project.
export async function projectImages(shopId: string, projectId: string) {
  const { data, error } = await client().from("documents").select("id,kind,title,image")
    .eq("business_id", Number(shopId)).eq("project_id", Number(projectId)).not("image", "is", null);
  if (error) fail("Project images could not be loaded. Reopen this project to retry.");
  return (data ?? []).map((row):DocNote=>({
    id:String(row.id), projectId, kind:row.kind as DocNote["kind"], title:String(row.title),image:String(row.image)
  }));
}

export async function replaceParts(businessId: string, projectId: string, parts: JobPart[] | null, details: JobDetails | undefined, write: SiteWrite) {
  const {data,error}=await client().rpc("save_cabinet_parts",{
    bid:Number(businessId),pid:Number(projectId),pieces:parts,choices:details ?? null,
    expected_revision:write.revision,write_id:write.id,prior_writes:write.prior,
  });
  if (error?.code === "P4092") fail("Check all installation steps and resolve open notes before marking the job complete.");
  if (error?.code === "P4091") fail("Installation changed in another session. Copy your unsaved edits, reload the project and reconcile them with the saved checklist.");
  if (error?.code === "23505") fail("Two pieces have the same ID. Remove the duplicate before retrying.");
  if (error || data == null || !Number.isSafeInteger(Number(data))) fail("The cabinet project could not be saved. Check your connection and shop access.");
  return Number(data);
}

export async function saveCatalog(shopId:string,book:JobBook) {
  const {data,error}=await client().from("businesses").update({catalog:{materials:book.materials,materialMap:book.materialMap}})
    .eq("id",Number(shopId)).select("id");
  if(error || !data?.length) fail("The catalog was not saved. Check shop owner permissions.");
}

export async function addDocument(businessId: string, note: DocNote) {
  const { data, error } = await client()
    .from("documents")
    .insert({
      business_id: Number(businessId),
      project_id: Number(note.projectId),
      kind: note.kind,
      title: note.title,
      image: note.image ?? null,
    })
    .select("id");
  if (error || !data?.[0]) fail("The document could not be saved.");
  return String((data[0] as { id: number }).id);
}

export async function finishPicture(id: string, picture: string) {
  const { error } = await client().from("picture_jobs").update({ status: "done", picture }).eq("id", Number(id));
  if (error) fail("The picture job could not be finished.");
}

export async function addAsk(businessId: string, ask: AskRecord) {
  const { data, error } = await client()
    .from("approvals")
    .insert({
      business_id: Number(businessId),
      project_id: Number(ask.projectId),
      action: ask.action,
      detail: ask.detail,
      status: ask.status,
    })
    .select("id");
  if (error || !data?.[0]) fail("The approval could not be saved.");
  return String((data[0] as { id: number }).id);
}

export async function updateAsk(id: string, status: AskRecord["status"]) {
  const { error } = await client().from("approvals").update({ status }).eq("id", Number(id));
  if (error) fail("The approval could not be updated.");
}

export async function readCustomerQuote(token: string) {
  const { data, error } = await client().rpc("customer_quote", { tok: token });
  if (error) fail("That quote could not be opened.");
  return data as { status: string; signer: string; snapshot: { quote: CustomerQuote; scene?:SentQuote["scene"]; documents: SentQuote["documents"] } } | null;
}

export async function respondCustomerQuote(token: string, decision: "accepted" | "declined", signer: string) {
  const { data, error } = await client().rpc("respond_quote", { tok: token, decision, signer });
  if (error) fail("That answer was not saved.");
  return data as {status:string;signer:string} | null;
}

export function blankBook(): JobBook {
  return emptyBook();
}
