import type { RunDesign, Scene } from "./job/design";
import type { Material } from "@cabinet-studio/settings";
import type { CustomerQuote, JobPart, Proposal, SheetNote } from "@cabinet-studio/shop";

export interface DocNote {
  id: string;
  projectId: string;
  kind: "plan" | "render" | "price";
  title: string;
  image?: string;
  href?: string;
}

export interface PictureJob {
  id: string;
  projectId: string;
  status: "queued" | "done";
  picture: string;
  title?: string;
  image?: string;
  href?: string;
}

export interface SentQuote {
  token: string;
  projectId: string;
  projectName: string;
  status: "sent" | "accepted" | "declined";
  quote: CustomerQuote;
  documents: Array<{ kind: string; title: string; image?: string; href?: string }>;
  scene?: Scene;
  signer: string;
}

export interface AskRecord extends Proposal {
  id: string;
  projectId: string;
}

export interface PieceNote {
  sourceFile?: string;
  section: string;
  materialId?: string;
  colorId?: string;
  /** Cams on one of this piece. Absent means the cam rule in settings decides; 0 means none. */
  cams?: number;
  /** Its place in the calculator sheets, once it was typed or edited there. */
  sheet?: SheetNote;
}

export interface HardwareLine {
  id: string;
  label: string;
  qty: number;
  unitPrice: number | null;
}

export interface CustomSheet {
  lengthIn: number;
  widthIn: number;
  trimIn: number;
  cost: number | null;
}

/** Customer step and per-piece choices. Stored with the job, beside the part list. */
/** A published, encrypted cut plan kept with a project, such as one laid out in another optimizer. */
export interface SavedGuide {
  /** Set by the trusted importer only when the workbook was restored as editable rows. */
  materialKey?: string;
  /** The plan this one replaced. Its ticks still apply, except on the sheets (from 1) laid out again. */
  progressId?: string;
  recut?: number[];
  id: string;
  key: string;
  sheets: number;
  panels: number;
  cuts: number;
  stock: string;
}

export interface JobDetails {
  site?: import("./job/installation").Installation;
  joistReference?: string;
  /** A workbook layout can be reused only after verification against every current piece. */
  savedGuide?: SavedGuide;
  /** Measured stock and prices for this job only. */
  projectMaterials?: Material[];
  run?: RunDesign;
  generated?: boolean;
  installationQty?: number;
  prices?: Record<string, number>;
  quoteName: string;
  leadTime?: string;
  phone: string;
  address: string;
  boxMaterialId: string;
  boxColorId: string;
  frontsSame: boolean;
  frontMaterialId: string;
  frontColorId: string;
  pieces: Record<string, PieceNote>;
  hardware: HardwareLine[];
  /** Group key -> sheet id the user picked. Absent means the optimizer chooses. */
  sheetPick: Record<string, string>;
  customSheets: Record<string, CustomSheet>;
  /** Group key -> whether this job's sheets have a grain. Absent means what the material says. */
  grain?: Record<string, boolean>;
}

export interface JobBook {
  /** Hosted revisions read alongside job details when opening this shop. */
  siteRevisions?: Record<string, number>;
  parts: Record<string, JobPart[]>;
  documents: DocNote[];
  pictures: PictureJob[];
  quotes: Array<SentQuote | Pick<SentQuote, "token" | "projectId" | "status">>;
  asks: AskRecord[];
  /** Shop materials catalog. Empty until the browser has saved one. */
  materials: Material[];
  details: Record<string, JobDetails>;
  /** Cabinet Vision material name -> catalog material and color. */
  materialMap: Record<string, { materialId: string; colorId: string }>;
}

const KEY = "cabinet-studio-jobs-v1";

export function emptyDetails(): JobDetails {
  return {
    quoteName: "",
    phone: "",
    address: "",
    boxMaterialId: "",
    boxColorId: "",
    frontsSame: true,
    frontMaterialId: "",
    frontColorId: "",
    pieces: {},
    hardware: [],
    sheetPick: {},
    customSheets: {},
  };
}

export function emptyBook(): JobBook {
  return { parts: {}, documents: [], pictures: [], quotes: [], asks: [], materials: [], details: {}, materialMap: {} };
}

export function loadBook(): JobBook {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyBook();
    const parsed = JSON.parse(raw) as JobBook;
    return {
      parts: parsed.parts ?? {},
      documents: parsed.documents ?? [],
      pictures: parsed.pictures ?? [],
      quotes: parsed.quotes ?? [],
      asks: parsed.asks ?? [],
      materials: parsed.materials ?? [],
      details: parsed.details ?? {},
      materialMap: parsed.materialMap ?? {},
    };
  } catch {
    return emptyBook();
  }
}

export function saveBook(book: JobBook) {
  localStorage.setItem(KEY, JSON.stringify(book));
}

export function quoteByToken(token: string): SentQuote | null {
  return loadBook().quotes.find((quote): quote is SentQuote => quote.token === token && "quote" in quote) ?? null;
}

export function saveQuoteResponse(token: string, status: "accepted" | "declined", signer: string) {
  const book = loadBook();
  book.quotes = book.quotes.map((quote) =>
    quote.token === token && quote.status === "sent" ? { ...quote, status, signer } : quote,
  );
  saveBook(book);
}
