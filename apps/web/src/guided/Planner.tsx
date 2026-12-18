import { useEffect, useMemo, useRef, useState } from "react";
import type { Material, SettingsLayer } from "@cabinet-studio/settings";
import { parseParts } from "@cabinet-studio/shop";
import { sampleMaterials } from "../job/catalog";
import { ImportPanel } from "../job/ImportPanel";
import { Presentation, sceneFor } from "../job/Presentation";
import { CutStep } from "../job/CutStep";
import { SendStep } from "../job/SendStep";
import { runJob } from "../job/run-job";
import { usd } from "../job/money";
import { Dialog } from "../ui/Dialog";
import type { JobBook } from "../book";
import type { ClientRecord } from "../model";
import { Input } from "./Input";
import { brief, draft, size, sources, type Answers, type GuidedJob, type ImportData, type Question } from "./draft";
import fileArt from "./file.svg";
import designArt from "./design.svg";
import star from "./star.svg";
import logo from "./logo.svg";
import csv from "../examples/shelving.csv?raw";
import "./guide.css";

interface Props {
  catalog?: Material[];
  global?: SettingsLayer;
  clients?: ClientRecord[];
  savedMap?: JobBook["materialMap"];
  busy?: boolean;
  onSave?: (clientId: string, name: string, customer: string, job: GuidedJob) => Promise<void>;
  onActive?: (started: boolean) => void;
}
const samples = sampleMaterials();
const label = (q: Question) =>
  q.choices?.find((c) => c[0] === q.value)?.[1] ??
  (q.type === "measure" && q.value && !isNaN(+q.value) ? size(+q.value) : q.value);
function Result({ data, edit }: { data: ReturnType<typeof draft>; edit: (id: string) => void }) {
  const {
    job: { parts, details },
    settings,
    materials,
    goal,
    problem,
  } = data;
  const result = useMemo(
    () => (problem || goal === "view" ? null : runJob(parts, details, materials, settings)),
    [data],
  );
  const [units, setUnits] = useState(settings.units);
  const [display, show] = useState(goal);
  const scene = sceneFor(details, materials);
  const sheets = result?.groups.reduce((n, g) => n + g.sheetCount, 0) ?? 0;
  function navigate(next: string) {
    if ((next === "quote" && goal !== "quote") || (next === "cut" && goal === "view")) edit(next);
    else show(next);
  }
  const trouble = result?.groups.find((g) => g.unplaced.length);
  const estimate = result?.estimate;
  const costs = new Map(result?.pieceCosts.map((p) => [p.id, p.cost]));
  const count = parts.reduce((sum, p) => sum + p.qty, 0);
  return (
    <>
      {problem || trouble || result?.missingStock || result?.layoutChanged ? (
        <div className="gd-warning" role="alert">
          <strong>Check the plan before cutting</strong>
          <p>
            {problem ||
              (trouble
                ? trouble.label +
                  " can’t fit " +
                  trouble.unplaced[0].label +
                  ". Check sheet size, grain direction and trim."
                : "Review your material assignments and layout.")}
          </p>
          <button className="gd-soft" onClick={() => edit("answers")}>
            Review answers
          </button>
        </div>
      ) : (
        <>
          <div className="gd-summary">
            <strong>
              {count} piece{count === 1 ? "" : "s"}
              {result ? " · " + sheets + " sheet" + (sheets === 1 ? "" : "s") : ""}
            </strong>
            {materials.map((m) => (
              <p key={m.id}>
                {m.name} · {m.colors[0].name}{" "}
                {m.name.endsWith("(" + size(m.thicknessIn) + ")") ? "" : " · " + size(m.thicknessIn)}{" "}
                {goal !== "view" &&
                  " · " +
                    (m.grain ? "Direction locked" : "Rotation allowed unless locked on a piece") +
                    " · " +
                    m.band.name}
              </p>
            ))}
            {details.run && (
              <p>
                {details.run.count} cabinets · {size(details.run.width)} wide overall × {size(details.run.height)} high
                × {size(details.run.depth)} deep · {details.run.shelves} shelves each ·{" "}
                {details.run.doors ? "Slab doors" : "Open"}
              </p>
            )}
            {materials.some((m) => m.kind === "solid_wood") && (
              <p>Ready-made panels only. Verify wood movement and joinery before cutting.</p>
            )}
            {data.rawEdges && (
              <p>Review Cabinet Vision edge codes separately. Unmapped edge codes are excluded from pricing.</p>
            )}
            <details>
              <summary>Check piece dimensions</summary>
              {parts.map((p) => (
                <div className="gd-row" key={p.id}>
                  <span>
                    {p.qty} × {p.label}
                  </span>
                  <span>
                    {size(p.lengthIn)} × {size(p.widthIn)}
                    {estimate?.complete && goal === "quote" && costs.get(p.id) != null
                      ? " · " + usd.format(costs.get(p.id)!) + " each"
                      : ""}
                  </span>
                </div>
              ))}
            </details>
          </div>
          {display === "view" && scene ? (
            <Presentation scene={scene} desktop />
          ) : display === "quote" && estimate ? (
            <>
              {estimate.complete ? (
                <>
                  <div className="gd-row">
                    <strong>Project cost</strong>
                    <strong>{usd.format(estimate.cost!)}</strong>
                  </div>
                  <details>
                    <summary>How the price was calculated</summary>
                    {estimate.lines.map((line) => (
                      <div key={line.id} className="gd-row">
                        <span>{line.label}</span>
                        <span>{line.amount == null ? "Missing" : usd.format(line.amount)}</span>
                      </div>
                    ))}
                  </details>
                  <SendStep
                    example
                    expert
                    projectName="Cabinet project"
                    quoteName=""
                    link=""
                    estimate={estimate}
                    remote={false}
                    shared={[]}
                    setShared={() => {}}
                    documents={[]}
                  />
                </>
              ) : (
                <p role="alert">
                  Complete these items before quoting.{" "}
                  {estimate.missing.map((m) => m.what + " (" + m.where + ")").join(", ")}
                </p>
              )}
            </>
          ) : (
            result && (
              <CutStep
                guided
                groups={result.groups}
                chosen={result.chosen}
                materials={materials}
                details={details}
                settings={{ ...settings, units }}
                kerfLabel="Project settings"
                onDetails={() => {}}
                onUnits={setUnits}
              />
            )
          )}
          <div className="gd-line">
            {display !== "cut" && (
              <button className="gd-soft" onClick={() => navigate("cut")}>
                See cutting plan
              </button>
            )}
            {display !== "quote" && (
              <button className="gd-soft" onClick={() => navigate("quote")}>
                Price this job
              </button>
            )}
            {display !== "view" && scene && (
              <button className="gd-soft" onClick={() => navigate("view")}>
                Preview design
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}

export function Planner({ catalog, global, clients = [], savedMap = {}, onSave, busy, onActive }: Props) {
  const materials = catalog?.length ? catalog : samples;
  const [a, set] = useState<Answers>({});
  const [file, setFile] = useState<ImportData>();
  const [editing, edit] = useState("");
  const [dialog, open] = useState("");
  const [text, type] = useState("");
  const [error, warn] = useState("");
  const [clientId, pick] = useState("");
  const [reviewed, confirmClient] = useState("");
  const [name, rename] = useState("");
  const [customer, assign] = useState("");
  const [filter, search] = useState("");
  const client = clients.find((c) => c.id === clientId);
  const data = useMemo(
    () => draft(a, materials, file, global, client?.layer, !catalog?.length),
    [a, materials, file, global, client, catalog],
  );
  const { questions } = data;
  const current = questions.find((q) => q.id === editing) ?? questions.find((q) => !q.value);
  const home = current?.id === "source" && !a.source;
  const answered = questions.filter((q) => q.value);
  const position = current ? questions.indexOf(current) : questions.length;
  const previous = questions
    .slice(0, position)
    .reverse()
    .find((q) => q.value && !q.locked && a[q.id] !== undefined);
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!home) {
      anchor.current?.scrollIntoView({ block: "start" });
      anchor.current?.querySelector<HTMLElement>("[data-step]")?.focus({ preventScroll: true });
    }
    search("");
  }, [current?.id, home]);
  function apply(values: Answers) {
    onActive?.(true);
    set((prev) => ({ ...prev, ...values }));
    edit("");
    open("");
    warn("");
    type("");
  }
  function loadSample() {
    setFile({ parts: parseParts(csv).parts, hardware: [] });
    apply({ source: "file", file: "Sample shelving" });
  }
  function change(id: string) {
    open("");
    edit(id);
    warn("");
  }
  function go(id: string) {
    if (id === "answers") open(id);
    else apply({ goal: id });
  }
  function reset() {
    set({});
    setFile(undefined);
    change("");
    type("");
    pick("");
    confirmClient("");
    assign("");
    rename("");
    onActive?.(false);
  }
  function chat() {
    const values = brief(text, materials);
    if (!values.source) {
      warn(
        "Try describing a cabinet wall, typing a piece like “6 shelves 28 x 14”, or choosing a starting point below.",
      );
      return;
    }
    apply(values);
  }
  const choices = current?.choices ?? [];
  const standalone = !onSave;
  const activeAnswers = answered.filter((q) => a[q.id] !== undefined);
  const suggested = answered.filter((q) => a[q.id] === undefined);
  const run = data.job.details.run;
  return (
    <div className={"guide ss-ui" + (standalone ? " gd-public" : "")} ref={anchor}>
      <header className="gd-head">
        {standalone ? (
          <a className="gd-brand" href="./">
            <img src={logo} alt="" />
            Cabinet Studio
          </a>
        ) : (
          <strong>Guided chat</strong>
        )}
        {!home && (
          <button className="gd-link" onClick={() => open("reset")}>
            Start over
          </button>
        )}
        <div className="gd-spacer" />
        {home ? (
          <button className="gd-link" onClick={() => open("claude")}>
            Use Claude Desktop ↗
          </button>
        ) : (
          <button className="gd-soft" onClick={() => open("answers")}>
            Answers · {activeAnswers.length}
          </button>
        )}
      </header>
      {home ? (
        <div className="gd-home">
          <img className="gd-spark" src={star} alt="" />
          <h2>What are we making?</h2>
          <p>Tell me about the job, or pick a starting point.</p>
          <form
            className="gd-composer"
            onSubmit={(e) => {
              e.preventDefault();
              chat();
            }}
          >
            <textarea
              value={text}
              onChange={(e) => type(e.target.value)}
              aria-label="Describe your project"
              rows={2}
              placeholder="Try “Design three open bookcases for a 90-inch wall”"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  chat();
                }
              }}
            />
            <div className="gd-line">
              <button type="button" className="gd-link" onClick={loadSample}>
                ＋ Sample file
              </button>
              <div className="gd-spacer" />
              <span>Guided chat</span>
              <button aria-label="Start guided project" className="gd-send">
                ↑
              </button>
            </div>
          </form>
          {error && <p role="alert">{error}</p>}
          <div className="gd-divider">Or start here</div>
          <div className="gd-cards">
            {sources.slice(0, 2).map(([v, title, hint], i) => (
              <button key={v} onClick={() => apply({ source: v })}>
                <img src={i ? designArt : fileArt} alt="" />
                <span>
                  <strong>{title} ↗</strong>
                  {hint}
                </span>
              </button>
            ))}
          </div>
          <button className="gd-link" onClick={() => apply({ source: "manual" })}>
            Enter pieces by hand →
          </button>
        </div>
      ) : (
        <div className="gd-body">
          <div className="gd-line">
            {editing ? (
              <button className="gd-link" onClick={() => change("")}>
                ← Cancel edit
              </button>
            ) : (
              previous && (
                <button className="gd-link" onClick={() => change(previous.id)}>
                  ← Back
                </button>
              )
            )}
            {current && previous && previous.id !== "source" && (
              <button className="gd-chip" onClick={() => change(previous.id)}>
                {label(previous)} · Edit
              </button>
            )}
          </div>
          {current && run && ["goal", "stock"].includes(current.id) && (
            <button className="gd-layout" onClick={() => open("answers")}>
              {run.count} cabinets · {size(run.width)} total width · {size(run.height)} high · {size(run.depth)} deep ·{" "}
              {run.shelves} shelves each <b>Change</b>
            </button>
          )}
          {current ? (
            <section key={current.id} className="gd-question">
              <img src={star} width="34" alt="" />
              <h2 tabIndex={-1} data-step>
                {current.title}
              </h2>
              {current.hint && <p>{current.hint}</p>}
              {current.locked ? (
                <p role="alert">The shop or client has locked this setting. Ask the owner to supply a value.</p>
              ) : current.type === "file" ? (
                <>
                  <ImportPanel
                    guided
                    materials={materials}
                    settings={data.settings}
                    savedMap={savedMap}
                    onAdd={(parts, hardware) => {
                      setFile({ parts, hardware });
                      apply({ file: parts.length + " rows" });
                    }}
                  />
                  <button className="gd-link" onClick={loadSample}>
                    Try the sample shelving file
                  </button>
                </>
              ) : current.type === "stop" ? (
                <button className="gd-main" onClick={() => change(previous?.id ?? "stock")}>
                  Change stock form
                </button>
              ) : choices.length ? (
                <>
                  {choices.length > 6 && (
                    <input
                      className="studio-input"
                      aria-label="Find stock"
                      placeholder="Find a material or finish"
                      value={filter}
                      onChange={(e) => search(e.target.value)}
                    />
                  )}
                  <div className="gd-options">
                    {choices
                      .filter(
                        ([id, title]) =>
                          id === "+other" ||
                          id === "+wood" ||
                          title.toLowerCase().includes(filter.trim().toLowerCase()),
                      )
                      .map(([v, title, hint, swatch]) => (
                        <button
                          key={v}
                          className="gd-option"
                          aria-pressed={current.value === v}
                          onClick={() => apply({ [current.id]: v })}
                        >
                          {swatch && <i style={{ backgroundColor: swatch }} />}
                          <span>
                            <strong>{title}</strong>
                            {hint}
                          </span>
                          <b aria-hidden="true">›</b>
                        </button>
                      ))}
                  </div>
                </>
              ) : (
                <Input q={current} onAnswer={(value) => apply({ [current.id]: value })} />
              )}
            </section>
          ) : (
            <div className="gd-output">
              <div className="gd-line">
                <h2 tabIndex={-1} data-step>
                  {data.goal === "quote" ? "Priced project" : data.goal === "view" ? "Your design" : "Planned project"}
                </h2>
                <div className="gd-spacer" />
                {onSave && !data.problem && (
                  <button className="gd-main" onClick={() => open("save")} disabled={busy}>
                    Save as project
                  </button>
                )}
              </div>
              <Result key={data.goal} data={data} edit={go} />
            </div>
          )}
        </div>
      )}
      {standalone && (
        <footer>
          Local planning · Changes last until you leave. <a href="./">Sign in to save new projects</a>
        </footer>
      )}
      <Dialog
        open={!!dialog}
        title={
          dialog === "answers"
            ? "Answers and settings"
            : dialog === "claude"
              ? "Use Claude Desktop"
              : dialog === "save"
                ? "Save as project"
                : "Start a new plan?"
        }
        onClose={() => open("")}
      >
        {dialog === "answers" && (
          <>
            <p>Change an answer or a suggested setting. Locked values come from the shop or client.</p>
            {[activeAnswers, suggested].map((group, i) => (
              <div key={i}>
                {i === 1 && group.length > 0 && <h4 className="mt-5 font-semibold">Suggested settings</h4>}
                {group.map((q) => (
                  <button className="gd-row" key={q.id} disabled={q.locked} onClick={() => change(q.id)}>
                    <span>{q.label}</span>
                    <strong>
                      {label(q)} {q.locked ? "· Locked" : "↗"}
                    </strong>
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
        {dialog === "reset" && (
          <>
            <p>This clears your unsaved answers and imported pieces.</p>
            <button className="gd-main" onClick={reset}>
              Clear and start over
            </button>
          </>
        )}
        {dialog === "claude" && (
          <>
            <p>
              Use your subscription in Claude Desktop. With the Cabinet Studio tools installed, ask for a cabinet design
              and paste the CS1 handoff into Guided chat. You can also copy this prompt into Claude directly.
            </p>
            <textarea
              className="studio-input w-full"
              readOnly
              rows={6}
              onFocus={(e) => e.target.select()}
              value="Help me plan equal cabinets on a straight wall. Ask one question at a time. Return one line in inches as CS1|width|height|depth|cabinet count|shelves per cabinet|open or doors. For example CS1|90|72|16|3|4|open. Width must be in increments of 1/16 inch."
            />
            <p>
              Guided chat runs locally and recognizes common project descriptions. No Claude credentials or project data
              are sent.
            </p>
          </>
        )}
        {dialog === "save" && (
          <form
            className="gd-input"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!current && !data.problem && name.trim() && (client ? reviewed === client.id : customer.trim())) {
                await onSave?.(client?.id ?? "", name.trim(), customer.trim(), data.job);
                open("");
              }
            }}
          >
            <label>
              Project name
              <input required value={name} onChange={(e) => rename(e.target.value)} />
            </label>
            <label>
              Client
              <select
                value={clientId}
                onChange={(e) => {
                  pick(e.target.value);
                  confirmClient("");
                }}
              >
                <option value="">New client</option>
                {clients.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {client ? (
              reviewed === client.id ? (
                <p>Using settings for {client.name}.</p>
              ) : (
                <>
                  <p>Client settings apply to the plan and price. Review the updated result before saving.</p>
                  <button
                    type="button"
                    className="gd-soft"
                    onClick={() => {
                      confirmClient(client.id);
                      open("");
                    }}
                  >
                    Review plan
                  </button>
                </>
              )
            ) : (
              <label>
                New client name
                <input required value={customer} onChange={(e) => assign(e.target.value)} />
              </label>
            )}
            <button
              disabled={
                busy ||
                !!current ||
                !!data.problem ||
                (!!client && reviewed !== client.id) ||
                !name.trim() ||
                (!client && !customer.trim())
              }
              className="gd-main"
            >
              Create project
            </button>
          </form>
        )}
      </Dialog>
    </div>
  );
}
