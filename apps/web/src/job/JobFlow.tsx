import { ManageAccess, PublishButton } from "../access/ManageAccess";
import { loadGuide } from "../cutting/saved";
import { Work } from "../Work";
import { useMemo, useState, useEffect, type ReactNode } from "react";
import { ShareView } from "./ShareView";
import type { Start } from "../Projects";
import { Designer } from "./Designer";
import { Presentation, sceneFor } from "./Presentation";
import type { Material, Settings, SettingPath } from "@cabinet-studio/settings";
import { checkCommand, type JobPart } from "@cabinet-studio/shop";
import {
  BoxIcon,
  ListChecksIcon,
  CircleDashedIcon,
  CuboidIcon,
  DollarSignIcon,
  ImageIcon,
  SendIcon,
  UserIcon,
} from "../lib/icons";
import { emptyDetails, type DocNote, type JobDetails } from "../book";
import { StepNav } from "../ui/StepNav";
import { TotalBar } from "../ui/TotalBar";
import { CustomerStep } from "./CustomerStep";
import { CutStep } from "./CutStep";
import { GuideButton } from "../cutting/GuideButton";
import { usd } from "./money";
import { PiecesStep } from "./PiecesStep";
import { PriceStep } from "./PriceStep";
import { runJob } from "./run-job";
import { SendStep } from "./SendStep";

const STEPS = [
  { id: "customer", label: "Customer", icon: <UserIcon className="size-3.5" /> },
  { id: "pieces", label: "Pieces", icon: <BoxIcon className="size-3.5" /> },
  { id: "cut", label: "Cut list", icon: <CircleDashedIcon className="size-3.5" /> },
  { id: "price", label: "Price", icon: <DollarSignIcon className="size-3.5" /> },
  { id: "present", label: "Present", icon: <ImageIcon className="size-3.5" /> },
  { id: "send", label: "Send", icon: <SendIcon className="size-3.5" /> },
];

const SURFACES = [
  { id: "cabinets", label: "Cabinets", icon: BoxIcon },
  { id: "design", label: "Design", icon: CuboidIcon },
  { id: "tasks", label: "Tasks", icon: ListChecksIcon },
  { id: "files", label: "Files", icon: ImageIcon },
] as const;

export type ProjectSurface = (typeof SURFACES)[number]["id"];

interface JobFlowProps {
  start: Start | null;
  remote: boolean;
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
  const [step, setStep] = useState(props.start === "design" ? "designer" : props.start ? "pieces" : "customer");
  const [importing, setImporting] = useState(props.start === "import");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, props.surface]);
  const details = useMemo(() => ready(props.details, props.materials), [props.details, props.materials]);
  const run = useMemo(
    () => runJob(props.parts, details, props.materials, props.settings),
    [props.parts, details, props.materials, props.settings],
  );
  const scene = useMemo(
    () => (run.layoutChanged ? undefined : sceneFor(details, props.materials)),
    [details, props.materials, run.layoutChanged],
  );
  const pieceCount = props.parts.reduce((n, p) => n + p.qty, 0);
  const sheetCount = run.groups.reduce((n, g) => n + g.sheetCount, 0);
  const index = STEPS.findIndex((item) => item.id === step);
  const total = run.estimate.total;
  const shown = total ?? run.estimate.partialTotal;
  return (
    <>
      <div className="ss-ui mx-auto flex w-full max-w-4xl flex-col gap-5 py-4 pb-36">
        <header className="flex flex-col gap-2">
          <p className="text-sm text-mute">
            <button
              type="button"
              className="font-medium underline-offset-2 hover:underline"
              onClick={props.onProjects}
            >
              Projects
            </button>
            {" › "}
            {props.clientName}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-3xl font-semibold">{props.projectName}</h1>
            <span className="text-sm text-mute">
              {pieceCount} piece{pieceCount === 1 ? "" : "s"} · {sheetCount} sheet{sheetCount === 1 ? "" : "s"}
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
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Project">
            {SURFACES.map((item) => {
              const Icon = item.icon;
              const selected = props.surface === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3 font-semibold ${selected ? "bg-ink text-bg" : "bg-ply text-mute"}`}
                  onClick={() => props.onSurface(item.id)}
                >
                  <Icon className="size-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>
        {details.savedGuide ? (
          <section
            className="studio-panel flex flex-wrap items-center justify-between gap-3"
            aria-label="Saved cut plan"
          >
            <div>
              <h2 className="text-lg font-semibold">Saved cut plan</h2>
              <p className="text-sm text-mute">
                {[
                  [details.savedGuide.sheets, "sheet"],
                  [details.savedGuide.panels, "panel"],
                  [details.savedGuide.cuts, "cut"],
                ]
                  .map(([n, noun]) => n + " " + noun + (n === 1 ? "" : "s"))
                  .join(" · ")}{" "}
                · {details.savedGuide.stock}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <GuideButton saved={details.savedGuide} />
              {canShare && (
                <PublishButton
                  pid={props.projectId}
                  label="Share cut guide"
                  title={"Cut guide · " + props.projectName}
                  prepare={async () => ({
                    kind: "cut",
                    sourceGuide: details.savedGuide!.id,
                    snapshot: await loadGuide(details.savedGuide!.id, details.savedGuide!.key),
                  })}
                />
              )}
            </div>
          </section>
        ) : null}
        {props.surface === "cabinets" ? (
          <StepNav steps={STEPS} current={step} onSelect={setStep} label="Cabinet job" />
        ) : null}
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
                  props.onSurface("cabinets");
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
        {props.surface === "design" || (props.surface === "cabinets" && step === "present") ? (
          <>
            {scene && <Presentation scene={scene} desktop />}
            <button
              className="self-start font-semibold underline underline-offset-4"
              onClick={() => {
                props.onSurface("cabinets");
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
        {props.surface === "tasks" && (
          <Work
            project={{ id: props.projectId, name: props.projectName }}
            projects={[{ id: props.projectId, name: props.projectName }]}
            scene={scene}
            initialRender={props.renderRequest}
            onPreview={props.onPreview}
            onDesign={() => props.onSurface("design")}
          />
        )}
        {props.surface === "files" ? (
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
        {props.surface === "cabinets" && step === "designer" && (
          <Designer
            parts={props.parts}
            materials={props.materials}
            details={details}
            onApply={(parts, next) => {
              if (parts !== props.parts) props.onParts(parts);
              props.onDetails(next);
              setStep(next.generated ? "pieces" : "present");
            }}
          />
        )}
        {props.surface === "cabinets" && step === "customer" ? (
          <>
            <div className="flex flex-wrap gap-3">
              <button
                className="studio-action"
                onClick={() => {
                  setImporting(true);
                  setStep("pieces");
                }}
              >
                Import Cabinet Vision
              </button>
              <button className="studio-action" onClick={() => setStep("designer")}>
                Design with AI
              </button>
            </div>
            <CustomerStep
              clientName={props.clientName}
              projectName={props.projectName}
              materials={props.materials}
              details={details}
              onChange={props.onDetails}
            />
          </>
        ) : null}
        {props.surface === "cabinets" && step === "pieces" ? (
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
            total={shown}
            totalLabel={total == null ? "So far" : "Total"}
          />
        ) : null}
        {props.surface === "cabinets" && step === "cut" && run.missingStock ? (
          <p role="alert">
            Some pieces have unavailable stock. Check the material and finish in Customer or reimport those pieces
            before cutting.
          </p>
        ) : props.surface === "cabinets" && step === "cut" ? (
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
                    if (e.target.value && e.target.validity.valid)
                      props.change("stock.kerfIn", e.target.valueAsNumber);
                    else e.target.value = String(props.settings.stock.kerfIn);
                  }}
                />
              </label>
            </div>
            <CutStep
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
        {props.surface === "cabinets" && step === "price" ? (
          <PriceStep {...props} details={details} run={run} estimate={run.estimate} />
        ) : null}
        {props.surface === "cabinets" && step === "send" ? (
          <SendStep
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
      {props.surface === "cabinets" && index >= 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-30">
          <TotalBar
            inline
            total={usd.format(shown)}
            totalLabel={total == null ? "So far" : "Total"}
            missingPrices={run.estimate.missing.length}
            onBack={index > 0 ? () => setStep(STEPS[index - 1].id) : undefined}
            nextDisabled={step === "send" && (total == null || props.sending || (props.remote && !canShare))}
            nextLabel={
              index < STEPS.length - 1
                ? `Next: ${STEPS[index + 1].label}`
                : props.remote
                  ? canShare
                    ? "Review sharing"
                    : "Sharing restricted"
                  : "Create client link"
            }
            onNext={() => {
              if (index < STEPS.length - 1) setStep(STEPS[index + 1].id);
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
