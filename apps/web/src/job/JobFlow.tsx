import { ManageAccess, PublishButton } from "../access/ManageAccess";
import { Install } from "./Install";
import type { useWorkbook } from "../cutting/useWorkbook";
import { Work } from "../Work";
import { useMemo, useRef, useState, useEffect, type ReactNode } from "react";
import { ShareView } from "./ShareView";
import type { Start } from "../Projects";
import { Designer } from "./Designer";
import { Presentation, sceneFor } from "./Presentation";
import type { Material, Settings, SettingPath } from "@cabinet-studio/settings";
import { checkCommand, type JobPart } from "@cabinet-studio/shop";
import {
  BoxIcon,
  ListChecksIcon,
  GridIcon,
  ChevronDownIcon,
  CuboidIcon,
  DollarSignIcon,
  ImageIcon,
  SendIcon,
  UserIcon,
} from "../lib/icons";
import { emptyDetails, type DocNote, type JobDetails } from "../book";
import { JoistHandoff } from "./JoistHandoff";
import { TotalBar } from "../ui/TotalBar";
import { CustomerStep } from "./CustomerStep";
import { CutStep } from "./CutStep";
import { usd } from "./money";
import { PiecesStep } from "./PiecesStep";
import { CAMS_LABEL } from "./cams";
import { PriceStep } from "./PriceStep";
import { runJob } from "./run-job";
import { SendStep } from "./SendStep";

const STEPS = [
  { id: "design", label: "Design", icon: CuboidIcon },
  { id: "pieces", label: "Pieces", icon: BoxIcon },
  { id: "cut", label: "Cut list", icon: GridIcon },
  { id: "price", label: "Cost & Joist", icon: DollarSignIcon },
] as const;

const TOOLS = [
  { id: "customer", label: "Project details", icon: UserIcon },
  { id: "files", label: "Files", icon: ImageIcon },
  { id: "tasks", label: "Tasks", icon: ListChecksIcon },
  { id: "send", label: "Client quote", icon: SendIcon },
] as const;

export type ProjectSurface = (typeof STEPS)[number]["id"] | (typeof TOOLS)[number]["id"] | "designer" | "install";

interface JobFlowProps {
  projects: Array<{ id: string; name: string; client?: string }>;
  onSwitch: (id: string) => void;
  workbook?: ReturnType<typeof useWorkbook>;
  start: Start | null;
  remote: boolean;
  siteSaved: boolean;
  locked: (path: SettingPath) => boolean;
  change: (path: SettingPath, value: unknown) => void;
  projectId: string;
  projectName: string;
  clientName: string;
  settings: Settings;
  kerfSource: string;
  parts: JobPart[];
  details: JobDetails | undefined;
  materials: Material[];
  materialMap: Record<string, { materialId: string; colorId: string }>;
  quoteLink: string;
  onParts: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
  onMap: (map: Record<string, { materialId: string; colorId: string }>) => void;
  documents: DocNote[];
  sending: boolean;
  onSend: (ids: string[]) => void;
  onAsk: () => void;
  onUnits: (units: Settings["units"]) => void;
  onProjects: () => void;
  expert: boolean;
  surface: ProjectSurface;
  onSurface: (surface: ProjectSurface) => void;
  renderRequest: boolean;
  focusDiscussion: string;
  onPreview: (doc: DocNote) => void;
  design: ReactNode;
  files: ReactNode;
}

function ready(details: JobDetails | undefined, materials: Material[]): JobDetails {
  const base = details ?? emptyDetails();
  const first = materials[0];
  if (!first || base.boxMaterialId) return base;
  const color = first.colors[0]?.id ?? "";
  return { ...base, boxMaterialId: first.id, boxColorId: color, frontMaterialId: first.id, frontColorId: color };
}

export function JobFlow(props: JobFlowProps) {
  const [canShare, setCanShare] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [shared, setShared] = useState<string[]>([]);
  const { surface: step, onSurface: setStep } = props;
  const tools = useRef<HTMLDivElement>(null);
  const [importing, setImporting] = useState(props.start === "import");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  const details = useMemo(() => ready(props.details, props.materials), [props.details, props.materials]);
  const run = useMemo(
    () => runJob(props.parts, details, props.materials, props.settings, props.workbook?.plan),
    [props.parts, details, props.materials, props.settings, props.workbook?.plan],
  );
  const scene = useMemo(
    () => (run.layoutChanged ? undefined : sceneFor(details, props.materials)),
    [details, props.materials, run.layoutChanged],
  );
  const files = [...new Set(props.parts.map((p) => details.pieces[p.id]?.sourceFile).filter(Boolean))];
  const saved = props.workbook?.state === "ready" ? details.savedGuide : undefined;
  const pending = props.workbook?.state === "loading" || props.workbook?.state === "error";
  const pieceCount = props.parts.reduce((n, p) => n + p.qty, 0);
  const sheetCount = run.groups.reduce((n, g) => n + g.sheetCount, 0);
  const index = STEPS.findIndex((item) => item.id === (step === "designer" ? "design" : step));
  const total = run.estimate.total;
  const shown = total ?? run.estimate.partialTotal;
  return (
    <>
      <div className="job-workspace ss-ui mx-auto flex w-full max-w-5xl flex-col gap-5 py-4 pb-28">
        <header className="job-heading">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-sm text-mute">
              <button className="font-medium text-saw-ink hover:underline" onClick={props.onProjects}>
                Projects
              </button>
              {props.clientName !== props.projectName && (
                <>
                  {" / "}
                  {props.clientName}
                </>
              )}
            </p>
            <div className="flex min-w-0 items-center gap-2">
              <div className="project-picker">
                <span aria-hidden="true">
                  Switch <ChevronDownIcon className="size-4" />
                </span>
                <select
                  aria-label="Select active project"
                  className="project-switch"
                  value={props.projectId}
                  onChange={(event) => props.onSwitch(event.target.value)}
                >
                  {props.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.client && p.client !== p.name ? " · " + p.client : ""}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="job-more"
                popoverTarget="project-tools"
                onClick={(event) => {
                  // The menu opens in the top layer: pin it under this button before it shows.
                  const box = event.currentTarget.getBoundingClientRect();
                  const menu = tools.current;
                  if (!menu) return;
                  menu.style.top = `${box.bottom + 6}px`;
                  menu.style.right = `${Math.max(8, window.innerWidth - box.right)}px`;
                }}
              >
                More <ChevronDownIcon className="size-4" />
              </button>
            </div>
            <div className="studio-menu" popover="auto" ref={tools} id="project-tools">
              {TOOLS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => {
                    tools.current?.hidePopover();
                    setStep(id);
                  }}
                >
                  <Icon className="size-4" /> {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h1 className="text-3xl font-semibold">{props.projectName}</h1>
            <span className="text-sm text-mute">
              {pieceCount} piece{pieceCount === 1 ? "" : "s"}{!pending && <> · {sheetCount} sheet{sheetCount === 1 ? "" : "s"}</>}
            </span>
          </div>
          {props.remote && (
            <div>
              <ManageAccess
                pid={props.projectId}
                name={props.projectName}
                onPermission={setCanShare}
                focusDiscussion={props.focusDiscussion}
              />
            </div>
          )}
          <div className="job-tabs" role="tablist" aria-label="Project">
            {STEPS.map(({ id, label, icon: Icon }, i) => (
              <button key={id} role="tab" aria-selected={index === i} onClick={() => setStep(id)}>
                <Icon aria-hidden /> {label}
              </button>
            ))}
          </div>
        </header>
        {run.layoutChanged && step !== "designer" && (
          <div role="alert" className="studio-panel space-y-3">
            <p>
              These pieces no longer match the layout. Regenerate the cabinet run or keep your edits and remove the
              drawing. Existing shared links keep their saved version.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                className="studio-action"
                onClick={() => {
                  setStep("designer");
                }}
              >
                Review layout
              </button>
              <button
                className="studio-action"
                onClick={() => props.onDetails({ ...details, run: undefined, generated: false })}
              >
                Keep pieces only
              </button>
            </div>
          </div>
        )}
        {files.length > 0 && (step === "design" || step === "cut") && (
          <p className="flex items-center gap-2 text-sm text-mute [overflow-wrap:anywhere]">
            <GridIcon className="size-4 shrink-0" /> Imported from {files.join(", ")}
          </p>
        )}
        {step === "design" ? (
          <>
            {scene && <Presentation scene={scene} desktop />}
            {!pending && (run.groups.length > 0 || details.hardware.length > 0 || run.cams > 0) && (
              <details className="studio-panel">
                <summary>
                  Materials &amp; hardware · {sheetCount} sheets{total != null && " · " + usd.format(total)}
                </summary>
                {run.groups.map((group) => (
                  <p key={group.key} className="flex justify-between border-t border-line py-2">
                    {group.label}
                    <strong>{group.sheetCount} sheets</strong>
                  </p>
                ))}
                {details.hardware.map((h) => (
                  <p key={h.id} className="flex justify-between border-t border-line py-2">
                    {h.label}
                    <strong>× {h.qty}</strong>
                  </p>
                ))}
                {run.cams > 0 && (
                  <p className="flex justify-between border-t border-line py-2">
                    {CAMS_LABEL}
                    <strong>× {run.cams}</strong>
                  </p>
                )}
                <button className="studio-action mt-2" onClick={() => setStep("price")}>
                  Review cost
                </button>
              </details>
            )}
            <button
              className="self-start font-semibold underline underline-offset-4"
              onClick={() => {
                setStep("designer");
              }}
            >
              {scene ? "Edit cabinet layout" : "Create a floor plan and walkthrough"}
            </button>
            {props.design}
            {props.remote ? (
              (canShare && scene) || props.documents.length > 0 ? (
                <section className="studio-panel space-y-3">
                  <h2 className="text-lg font-semibold">
                    {canShare ? "Share with a client or installer" : "Project images"}
                  </h2>
                  {canShare && scene && (
                    <p>The floor plan and walkthrough will be included. Select any images to show with them.</p>
                  )}
                  {props.documents.map((doc) => (
                    <label key={doc.id} className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        hidden={!canShare}
                        disabled={!canShare}
                        checked={images.includes(doc.id)}
                        onChange={(e) =>
                          setImages(e.target.checked ? [...images, doc.id] : images.filter((id) => id !== doc.id))
                        }
                      />
                      <img className="size-14 rounded-lg object-cover" alt="" src={doc.image} />
                      {doc.title}
                    </label>
                  ))}
                  {canShare && (scene || props.documents.some((d) => images.includes(d.id))) && (
                    <PublishButton
                      pid={props.projectId}
                      label="Share design"
                      title={"Design · " + props.projectName}
                      prepare={() => ({
                        kind: "design",
                        snapshot: {
                          name: props.projectName,
                          scene,
                          images: props.documents
                            .filter((d) => images.includes(d.id) && d.image)
                            .map((d) => ({ image: d.image!, title: d.title })),
                        },
                      })}
                    />
                  )}
                </section>
              ) : null
            ) : (
              <ShareView
                focusDiscussion={props.focusDiscussion}
                scene={scene}
                documents={props.documents}
                projectId={props.projectId}
                projectName={props.projectName}
              />
            )}
          </>
        ) : null}
        {step === "tasks" && (
          <Work
            project={{ id: props.projectId, name: props.projectName }}
            projects={[{ id: props.projectId, name: props.projectName }]}
            scene={scene}
            initialRender={props.renderRequest}
            onPreview={props.onPreview}
            onDesign={() => props.onSurface("design")}
          />
        )}
        {step === "files" ? (
          <>
            {props.files}
            {canShare && props.documents.length > 0 && (
              <section className="studio-panel space-y-3">
                <h2 className="text-lg font-semibold">Share an individual file</h2>
                {props.documents.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{d.title}</span>
                    <PublishButton
                      pid={props.projectId}
                      title={d.title}
                      label="Share image"
                      prepare={() => ({
                        kind: "image",
                        snapshot: { name: d.title, images: [{ image: d.image!, title: d.title }] },
                      })}
                    />
                  </div>
                ))}
              </section>
            )}
          </>
        ) : null}
        {step === "install" && (
          <Install
            siteSaved={props.siteSaved}
            scene={scene}
            details={details}
            onDetails={props.onDetails}
            image={props.documents.at(-1)?.image}
            onDesign={() => setStep("design")}
          />
        )}
        {step === "designer" && (
          <Designer
            parts={props.parts}
            materials={props.materials}
            details={details}
            onApply={(parts, next) => {
              if (parts !== props.parts) props.onParts(parts);
              props.onDetails(next);
              setStep(next.generated ? "pieces" : "design");
            }}
          />
        )}
        {step === "customer" && (
          <CustomerStep
            clientName={props.clientName}
            projectName={props.projectName}
            materials={props.materials}
            details={details}
            onChange={props.onDetails}
          />
        )}
        {step === "pieces" ? (
          <PiecesStep
            importing={importing}
            onImported={() => setImporting(false)}
            parts={props.parts}
            details={details}
            materials={props.materials}
            settings={props.settings}
            materialMap={props.materialMap}
            expert={props.expert}
            onParts={props.onParts}
            onDetails={props.onDetails}
            onMap={props.onMap}
            onAsk={props.onAsk}
            onUnits={props.onUnits}
            change={props.change}
            locked={props.locked}
          />
        ) : null}
        {pending && (step === "cut" || step === "price" || step === "send") ? (
          props.workbook?.state === "error" ? (
            <p role="alert">Couldn’t verify the original layout. <button className="studio-action" type="button" onClick={props.workbook.retry}>Try again</button></p>
          ) : <p role="status">Checking the original layout against your pieces…</p>
        ) : step === "cut" && run.missingStock ? (
          <p role="alert">
            Some pieces have unavailable stock. Check the material and finish in Project details or reimport those
            pieces before cutting.
          </p>
        ) : step === "cut" ? (
          <>
            <div className="studio-form grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start gap-3 sm:max-w-md print:hidden">
              <label>
                Cutting method
                <select
                  disabled={props.locked("cutting.mode")}
                  value={props.settings.cutting.mode}
                  onChange={(e) => props.change("cutting.mode", e.target.value)}
                >
                  <option value="panel_saw">Panel saw</option>
                  <option value="cnc">CNC</option>
                  <option value="subcontract">Outsource</option>
                </select>
              </label>
              <label>
                Kerf (in)
                <input
                  type="number"
                  step="any"
                  min={0}
                  max={1}
                  key={props.settings.stock.kerfIn}
                  defaultValue={props.settings.stock.kerfIn}
                  disabled={props.locked("stock.kerfIn")}
                  onBlur={(e) => {
                    if (e.target.value && e.target.validity.valid) props.change("stock.kerfIn", e.target.valueAsNumber);
                    else e.target.value = String(props.settings.stock.kerfIn);
                  }}
                />
              </label>
            </div>
            {saved && (
              <div role="status" className="space-y-1 rounded-card border border-edge bg-panel p-3 text-sm">
                <strong>
                  Saved guide · {saved.sheets} {saved.sheets === 1 ? "sheet" : "sheets"} · {saved.cuts} cuts
                  {!!saved.recut?.length && ` · Revised ${saved.recut.length === 1 ? "sheet" : "sheets"} ${saved.recut.join(", ")}`}
                </strong>
                {run.workbook ? (
                  <p>{saved.recut?.length ? "Updated" : "Original"} layout · Matches all current pieces and sheet settings.</p>
                ) : (
                  <>
                    <p>Recalculated layout · The saved guide and its checklist are unchanged.</p>
                    {run.grainConflict === "sheet" && saved.materialKey ? (
                      <>
                        <p>Sheet grain prevents the saved layout. Only switch back if your stock has no grain.</p>
                        <button
                          type="button"
                          className="studio-action print:hidden"
                          onClick={() => props.onDetails({ ...details, grain: { ...details.grain, [saved.materialKey!]: false } })}
                        >
                          Use no grain and restore saved guide
                        </button>
                      </>
                    ) : run.grainConflict ? (
                      <p>
                        {run.grainConflict === "both" ? "Sheet grain and piece locks" : "Piece grain locks"} prevent the saved layout.
                        Review the grain direction and individual pieces before changing any locks.
                      </p>
                    ) : (
                      <p>Check the pieces, material, sheet size, cutting method and kerf before using a new sequence.</p>
                    )}
                  </>
                )}
              </div>
            )}
            <CutStep
              parts={props.parts}
              onParts={props.onParts}
              workbook={run.workbook}
              canShare={canShare}
              projectId={props.projectId}
              groups={run.groups}
              chosen={run.chosen}
              materials={props.materials}
              details={details}
              settings={props.settings}
              kerfLabel={props.kerfSource}
              onDetails={props.onDetails}
              onUnits={props.onUnits}
            />
          </>
        ) : null}
        {step === "price" && !pending ? (
          <PriceStep onQuote={() => setStep("send")} {...props} details={details} run={run} estimate={run.estimate}>
            <JoistHandoff
              projectName={props.projectName}
              estimate={run.estimate}
              reference={details.joistReference ?? ""}
              onReference={(joistReference) => props.onDetails({ ...details, joistReference })}
            />
          </PriceStep>
        ) : null}
        {step === "send" && !pending ? (
          <SendStep
            leadTime={details.leadTime}
            depositPct={props.settings.quote.depositPct}
            shared={shared}
            setShared={setShared}
            documents={props.documents}
            remote={props.remote}
            projectName={props.projectName}
            quoteName={details.quoteName}
            link={props.quoteLink}
            estimate={run.estimate}
            expert={props.expert}
          />
        ) : null}
      </div>
      {(index >= 0 && step !== "price" && step !== "designer") || step === "send" || step === "customer" ? (
        <div className="job-bar fixed inset-x-0 bottom-0 z-30 print:hidden">
          <TotalBar
            inline
            total={pending ? "—" : usd.format(shown)}
            totalLabel={total == null ? "So far" : "Total"}
            missingPrices={run.estimate.missing.length}
            onBack={index > 0 ? () => setStep(STEPS[index - 1].id) : undefined}
            nextDisabled={step === "send" && (pending || total == null || props.sending || (props.remote && !canShare))}
            nextLabel={
              step === "customer"
                ? "Back to pieces"
                : step !== "send"
                  ? `Next: ${STEPS[index + 1].label}`
                  : props.remote
                    ? canShare
                      ? "Review sharing"
                      : "Sharing restricted"
                    : "Create client link"
            }
            onNext={() => {
              if (step === "customer") setStep("pieces");
              else if (step !== "send") setStep(STEPS[index + 1].id);
              else {
                checkCommand("quote.send", { projectName: props.projectName });
                props.onSend(shared);
              }
            }}
          />
        </div>
      ) : null}
    </>
  );
}
