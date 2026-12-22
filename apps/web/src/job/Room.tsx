import Previous from "lucide-react/icons/skip-back";
import Next from "lucide-react/icons/skip-forward";
import Play from "lucide-react/icons/play";
import Pause from "lucide-react/icons/pause";
import { useEffect, useMemo, useRef, useState } from "react";
import { panels, type Scene } from "./design";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { Minimap } from "./Minimap";
import {
  DEFAULT_FOV,
  orbitPose,
  freePose,
  markerTransform,
  mixCam,
  resolveCam,
  tourStops,
  type Cam,
  type Pose,
} from "./tour";
import "./viewer.css";

const TRAVEL_MS = 1100;
const DWELL_MS = 4600;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function Room({
  scene: given,
  downloads = true,
  minimap = true,
  onCamera,
}: {
  scene: Scene;
  downloads?: boolean;
  /** Draw the corner minimap. The split view shows the camera on the floor plan instead. */
  minimap?: boolean;
  /** Called with every camera move so another drawing can follow the camera. */
  onCamera?: (cam: Cam) => void;
}) {
  // Callers often rebuild an equal scene on each render. Only a real change rebuilds the 3D view.
  const key = JSON.stringify(given);
  const scene = useMemo(() => given, [key]);
  const stops = useMemo(() => tourStops(scene.run), [scene]);
  const host = useRef<HTMLDivElement>(null);
  const marker = useRef<SVGGElement>(null);
  const report = useRef(onCamera);
  report.current = onCamera;
  const [inside, setInside] = useState(false);
  const [angle, setAngle] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [position, setPosition] = useState(50);
  const [distance, setDistance] = useState(75);
  const [active, setActive] = useState<number | null>(stops.length ? 0 : null);
  const [playing, setPlaying] = useState(false);
  const current = stops[active ?? -1] as (typeof stops)[number] | undefined;
  const latest = useRef({ pose: null as Pose | null });
  latest.current.pose =
    current?.pose ?? (angle != null ? orbitPose(scene.run, angle) : freePose(scene.run, position, distance));
  const move = useRef<(pose: Pose, animate: boolean) => void>(() => {});

  useEffect(() => {
    // A different layout may have fewer stops.
    if (active !== null && active >= stops.length) setActive(stops.length ? 0 : null);
  }, [stops, active]);

  useEffect(() => {
    const target = host.current!;
    let cancel = false;
    let dispose = () => {};
    void import("three")
      .then((T) => {
        if (cancel) return;
        const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = T.PCFSoftShadowMap;
        target.appendChild(renderer.domElement);
        const world = new T.Scene();
        world.background = new T.Color("#edece5");
        const camera = new T.PerspectiveCamera(DEFAULT_FOV, 1, 0.05, 6000);
        const { width: w, height: h, depth: d, roomDepth } = scene.run;
        const objects: InstanceType<typeof T.Mesh>[] = [];
        function block(x: number, y: number, z: number, width: number, height: number, depth: number, color: string) {
          const mesh = new T.Mesh(
            new T.BoxGeometry(width, height, depth),
            new T.MeshStandardMaterial({ color, roughness: 0.64 }),
          );
          mesh.position.set(x, y, z);
          mesh.castShadow = mesh.receiveShadow = true;
          objects.push(mesh);
          world.add(mesh);
        }
        block(w / 2, -0.5, roomDepth / 2, w + 100, 1, roomDepth, "#bf9f7d");
        block(w / 2, 120, -0.6, w + 100, 240, 1, "#e7e5df");
        for (const p of panels(scene.run)) {
          const front = p.section === "doors";
          if (front && inside) continue;
          block(p.x, p.y, p.z, p.w, p.h, p.d, front ? scene.front.color : scene.box.color);
        }
        world.add(new T.HemisphereLight(0xfffaf0, 0xb3ada1, 1.9));
        const key = new T.DirectionalLight(0xfff6e5, 2.5);
        key.position.set(-w / 2, h + 70, d + 65);
        key.target.position.set(w / 2, h / 2, d / 2);
        key.castShadow = true;
        const size = Math.max(w, h, d) + 20;
        Object.assign(key.shadow.camera, {
          left: -size,
          right: size,
          top: size,
          bottom: -size,
          far: 5 * size + 500,
        });
        key.shadow.mapSize.set(2048, 2048);
        key.shadow.normalBias = 0.05;
        world.add(key, key.target);

        let cam: Cam = resolveCam(latest.current.pose!, 1);
        let frame = 0;
        const draw = () => {
          camera.position.set(...cam.eye);
          camera.up.set(...cam.up);
          camera.fov = cam.fov;
          camera.updateProjectionMatrix();
          camera.lookAt(...cam.look);
          renderer.render(world, camera);
          marker.current?.setAttribute("transform", markerTransform(cam, 1, scene.run));
          marker.current?.setAttribute("visibility", "visible");
          report.current?.(cam);
        };
        move.current = (pose, animate) => {
          cancelAnimationFrame(frame);
          const to = resolveCam(pose, camera.aspect);
          if (!animate || reduced()) {
            cam = to;
            draw();
            return;
          }
          const from = cam;
          const start = performance.now();
          const step = (now: number) => {
            const k = Math.min(1, (now - start) / TRAVEL_MS);
            cam = mixCam(from, to, k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
            draw();
            if (k < 1) frame = requestAnimationFrame(step);
          };
          frame = requestAnimationFrame(step);
        };
        const observer = new ResizeObserver(() => {
          if (!target.clientWidth) return;
          renderer.setSize(target.clientWidth, target.clientHeight);
          camera.aspect = target.clientWidth / target.clientHeight;
          move.current(latest.current.pose!, false);
        });
        observer.observe(target);
        dispose = () => {
          cancelAnimationFrame(frame);
          observer.disconnect();
          move.current = () => {};
          objects.forEach((mesh) => {
            mesh.geometry.dispose();
            (mesh.material as InstanceType<typeof T.Material>).dispose();
          });
          key.shadow.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      })
      .catch(() => {
        if (!cancel) setUnavailable(true);
      });
    return () => {
      cancel = true;
      dispose();
    };
  }, [scene, inside]);

  // Free controls take over from the tour immediately; a stop glides there.
  const lookAround = (along: number, back: number) => {
    setPlaying(false);
    setAngle(null);
    setPosition(along);
    setDistance(back);
    const pose = freePose(scene.run, along, back);
    latest.current.pose = pose;
    move.current(pose, false);
    setActive(null);
  };
  const orbit = (degrees: number) => {
    setPlaying(false);
    setActive(null);
    setAngle(degrees);
    latest.current.pose = orbitPose(scene.run, degrees);
    move.current(latest.current.pose, false);
  };
  const goTo = (index: number) => {
    setAngle(null);
    const next = ((index % stops.length) + stops.length) % stops.length;
    setActive(next);
    latest.current.pose = stops[next].pose;
    move.current(stops[next].pose, true);
  };
  const choose = (index: number) => {
    setPlaying(false);
    goTo(index);
  };

  useEffect(() => {
    if (!playing || !stops.length) return;
    const timer = setTimeout(() => goTo((active ?? -1) + 1), active === null ? 0 : DWELL_MS);
    return () => clearTimeout(timer);
  }, [playing, active, stops]);

  if (unavailable)
    return <p>3D needs WebGL. Use the floor plan or open this link on a device with graphics acceleration.</p>;
  const color = scene.box.color;
  return (
    <div className="vw-room space-y-3">
      <div className="vw-stage">
        <div className="room" ref={host} aria-label="Cabinet walkthrough" role="img" />
        <span className="vw-cam">{current ? current.cam : angle != null ? "Orbit · " + angle + "°" : "Free view"}</span>
        {minimap && (
          <div className="vw-minimap-box">
            <Minimap run={scene.run} color={color} markerRef={marker} />
            <span>Minimap</span>
          </div>
        )}
        {current && (
          <div className="vw-caption">
            <strong>{current.title}</strong>
            <p>{current.detail}</p>
          </div>
        )}
      </div>
      {stops.length > 0 && (
        <>
          <div className="vw-transport" role="group" aria-label="Guided tour">
            <button
              type="button"
              className={btnQuiet}
              aria-label="Previous stop"
              onClick={() => choose((active ?? 0) - 1)}
            >
              <Previous aria-hidden size={17} />
              <span>Previous stop</span>
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                if (playing) setPlaying(false);
                else {
                  setPlaying(true);
                  if (active === null) goTo(0);
                }
              }}
            >
              {playing ? <Pause size={17} /> : <Play size={17} />}
              {playing ? "Pause tour" : "Play tour"}
            </button>
            <button
              type="button"
              className={btnQuiet}
              aria-label="Next stop"
              onClick={() => choose((active ?? -1) + 1)}
            >
              <Next aria-hidden size={17} />
              <span>Next stop</span>
            </button>
            <span className="vw-progress">
              {active === null ? "Free view" : `Stop ${active + 1} of ${stops.length}`}
            </span>
          </div>
          <p className="sr-only" aria-live="polite">
            {current ? `Stop ${active! + 1} of ${stops.length}: ${current.title}. ${current.detail}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className={btnQuiet} aria-pressed={angle === 0} onClick={() => orbit(0)}>
              Front
            </button>
            {scene.run.doors && (
              <button type="button" className={btnQuiet} aria-pressed={inside} onClick={() => setInside(!inside)}>
                {inside ? "Show doors" : "Inside"}
              </button>
            )}
            <label className="flex flex-1 items-center gap-2">
              Orbit
              <input
                className="min-w-24 flex-1"
                type="range"
                min={-75}
                max={75}
                value={angle ?? 0}
                onChange={(event) => orbit(event.target.valueAsNumber)}
              />
            </label>
          </div>
          <ol className="vw-stops" aria-label="Camera stops">
            {stops.map((stop, i) => (
              <li key={stop.id}>
                <button type="button" aria-current={i === active ? "step" : undefined} onClick={() => choose(i)}>
                  <span className="vw-stop-n">{i + 1}</span>
                  <span>
                    <strong>{stop.title}</strong>
                    <small>{stop.detail}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="flex flex-wrap gap-4 items-center text-sm">
        <label className="grid flex-1">
          Walk left or right
          <input type="range" value={position} onChange={(e) => lookAround(+e.target.value, distance)} />
        </label>
        <label className="grid flex-1">
          Step back
          <input type="range" value={distance} onChange={(e) => lookAround(position, +e.target.value)} />
        </label>
        {downloads && (
          <button
            type="button"
            className={btnQuiet}
            onClick={() => {
              const canvas = host.current?.querySelector("canvas");
              if (!canvas) return;
              const link = document.createElement("a");
              link.href = canvas.toDataURL();
              link.download = "cabinet-view.png";
              link.click();
            }}
          >
            Save view
          </button>
        )}
      </div>
    </div>
  );
}
