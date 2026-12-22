import { lazy, Suspense, useMemo, useRef, useState } from "react";
import type { Material } from "@cabinet-studio/settings";
import type { JobDetails } from "../book";
import { btnQuiet } from "../ui/cls";
import { panels, widths, type Scene, type RunDesign } from "./design";
import { downloadText } from "./money";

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

function Plan({ run, color }: { run: RunDesign; color: string }) {
  const { width: w, depth: d, roomDepth: r, height: h } = run;
  const scale = Math.min(620 / w, 360 / r);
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
      <path d={`M0 ${R}V0H${W}V${R}`} fill="#fafaf8" stroke="#243e36" strokeWidth="4" />
      {list.map((width, i) => {
        const start = x;
        x += width * scale;
        return (
          <g key={i}>
            <rect x={start} y={0} width={width * scale} height={D} fill={color} stroke="#26403a" />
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
    </svg>
  );
}

export function Presentation({
  scene,
  desktop = false,
  downloads = true,
}: {
  scene: Scene;
  desktop?: boolean;
  downloads?: boolean;
}) {
  const [walk, setWalk] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const { run, box, front } = scene;
  const sizes = useMemo(() => widths(run), [run]);
  return (
    <section className="studio-panel space-y-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnQuiet} aria-pressed={!walk} onClick={() => setWalk(false)}>
          Floor plan
        </button>
        <button type="button" className={btnQuiet} aria-pressed={walk} onClick={() => setWalk(true)}>
          3D walkthrough
        </button>
      </div>
      {walk ? (
        <Suspense fallback={<p>Loading 3D…</p>}>
          <Room scene={scene} downloads={downloads} />
        </Suspense>
      ) : (
        <div ref={host}>
          <Plan run={run} color={box.color} />
        </div>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        {[box, ...(run.doors ? [front] : [])].map((f, i) => (
          <span className="inline-flex items-center gap-2" key={i}>
            <span className="size-6 rounded-full border" style={{ background: f.color }} />
            {i ? "Doors" : "Cabinets"} · {f.name}
          </span>
        ))}
      </div>
      <p className="text-sm text-mute">
        Single wall · {sizes.map((size, i) => "C" + (i + 1) + " " + size + "″").join(", ")} · {run.depth}″ deep ×{" "}
        {run.height}″ high{run.doors ? " plus " + run.thickness + "″ door depth" : ""}. Confirm field dimensions
        and clearances.
      </p>
      <div className="flex flex-wrap gap-2">
        {!walk && downloads && (
          <button
            className={btnQuiet}
            type="button"
            onClick={() =>
              downloadText("cabinet-plan.svg", host.current!.querySelector("svg")!.outerHTML, "image/svg+xml")
            }
          >
            Save floor plan
          </button>
        )}
        {desktop && (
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
