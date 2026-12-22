import { hasBackend } from "./backend";
import { useEffect, useState } from "react";
import {
  SAMPLE_RATES,
  customerQuote,
  estimateJob,
  formatUsd,
  parseParts,
  synthParts,
  type CustomerQuote,
  type JobPart,
} from "@cabinet-studio/shop";
import type { Settings } from "@cabinet-studio/settings";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Presentation } from "./job/Presentation";
import { PortalHeader, SignOff } from "./job/SignOff";
import "./job/viewer.css";
import type { Scene } from "./job/design";
import type { AskRecord, DocNote, PictureJob, SentQuote } from "./book";
export function ImportScreen({
  count,
  onSave,
  onBack,
}: {
  count: number;
  onSave: (parts: JobPart[]) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState("part,length,width,qty\n");
  const [error, setError] = useState("");
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Import parts</h1>
        <p className="text-sm text-muted-foreground">
          {count === 0 ? "None yet." : `${count} parts.`} Paste a CSV.
        </p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = parseParts(text);
          if (parsed.errors.length > 0 || parsed.parts.length === 0) {
            setError(parsed.errors[0] ?? "Nothing was imported.");
            return;
          }
          setError("");
          onSave(parsed.parts);
        }}
      >
        <Field>
          <FieldLabel htmlFor="parts-csv">Parts CSV</FieldLabel>
          <textarea
            id="parts-csv"
            className="min-h-40 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Save parts</Button>
          <Button type="button" variant="outline" onClick={() => onSave(synthParts())}>
            Use the synthetic sample
          </Button>
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
        </div>
      </form>
    </div>
  );
}

export function EstimateScreen({
  parts,
  settings,
  sheetCount,
  cutLengthIn,
  onUseSheetPrice,
  sheetLocked,
  onQuote,
  onBack,
}: {
  parts: JobPart[];
  settings: Settings;
  sheetCount: number;
  cutLengthIn: number;
  onUseSheetPrice: () => void;
  sheetLocked: boolean;
  onQuote: (quote: CustomerQuote, boxes: number) => void;
  onBack: () => void;
}) {
  const [boxes, setBoxes] = useState("0");
  const [linearFt, setLinearFt] = useState("0");
  const [hours, setHours] = useState("0");
  const [buySheet, setBuySheet] = useState("");
  const [buyTyped, setBuyTyped] = useState("");
  const result = estimateJob({
    parts,
    sheetCount,
    cutLengthIn,
    sheetCostUsd: settings.stock.sheetCost,
    installation: settings.installation,
    boxes: Number(boxes) || 0,
    linearFt: Number(linearFt) || 0,
    hours: Number(hours) || 0,
    buyPerSheetUsd: buySheet === "" ? null : Number(buySheet),
    buyTypedUsd: buyTyped === "" ? null : Number(buyTyped),
  });
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Estimate</h1>
        <p className="text-sm text-muted-foreground">
          {parts.length} parts, {sheetCount} {sheetCount === 1 ? "sheet" : "sheets"}.
        </p>
      </div>
      <dl className="grid gap-3">
        <Money label="Make it" cents={result.makeSellCents} />
        <Money label="Buy the cutting" cents={result.buySellCents} />
        <div>
          <dt className="text-sm text-muted-foreground">Sell</dt>
          <dd className="text-lg font-semibold">{result.customerCents == null ? "PRICE NEEDED" : formatUsd(result.customerCents)}</dd>
          {result.cheaper === "buy" ? <p className="text-sm text-muted-foreground">Buying the cutting is cheaper.</p> : null}
          {result.cheaper === "make" && result.buySellCents != null ? (
            <p className="text-sm text-muted-foreground">Making it is cheaper.</p>
          ) : null}
        </div>
      </dl>
      {result.notes.map((note) => (
        <p key={note} className="text-sm text-muted-foreground">
          {note}
        </p>
      ))}
      {settings.stock.sheetCost == null && !sheetLocked ? (
        <Button type="button" variant="outline" className="self-start" onClick={onUseSheetPrice}>
          Use the sample White sheet ({formatUsd(Math.round(SAMPLE_RATES.whiteSheetUsd * 100))})
        </Button>
      ) : null}
      <FieldGroup>
        {settings.installation.enabled && settings.installation.method === "per_box" ? (
          <Field>
            <FieldLabel htmlFor="boxes">Boxes to install</FieldLabel>
            <Input id="boxes" inputMode="numeric" value={boxes} onChange={(event) => setBoxes(event.target.value)} />
          </Field>
        ) : null}
        {settings.installation.enabled && settings.installation.method === "per_linear_ft" ? (
          <Field>
            <FieldLabel htmlFor="feet">Linear feet of cabinet run</FieldLabel>
            <Input id="feet" inputMode="decimal" value={linearFt} onChange={(event) => setLinearFt(event.target.value)} />
          </Field>
        ) : null}
        {settings.installation.enabled && settings.installation.method === "per_hour" ? (
          <Field>
            <FieldLabel htmlFor="hours">Hours on site</FieldLabel>
            <Input id="hours" inputMode="decimal" value={hours} onChange={(event) => setHours(event.target.value)} />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="buy-sheet">Cutting, $ per sheet</FieldLabel>
          <Input id="buy-sheet" inputMode="decimal" value={buySheet} onChange={(event) => setBuySheet(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="buy-typed">Cutting, one price ($)</FieldLabel>
          <Input id="buy-typed" inputMode="decimal" value={buyTyped} onChange={(event) => setBuyTyped(event.target.value)} />
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={result.customerCents == null}
          onClick={() => onQuote(customerQuote("quote", result), Number(boxes) || 0)}
        >
          Continue to the quote
        </Button>
        <Button type="button" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
}

function Money({ label, cents }: { label: string; cents: number | null }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium">{cents == null ? "Not set" : formatUsd(cents)}</dd>
    </div>
  );
}

export function QuoteScreen({
  projectName,
  quote,
  link,
  onSend,
  onBack,
}: {
  projectName: string;
  quote: CustomerQuote | null;
  link: string;
  onSend: () => void;
  onBack: () => void;
}) {
  const named = quote ? { ...quote, projectName } : null;
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Quote</h1>
        <p className="text-sm text-muted-foreground">The customer sees sell prices only.</p>
      </div>
      {named ? <QuoteLines quote={named} /> : <p className="text-sm text-muted-foreground">Open the estimate first.</p>}
      {link ? (
        <p className="text-sm">
          Customer link{" "}
          <a className="underline" href={link}>
            {link}
          </a>
        </p>
      ) : (
        <Button type="button" disabled={!named || named.totalCents == null} onClick={onSend}>
          Send quote
        </Button>
      )}
      <Button type="button" variant="ghost" className="self-start" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

export function QuoteLines({ quote }: { quote: CustomerQuote }) {
  return (
    <dl className="grid gap-2">
      {quote.lines.map((line) => (
        <div key={line.label} className="flex items-baseline justify-between gap-4">
          <dt>{line.label}</dt>
          <dd className="font-medium tabular-nums">{formatUsd(line.cents)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t pt-2">
        <dt className="font-medium">Total</dt>
        <dd className="text-lg font-semibold tabular-nums">{quote.totalCents == null ? "PRICE NEEDED" : formatUsd(quote.totalCents)}</dd>
      </div>
      {quote.notes?.filter(note => /^(Deposit \(\d+(?:\.\d+)?%\): |Lead time: )/.test(note)).map(note =>
        <div key={note} className="text-sm text-mute"><dt className="sr-only">Quote terms</dt><dd>{note}</dd></div>)}
    </dl>
  );
}

const KIND_NAME: Record<DocNote["kind"], string> = { plan: "Plan", render: "Picture", price: "Price" };

function isFiled(job: PictureJob): boolean {
  return Boolean(job.title || job.image || job.href);
}

/** One row per status. Repeated picture jobs were a stack of the same sentence. */
function pictureSummary(pictures: PictureJob[]): Array<{ key: string; title: string; detail: string }> {
  const queued = pictures.filter((job) => !isFiled(job));
  const waiting = queued.filter((job) => job.status !== "done").length;
  const ready = queued.length - waiting;
  const rows: Array<{ key: string; title: string; detail: string }> = [];
  if (waiting) rows.push({ key: "waiting", title: "Waiting", detail: waiting === 1 ? "1 picture" : `${waiting} pictures` });
  if (ready) rows.push({ key: "ready", title: "Preview", detail: ready === 1 ? "Ready" : `${ready} ready` });
  return rows;
}

export async function imagePreview(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  try {
    for (const bound of [1600, 1200, 900, 600]) {
      const scale = Math.min(1, bound / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.65, 0.5]) {
        const image = canvas.toDataURL("image/jpeg", quality);
        if (image.startsWith("data:image/jpeg;base64,") && image.length <= 400000) return image;
      }
    }
    throw new Error("Could not make a preview under 300 KB. Choose a smaller image.");
  } finally {
    bitmap.close();
  }
}

export function DesignScreen({
  documents,
  pictures,
  onAdd,
  onQueue,

  onBack,
}: {
  documents: DocNote[];
  pictures: PictureJob[];
  onAdd: (kind: DocNote["kind"], title: string, image?:string) => void;
  onQueue: () => void;

  onBack?: () => void;
}) {
  const filed = pictures.filter(isFiled);
  const [error,setError] = useState("");
  const picturesShown = pictureSummary(pictures);
  const empty = documents.length === 0 && filed.length === 0 && picturesShown.length === 0;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Design</h1>
      {empty ? (
        <p className="text-sm text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-3">
          {documents.map((note) => (
            <FileCard key={note.id} title={note.title} detail={KIND_NAME[note.kind]} image={note.image} href={note.href} />
          ))}
          {filed.map((job) => (
            <FileCard key={job.id} title={job.title || job.picture} detail={job.image ? "Picture" : ""} image={job.image} href={job.href} />
          ))}
          {picturesShown.map((row) => (
            <li key={row.key} className="row-button">
              <span className="font-medium">{row.title}</span>
              <span className="text-sm text-muted-foreground">{row.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <form className="studio-form studio-panel" onSubmit={async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        const data=new FormData(form);
        const file=data.get("image") as File;
        const kind=data.get("kind")==="plan" ? "plan" : "render";
        const title=String(data.get("title")).trim() || file.name;
        setError("");
        try {
          if (!file.size || file.size>20000000 || !["image/png","image/jpeg","image/webp"].includes(file.type))
            throw new Error("Choose a PNG, JPEG or WebP under 20 MB.");
          const image = await imagePreview(file);
          onAdd(kind,title,image); form.reset();
        } catch(e) {setError(e instanceof Error ? e.message : "The image could not be opened.");}
      }}>
        <h3 className="font-semibold">Add a render or floor plan</h3>
        <label>Image<input type="file" name="image" required accept="image/png,image/jpeg,image/webp"/></label>
        <label>Caption<input name="title" placeholder="Uses the file name if blank"/></label>
        <label>Type<select name="kind"><option value="render">Render</option><option value="plan">Floor plan</option></select></label>
        <p className="text-sm text-mute">Saves a compressed preview. Keep the original in Cabinet Studio Desktop.</p>
        {error && <p role="alert">{error}</p>}
        <Button type="submit">Save image</Button>
      </form>
      <div className="flex flex-wrap items-start gap-2">
        <Button type="button" onClick={onQueue}>
          {hasBackend() ? "Request a render" : "New picture"}
        </Button>
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-mute">{hasBackend() ? "Assign a render to a workstation or upload a preview from your own design tool." : "New picture adds a request in this browser. Upload a render to complete a request."}</p>
    </div>
  );
}

export function AskScreen({
  asks,
  onPropose,
  onDecide,
  onBack,
}: {
  asks: AskRecord[];
  onPropose: (action: AskRecord["action"], detail: string) => void;
  onDecide: (id: string, approved: boolean) => void;
  onBack: () => void;
}) {
  const pending = asks.filter((ask) => ask.status === "pending");
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Ask</h1>
      <div className="flex flex-col gap-2">
        <Button type="button" variant="outline" onClick={() => onPropose("import", "Replace parts with the synthetic sample")}>
          Import the sample
        </Button>
        <Button type="button" variant="outline" onClick={() => onPropose("optimize", "Optimize this job")}>
          Optimize
        </Button>
        <Button type="button" variant="outline" onClick={() => onPropose("explain-price", "Explain the sell price")}>
          Explain the price
        </Button>
        <Button type="button" variant="outline" onClick={() => onPropose("start-render", "Queue a preview picture")}>
          Start a picture
        </Button>
      </div>
      {pending.length === 0 ? (
        <p className="text-sm text-muted-foreground">None waiting.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {pending.map((ask) => (
            <li key={ask.id} className="flex flex-col gap-2 rounded-lg border p-3">
              <p>{ask.detail}</p>
              <div className="flex gap-2">
                <Button type="button" onClick={() => onDecide(ask.id, true)}>
                  Approve
                </Button>
                <Button type="button" variant="outline" onClick={() => onDecide(ask.id, false)}>
                  Decline
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="ghost" className="self-start" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

export function MembersScreen({
  members,
  onBack,
}: {
  members: Array<{ userId: string; role: string }>;
  onBack?: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">People</h1>
      <ul className="flex flex-col gap-2">
        {members.map((member) => (
          <li key={member.userId} className="row-button">
            <span className="font-medium">{member.role === "owner" ? "Owner" : "Member"}</span>
            <span className="text-sm text-muted-foreground">{member.userId}</span>
          </li>
        ))}
      </ul>
      {onBack ? (
        <Button type="button" variant="ghost" className="self-start" onClick={onBack}>
          Back
        </Button>
      ) : null}
    </div>
  );
}

function FileCard({ title, detail, image, href }: { title: string; detail: string; image?: string; href?: string }) {
  const inner = (
    <>
      {image ? <img src={image} alt="" className="aspect-[16/10] w-full object-cover" /> : null}
      <p className="p-3 font-medium">{title}</p>
      {detail ? <p className="px-3 pb-3 text-sm text-muted-foreground">{detail}</p> : null}
    </>
  );
  const frame = "block overflow-hidden rounded-card border border-edge bg-panel";
  return (
    <li>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className={`${frame} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2`}>
          {inner}
        </a>
      ) : (
        <article className={frame}>{inner}</article>
      )}
    </li>
  );
}

export function FilesPanel({ documents, pictures }: { documents: DocNote[]; pictures: PictureJob[] }) {
  const filed = pictures.filter(isFiled);
  if (documents.length === 0 && filed.length === 0 && pictureSummary(pictures).length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Files</h2>
        <p className="text-sm text-muted-foreground">None yet.</p>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-3">
      {documents.map((note) => (
        <FileCard key={note.id} title={note.title} detail={KIND_NAME[note.kind]} image={note.image} href={note.href} />
      ))}
      {filed.map((job) => (
        <FileCard key={job.id} title={job.title || job.picture} detail={job.image ? "Picture" : ""} image={job.image} href={job.href} />
      ))}
      {pictureSummary(pictures).map((row) => (
        <li key={row.key} className="overflow-hidden rounded-card border border-edge bg-panel">
          <div className="grid aspect-[16/10] place-items-center bg-ply text-sm font-semibold">{row.title}</div>
          <p className="p-3 font-medium">{row.detail}</p>
        </li>
      ))}
    </ul>
  );
}

export function CustomerPage({ token, remote }: { token: string; remote: boolean }) {
  const [quote, setQuote] = useState<CustomerQuote | null>(null);
  const [documents, setDocuments] = useState<SentQuote["documents"]>([]);
  const [scene,setScene]=useState<Scene>();
  const [status, setStatus] = useState("");
  const [signer, setSigner] = useState("");
  const [error, setError] = useState("");
  const [answerError, setAnswerError] = useState("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancel = false;
    async function load() {
      if (remote) {
        const { readCustomerQuote } = await import("./job-api");
        const row = await readCustomerQuote(token);
        if (cancel) return;
        if (!row) {
          setMissing(true);
          return;
        }
        setScene(row.snapshot.scene);
        setQuote(row.snapshot.quote);
        setDocuments(row.snapshot.documents ?? []);
        setStatus(row.status);
        setSigner(row.signer ?? "");
        return;
      }
      const { quoteByToken } = await import("./book");
      const row = quoteByToken(token);
      if (cancel) return;
      if (!row) {
        setMissing(true);
        return;
      }
      setScene(row.scene);
      setQuote(row.quote);
      setDocuments(row.documents);
      setStatus(row.status);
      setSigner(row.signer);
    }
    load().catch((reason: unknown) => {
      if (!cancel) setError(reason instanceof Error ? reason.message : "That quote could not be opened.");
    });
    return () => {
      cancel = true;
    };
  }, [remote, token]);

  async function answer(decision: "accepted" | "declined") {
    setAnswerError("");
    if (decision === "accepted" && signer.trim() === "") {
      setAnswerError("Enter your name to accept.");
      return;
    }
    setBusy(true);
    try {
      if (remote) {
        const { respondCustomerQuote } = await import("./job-api");
        const result=await respondCustomerQuote(token, decision, signer.trim());
        if (!result) throw new Error("This quote is unavailable.");
        setStatus(result.status); setSigner(result.signer); return;
      } else {
        const { saveQuoteResponse } = await import("./book");
        saveQuoteResponse(token, decision, signer.trim());
      }
      setStatus(decision);
    } catch (reason) {
      setAnswerError(reason instanceof Error ? reason.message : "That answer was not saved.");
    } finally {
      setBusy(false);
    }
  }

  const shown = documents.filter((note) => note.image);
  // The checklist names only what this quote link actually contains.
  const items = [
    ...(scene ? ["The layout and dimensions look right", "The materials and finishes look right"] : []),
    ...(shown.length ? [shown.length === 1 ? "I have looked at the image" : `I have looked at all ${shown.length} images`] : []),
    ...(quote ? ["I have read the quote lines and total"] : []),
  ];
  return (
    <main className="vw-page mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-5 p-5">
      <PortalHeader subtitle="Client sign-off" status={status || undefined} />
      <h1 className="text-2xl font-semibold tracking-tight">{quote?.projectName || "Quote"}</h1>
      {missing ? <p>This link does not match a quote.</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className={scene || documents.length ? "vw-columns" : "mx-auto w-full max-w-xl"}>
        <div className="vw-main">
          {scene && <Presentation scene={scene}/>}
          {documents.length > 0 ? (
            <ul className="vw-gallery">
              {documents.map((note) => (
                <li key={note.title} className="list-none">
                  {note.image && <img src={note.image} alt={note.title} className="w-full rounded-card"/>}
                  <p className="pt-1 text-sm">
                    {note.title} <span className="text-muted-foreground">({note.kind})</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <aside className="vw-aside" aria-label="Quote and decision">
          {quote ? (
            <section className="vw-card space-y-2">
              <h2 className="text-lg font-semibold">Quote</h2>
              <QuoteLines quote={quote} />
            </section>
          ) : null}
          {quote ? (
            <SignOff
              items={items}
              open={status === "sent" && quote.totalCents != null}
              status={status}
              signer={signer}
              onSigner={setSigner}
              onAccept={() => void answer("accepted")}
              onDecline={() => void answer("declined")}
              busy={busy}
              error={answerError}
            />
          ) : null}
        </aside>
      </div>
    </main>
  );
}
