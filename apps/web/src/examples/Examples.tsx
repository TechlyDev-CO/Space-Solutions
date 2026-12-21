import { useState } from "react";
import { resolveSettings, type SettingsLayer } from "@cabinet-studio/settings";
import { BoxIcon, CuboidIcon, DollarSignIcon, ImageIcon, ListChecksIcon, RectangleHorizontalIcon } from "../lib/icons";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { Work } from "../Work";
import { Discussion, type Message } from "../job/Discussion";
import { CutStep } from "../job/CutStep";
import { Designer } from "../job/Designer";
import { Presentation, sceneFor } from "../job/Presentation";
import { PriceStep } from "../job/PriceStep";
import { SendStep } from "../job/SendStep";
import { runJob } from "../job/run-job";
import { downloadText, usd } from "../job/money";
import { writeLayer } from "../model";
import type { DocNote } from "../book";
import { brief, elevation, exampleJob, installProject, libraryScene, materials, practiceWork } from "./jobs";
import "./examples.css";

const examples = [
  {
    id: "import",
    title: "Import a Cabinet Vision job",
    role: "Designer",
    icon: BoxIcon,
    summary: "Check the panels, finishes and hardware for two utility cabinets.",
    tip: "The example CUT file is already mapped. The cases use white melamine and the doors use maple melamine. Download the file to practice importing it in inches.",
  },
  {
    id: "design",
    title: "Design from a brief",
    role: "Designer",
    icon: CuboidIcon,
    summary: "Turn a reading room brief into three bays of open shelving.",
    tip: "Try the prepared layout or change the shelf count. Preview it, then generate the pieces. This example uses a saved suggestion and makes no AI calls.",
  },
  {
    id: "cut",
    title: "Follow a cutting plan",
    role: "Fabricator",
    icon: RectangleHorizontalIcon,
    summary: "Step through an 18-piece shelving order or compare it with a CNC layout.",
    tip: "Use Next cut to follow a panel saw sheet. Switch sheets or compare CNC nesting. The source CSV uses inches and locks grain along the length. The printable guide shows the original four sheets.",
  },
  {
    id: "quote",
    title: "Price a job and quote it",
    role: "Estimator",
    icon: DollarSignIcon,
    summary: "Compare costs, change the markup and export a client PDF.",
    tip: "Open Project rates and change the 30% markup. Compare cabinet cost with the suggested sale, then open Quote to see the total with installation.",
  },
  {
    id: "render",
    title: "Render on your computer",
    role: "Desktop",
    icon: ImageIcon,
    summary: "Download a Blender scene or take an elevation into a CAD tool.",
    tip: "Export the cabinet scene and open it with Choose scene & render in Cabinet Studio Desktop. The elevation is a separate 2D DXF drawing in millimetres for tools such as FreeCAD.",
  },
  {
    id: "team",
    title: "Coordinate an installation",
    role: "Crew",
    icon: ListChecksIcon,
    summary: "Pick up a site check, add a completion note or return a shop drawing.",
    tip: "Start Record the installation check, then complete it with a note. For a drawing task, upload a PNG or JPEG preview. This board is for practice only.",
  },
  {
    id: "client",
    title: "Review a design with a client",
    role: "Client",
    icon: ImageIcon,
    summary: "Explore the reading room in 3D, check the finishes and try both sides of a conversation.",
    tip: "Open the 3D walkthrough, then try the conversation below. Switch between client and team to practice giving feedback. Nothing is sent.",
  },
];
const clientExample = examples.find((example) => example.id === "client")!;
const image = "/examples/library.jpg";

function Gallery() {
  return (
    <>
      <h1>Explore the workflows</h1>
      <p className="text-mute">Try a sample job or download the files. Your shop stays untouched.</p>
      <a className="example-feature" href="?examples=client">
        <div>
          <small>Reading room · Client view</small>
          <h2>Walk through the design</h2>
          <p>{clientExample.summary}</p>
          <span>
            Open client example <b aria-hidden="true">→</b>
          </span>
        </div>
        <img src={image} alt="Three open white bookcases rendered in Blender" />
      </a>
      <div className="example-grid">
        {examples
          .filter((example) => example !== clientExample)
          .map(({ id, role, icon: Icon, title, summary }) => (
            <a key={id} href={"?examples=" + id}>
              <div>
                <Icon className="size-5" />
                <small>{role}</small>
                <span aria-hidden="true">↗</span>
              </div>
              <h2>{title}</h2>
              <p>{summary}</p>
            </a>
          ))}
      </div>
      <p className="text-sm text-mute mt-6">
        Fictional projects and USD rates. Confirm measurements, joinery and supplier prices before using your own jobs for
        production.
      </p>
    </>
  );
}

function StudioJob({ id }: { id: string }) {
  const [job] = useState(() => exampleJob(id));
  const [details, setDetails] = useState(job.details);
  const [parts, setParts] = useState(job.parts);
  const [layer, setLayer] = useState<SettingsLayer>({
    values: {
      labor: { ratePerHour: 48, minutesPerCut: 1.5, minutesPerPart: 3 },
      pricing: { markup: 30 },
      quote: { taxPct: 0, discountPct: 0 },
      buy: { perSheet: 115 },
      installation: { enabled: !!details.installationQty, method: "per_box", rate: 75 },
    },
  });
  const settings = resolveSettings({ project: layer }).settings;
  const run = runJob(parts, details, materials, settings);
  const { estimate } = run;
  const [tab, setTab] = useState(
    id === "design" ? "Design" : id === "cut" ? "Cut list" : id === "quote" ? "Price" : "Pieces",
  );
  const scene = sceneFor(details, materials);
  const qty = parts.reduce((sum, p) => sum + p.qty, 0);
  const steps = [...(scene ? ["Design"] : []), "Pieces", "Cut list", "Price", "Quote", ...(scene ? ["Present"] : [])];
  const change = (next: string) => {
    setTab(next);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <div className="example-stats">
        <strong>{job.name}</strong>
        <span>{qty} pieces</span>
        <span>{run.groups.reduce((n, g) => n + g.sheetCount, 0)} sheets</span>
        <span>{estimate.total == null ? "Check rates" : usd.format(estimate.total) + " total"}</span>
        {job.source && (
          <button className="underline" onClick={() => downloadText(job.source!.name, job.source!.data, "text/plain")}>
            Download {job.source.name}
          </button>
        )}
      </div>
      <nav aria-label="Try a step" className="example-steps">
        {steps.map((step) => (
          <button key={step} onClick={() => change(step)} aria-pressed={tab === step}>
            {step}
          </button>
        ))}
      </nav>
      {tab === "Design" && (
        <Designer
          exampleBrief={brief}
          details={details}
          parts={parts}
          materials={materials}
          onApply={(list, choices) => {
            setParts(list);
            setDetails(choices);
            change("Pieces");
          }}
        />
      )}
      {tab === "Pieces" && (
        <>
          <section className="studio-panel space-y-3">
            <h2 className="text-xl font-semibold">{qty} panels</h2>
            <div className="overflow-auto">
              <table className="example-parts">
                <thead>
                  <tr>
                    <th>Panel</th>
                    <th>Length × width (in)</th>
                    <th>Finish</th>
                    <th>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {parts.map((part) => (
                    <tr key={part.id}>
                      <td>{part.label}</td>
                      <td>
                        {part.lengthIn} × {part.widthIn}
                      </td>
                      <td>{details.pieces[part.id]?.colorId === "maple" ? "Maple" : "White"}</td>
                      <td>{part.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!!details.hardware.length && (
              <>
                <h3 className="font-semibold">Hardware</h3>
                {details.hardware.map((h) => (
                  <p key={h.id}>
                    {h.qty} × {h.label}
                    {h.unitPrice != null ? " · " + usd.format(h.unitPrice) + " each" : ""}
                  </p>
                ))}
              </>
            )}
          </section>
          <button className={btnPrimary + " mt-4"} onClick={() => change("Cut list")}>
            See the cutting plan →
          </button>
        </>
      )}
      {tab === "Cut list" && (
        <>
          <label className="flex items-center gap-3 mb-5 print:hidden">
            Cutting method
            <select
              className="studio-input"
              value={settings.cutting.mode}
              onChange={(e) => setLayer(writeLayer(layer, "cutting.mode", e.target.value))}
            >
              <option value="panel_saw">Panel saw</option>
              <option value="cnc">CNC</option>
            </select>
          </label>
          {id === "cut" && settings.cutting.mode === "panel_saw" && (
            <a href="/examples/panel-saw-guide.pdf" download className="inline-block mb-5 underline print:hidden">
              Download the original four-sheet guide (PDF)
            </a>
          )}
          <CutStep
            key={settings.cutting.mode}
            groups={run.groups}
            chosen={run.chosen}
            settings={settings}
            materials={materials}
            details={details}
            onDetails={setDetails}
            kerfLabel="Example shop"
            onUnits={(units) => setLayer({ ...layer, values: { ...layer.values, units } })}
          />
          <button className={btnPrimary + " mt-4 print:hidden"} onClick={() => change("Price")}>
            Review costs →
          </button>
        </>
      )}
      {tab === "Price" && (
        <PriceStep
          example
          projectName={job.name}
          clientName="Example"
          onQuote={() => change("Quote")}
          details={details}
          run={run}
          estimate={estimate}
          settings={settings}
          materials={materials}
          expert
          locked={() => false}
          onDetails={setDetails}
          change={(path, value) => setLayer((current) => writeLayer(current, path, value))}
        />
      )}
      {tab === "Quote" && (
        <SendStep
          depositPct={settings.quote.depositPct}
          leadTime={details.leadTime}
          example
          expert
          projectName={job.name}
          quoteName={job.name + " example"}
          link=""
          estimate={estimate}
          remote={false}
          shared={[]}
          setShared={() => {}}
          documents={[]}
        />
      )}
      {tab === "Present" && scene && <Presentation scene={scene} desktop />}
    </>
  );
}

function Drawing() {
  return (
    <div className="flex flex-wrap gap-3">
      <button className={btnQuiet} onClick={() => downloadText("library-elevation-mm.dxf", elevation(), "application/dxf")}>
        Download CAD elevation
      </button>
      <a className={btnQuiet} href={image} download="library.jpg">
        Download render
      </a>
    </div>
  );
}

function Review({ client }: { client: boolean }) {
  const [team, setTeam] = useState(false);
  const [messages, update] = useState<Message[]>(() => [
    {
      author: "Project team",
      team: true,
      body: "The three bays are 30 inches wide each. Does the shelf spacing work for your collection?",
      sent: new Date(Date.now() - 120000).toISOString(),
    },
    {
      author: "Reader",
      team: false,
      body: "Could we remove a shelf in each bay to leave more room for art books?",
      sent: new Date(Date.now() - 60000).toISOString(),
    },
  ]);
  return (
    <div className="space-y-5">
      <Presentation scene={libraryScene} desktop={!client} />
      <figure>
        <img src={image} className="rounded-xl w-full" alt="The three white bookcases in the reading room" />
        <figcaption className="text-mute text-sm mt-2">Reading room · Blender render from the 27-panel scene</figcaption>
      </figure>
      {client ? (
        <>
          <div className="example-steps">
            <button aria-pressed={!team} onClick={() => setTeam(false)}>
              Client view
            </button>
            <button aria-pressed={team} onClick={() => setTeam(true)}>
              Team reply
            </button>
          </div>
          <Discussion
            key={String(team)}
            token=""
            team={team}
            example={{ messages, post: (message) => update((items) => [...items, message]) }}
          />
        </>
      ) : (
        <Drawing />
      )}
    </div>
  );
}

function Handoff() {
  const [source] = useState(practiceWork);
  const [uploads, save] = useState<DocNote[]>([]);
  return (
    <>
      <Drawing />
      <Work
        example={source}
        project={installProject}
        projects={[installProject]}
        onPreview={(doc) => save((items) => [...items, doc])}
      />
      {uploads.map((doc) => (
        <figure key={doc.id}>
          <img className="max-w-full rounded-xl" src={doc.image} alt={doc.title} />
          <figcaption>{doc.title}</figcaption>
        </figure>
      ))}
    </>
  );
}

export function Examples() {
  const id = new URLSearchParams(location.search).get("examples");
  const example = examples.find((item) => item.id === id);
  return (
    <div className="ss-ui examples">
      <header className="print:hidden">
        <a href="?examples">
          <BoxIcon className="size-6" />
          Cabinet Studio
        </a>
        <a href="./" className="text-sm">
          Back to app <span aria-hidden="true">↗</span>
        </a>
      </header>
      <main>
        {!example ? (
          <Gallery />
        ) : (
          <>
            <div className="example-heading print:hidden">
              <a href="?examples">← All examples</a>
              <a href={"?examples=" + example.id}>Reset example</a>
            </div>
            <h1>{example.title}</h1>
            <p className="text-mute mb-5 print:hidden">{example.tip}</p>
            <p className="example-notice">
              Practice only · {["import", "design", "cut", "quote"].includes(example.id) ? "Sample rates in USD. " : ""}
              Changes reset when you reload.
            </p>
            {example.id === "team" ? (
              <Handoff />
            ) : example.id === "render" || example.id === "client" ? (
              <Review client={example.id === "client"} />
            ) : (
              <StudioJob id={example.id} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
