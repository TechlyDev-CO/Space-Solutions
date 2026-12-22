import { lazy, Suspense, useCallback, useMemo, useRef, useState, type Ref } from "react";
import type { Material } from "@cabinet-studio/settings";
import type { JobDetails } from "../book";
import { btnQuiet } from "../ui/cls";
import { panels, widths, type Scene, type RunDesign } from "./design";
import { cadScript } from "./cad";
import { downloadText } from "./money";
import { CameraMarker } from "./Minimap";
import { inches, markerTransform, planScale, type Cam } from "./tour";
import "./viewer.css";

const Room = lazy(() => import("./Room"));

export function sceneFor(details: JobDetails, materials: Material[], run = details.run): Scene | undefined {
  if (!run) return;
  const finish = (mid: string, cid: string) => {
    const material = materials.find((m) => m.id === mid) ?? materials[0];
    const color = material?.colors.find((c) => c.id === cid) ?? material?.colors[0];
    return { name: [material?.name, color?.name].filter(Boolean).join(" · "), color: color?.swatch ?? "#dddcd7" };
  };
  const box = finish(details.boxMaterialId, details.boxColorId);
  return { run, box, front: details.frontsSame ? box : finish(details.frontMaterialId, details.frontColorId) };
}

function Plan({
  run,
  color,
  markerRef,
}: {
  run: RunDesign;
  color: string;
  /** Present in the split view, where the plan follows the walkthrough camera. */
  markerRef?: Ref<SVGGElement>;
}) {
  const { width: w, depth: d, roomDepth: r, height: h } = run;
  const scale = planScale(run);
  const W = w * scale,
    D = d * scale,
    R = r * scale;
  const list = widths(run);
  let x = 0;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Cabinet floor plan"
      viewBox={`-55 -48 ${W + 145} ${R + 106}`}
      fontFamily="sans-serif"
      fontSize="12"
      fill="#213e39"
      style={{ width: "100%", maxHeight: 420, background: "white" }}
    >
      <path d={`M0 ${R}V0H${W}V${R}`} fill="#fafaf8" stroke="#19604e" strokeWidth="4" />
      {list.map((width, i) => {
        const start = x;
        x += width * scale;
        return (
          <g key={i}>
            <rect x={start} y={0} width={width * scale} height={D} fill={color} stroke="#19604e" />
            {width * scale > 24 && (
              <text
                x={(start + x) / 2}
                y={D / 2 + 4}
                textAnchor="middle"
                fill="#142b24"
                stroke="white"
                strokeWidth="3"
                paintOrder="stroke"
              >
                C{i + 1}
              </text>
            )}
            {width * scale > 50 && (
              <text x={(start + x) / 2} y="-8" textAnchor="middle">
                {width}″
              </text>
            )}
          </g>
        );
      })}
      <text x={W / 2} y="-29" textAnchor="middle">
        {w}″ run
      </text>
      <text x={W + 9} y={D / 2 + 4}>
        {d}″ case
      </text>
      <text x={W + 9} y={R - 2}>
        {r}″ room
      </text>
      <text x={W / 2} y={R + 24} textAnchor="middle">
        {h}″ high
      </text>
      <text x={W / 2} y={R + 42} textAnchor="middle">
        Verify on site
      </text>
      {markerRef && <CameraMarker markerRef={markerRef} size={1} />}
    </svg>
  );
}

type View = "plan" | "walk" | "split";
const VIEWS: Array<[View, string]> = [
  ["plan", "Floor plan"],
  ["walk", "3D walkthrough"],
  ["split", "Split view"],
];

/** The saved layout as a floor plan, a guided 3D walkthrough, or both side by side, with its design review. */
export function Presentation({
  scene,
  desktop = false,
  downloads = true,
}: {
  scene: Scene;
  desktop?: boolean;
  downloads?: boolean;
}) {
  const [view, setView] = useState<View>("plan");
  const host = useRef<HTMLDivElement>(null);
  const marker = useRef<SVGGElement>(null);
  const { run, box, front } = scene;
  const sizes = useMemo(() => widths(run), [run]);
  const scale = planScale(run);
  const follow = useCallback(
    (cam: Cam) => {
      marker.current?.setAttribute("transform", markerTransform(cam, scale, run));
      marker.current?.setAttribute("visibility", "visible");
    },
    [scale, run],
  );
  const plan = (
    <div ref={host} className="vw-plan">
      <Plan run={run} color={box.color} markerRef={view === "split" ? marker : undefined} />
    </div>
  );
  const walk = (
    <Suspense fallback={<p>Loading 3D…</p>}>
      <Room scene={scene} downloads={downloads} minimap={view !== "split"} onCamera={view === "split" ? follow : undefined} />
    </Suspense>
  );
  return (
    <section className="studio-panel vw space-y-4">
      <div className="vw-toolbar">
        <div className="vw-tabs" role="group" aria-label="Presentation view">
          {VIEWS.map(([id, label]) => (
            <button key={id} type="button" className={btnQuiet} aria-pressed={view === id} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </div>
        <span className="vw-dims">
          {inches(run.width)}″ W × {inches(run.height)}″ H × {inches(run.depth)}″ D
        </span>
      </div>
      {view === "plan" ? plan : view === "walk" ? walk : (
        <div className="vw-split">
          {plan}
          {walk}
        </div>
      )}
      <section className="vw-review" aria-label="Design review">
        <h3>Design review</h3>
        <dl>
          <div>
            <dt>Overall</dt>
            <dd>
              {inches(run.width)}″ wide, {inches(run.height)}″ high, {inches(run.depth)}″ deep
              {run.doors ? " plus " + inches(run.thickness) + "″ door depth" : ""}
            </dd>
          </div>
          <div>
            <dt>Cabinets</dt>
            <dd>{sizes.map((size, i) => "C" + (i + 1) + " " + inches(size) + "″").join(", ")}</dd>
          </div>
          <div>
            <dt>Construction</dt>
            <dd>
              {run.shelves === 0 ? "No shelves" : `${run.shelves} ${run.shelves === 1 ? "shelf" : "shelves"} per cabinet`} ·{" "}
              {run.doors ? "Doors" : "Open fronts"} · {inches(run.thickness)}″ boards
            </dd>
          </div>
          {[box, ...(run.doors ? [front] : [])].map((f, i) => (
            <div key={i}>
              <dt>{i ? "Doors" : "Cabinets"}</dt>
              <dd className="vw-finish">
                <span className="vw-swatch" style={{ background: f.color }} />
                {f.name}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-mute">Confirm field dimensions and clearances.</p>
      </section>
      <div className="flex flex-wrap gap-2">
        {view !== "walk" && downloads && (
          <button
            className={btnQuiet}
            type="button"
            onClick={() => {
              // The camera marker belongs on screen only, and the saved file must stand alone.
              const copy = host.current!.querySelector("svg")!.cloneNode(true) as SVGElement;
              copy.querySelectorAll("[data-camera-marker]").forEach((node) => node.remove());
              downloadText("cabinet-plan.svg", copy.outerHTML, "image/svg+xml");
            }}
          >
            Save floor plan
          </button>
        )}
        {desktop && downloads && <>
          <button type="button" className={btnQuiet} onClick={() => downloadText("cabinet-run.FCMacro", cadScript(run,"freecad"), "text/plain")}>FreeCAD macro</button>
          <button type="button" className={btnQuiet} onClick={() => downloadText("cabinet-run.py", cadScript(run,"blender"), "text/x-python")}>Blender script</button>
        </>}
        {desktop && downloads && (
          <button
            className={btnQuiet}
            type="button"
            onClick={() =>
              downloadText(
                "cabinet-scene.json",
                JSON.stringify({ version: 1, units: "in", ...scene, panels: panels(run) }),
                "application/json",
              )
            }
          >
            Export for Cabinet Studio Desktop
          </button>
        )}
      </div>
      {desktop && (
        <p className="text-sm text-mute">
          In Cabinet Studio Desktop, select Choose scene &amp; render and open the downloaded JSON file. Blender
          saves the PNG on your computer.
        </p>
      )}
    </section>
  );
}
