import { useEffect, useRef, useState } from "react";
import { panels, type Scene } from "./design";
import { btnQuiet } from "../ui/cls";

export default function Room({ scene, downloads = true }: { scene: Scene; downloads?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [position, setPosition] = useState(50);
  const [distance, setDistance] = useState(75);
  const latest = useRef({ position, distance });
  latest.current = { position, distance };
  const move = useRef<(p: number, d: number) => void>(() => {});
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
        const camera = new T.PerspectiveCamera(54, 1, 0.05, 6000);
        const { width: w, height: h, depth: d, roomDepth } = scene.run;
        const objects: InstanceType<typeof T.Mesh>[] = [];
        function block(
          x: number,
          y: number,
          z: number,
          width: number,
          height: number,
          depth: number,
          color: string,
        ) {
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
        let { position: along, distance: back } = latest.current;
        const draw = () => {
          const x = (w * along) / 100;
          camera.position.set(
            x,
            Math.min(61, h * 0.7 + 12),
            d + scene.run.thickness + 1 + ((roomDepth - d - scene.run.thickness - 1) * back) / 100,
          );
          camera.lookAt(x * 0.42 + w * 0.29, h * 0.46, d * 0.7);
          renderer.render(world, camera);
        };
        move.current = (p, b) => {
          along = p;
          back = b;
          draw();
        };
        const observer = new ResizeObserver(() => {
          if (!target.clientWidth) return;
          renderer.setSize(target.clientWidth, target.clientHeight);
          camera.aspect = target.clientWidth / target.clientHeight;
          camera.updateProjectionMatrix();
          draw();
        });
        observer.observe(target);
        dispose = () => {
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
  }, [scene]);
  useEffect(() => move.current(position, distance), [position, distance, scene]);
  if (unavailable)
    return <p>3D needs WebGL. Use the floor plan or open this link on a device with graphics acceleration.</p>;
  return (
    <div className="space-y-3">
      <div className="room" ref={host} aria-label="Cabinet walkthrough" role="img" />
      <div className="flex flex-wrap gap-4 items-center text-sm">
        <label className="grid flex-1">
          Walk left or right
          <input type="range" value={position} onChange={(e) => setPosition(+e.target.value)} />
        </label>
        <label className="grid flex-1">
          Step back
          <input type="range" value={distance} onChange={(e) => setDistance(+e.target.value)} />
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
