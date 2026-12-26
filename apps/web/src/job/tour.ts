import { checkRun, widths, type RunDesign } from "./design";

// Camera maths for the guided walkthrough. All distances are inches, with the origin at the
// left wall, floor and back wall, and positive z facing the viewer (see design.ts).
export type Vec = [number, number, number];

/** Where the camera sits and what it frames. `fit` is the world width and height to keep in view. */
export interface Pose {
  eye: Vec;
  look: Vec;
  up: Vec;
  fit?: [number, number];
  /** Cabinet volume to frame, starting at the back wall and floor. */
  bounds?: Vec;
  left?: number;
}
/** A resolved camera, with a concrete vertical field of view in degrees. */
export interface Cam {
  eye: Vec;
  look: Vec;
  up: Vec;
  fov: number;
}
export interface Stop {
  id: string;
  title: string;
  detail: string;
  /** Short camera readout shown on the stage. */
  cam: string;
  pose: Pose;
}

export const DEFAULT_FOV = 54;
const UP: Vec = [0, 1, 0];
const deg = (rad: number) => (rad * 180) / Math.PI;

export const eyeHeight = (run: RunDesign) => Math.min(61, run.height * 0.7 + 12);
export const inches = (n: number) => String(Number(n.toFixed(3)));

/** The free camera: left/right along the run and back from it, both as 0–100 percentages. */
export function freePose(run: RunDesign, along: number, back: number): Pose {
  const { width: w, height: h, depth: d, roomDepth, thickness } = run;
  const x = (w * along) / 100;
  return {
    eye: [x, eyeHeight(run), d + thickness + 1 + ((roomDepth - d - thickness - 1) * back) / 100],
    look: [x * 0.42 + w * 0.29, h * 0.46, d * 0.7],
    up: UP,
  };
}

/** Rotate around the cabinet center without crossing the back wall. */
export function orbitPose(run: RunDesign, degrees: number): Pose {
  const { width, height, depth } = run;
  const radius = Math.max(width, height, depth) * 1.45;
  const theta = (degrees * Math.PI) / 180;
  const look: Vec = [width / 2, height / 2, depth / 2];
  return {
    eye: [look[0] + radius * Math.sin(theta), look[1], look[2] + radius * Math.cos(theta)],
    look,
    up: UP,
    bounds: [width, height, depth + (run.doors ? run.thickness : 0)],
    fit: [(width * Math.cos(theta) + depth * Math.abs(Math.sin(theta))) * 1.4, height * 1.5],
  };
}

/** Vertical field of view that frames the pose's `fit` box at the viewer's aspect ratio. */
export function resolveFov(pose: Pose, aspect: number): number {
  if (!pose.fit) return DEFAULT_FOV;
  const dist = Math.hypot(pose.look[0] - pose.eye[0], pose.look[1] - pose.eye[1], pose.look[2] - pose.eye[2]);
  if (dist <= 0 || !(aspect > 0)) return DEFAULT_FOV;
  const byHeight = 2 * Math.atan(pose.fit[1] / 2 / dist);
  const byWidth = 2 * Math.atan(pose.fit[0] / 2 / dist / aspect);
  return Math.min(80, Math.max(30, deg(Math.max(byHeight, byWidth))));
}

export function resolveCam(pose: Pose, aspect: number): Cam {
  const eye: Vec = [...pose.eye];
  const fov = resolveFov(pose, aspect);
  if (pose.fit && aspect > 0) {
    const delta = eye.map((v, i) => v - pose.look[i]);
    const dist = Math.hypot(...delta);
    const tangent = Math.tan(fov * Math.PI / 360);
    let required = Math.max(pose.fit[0] / aspect, pose.fit[1]) / (2 * tangent);
    if (pose.bounds && dist > 0) {
      const [width, height, depth] = pose.bounds;
      const left = pose.left ?? 0;
      // All volume views use world Y as up. Project each corner onto the camera axes,
      // including its distance toward the eye, before moving back along the view ray.
      const [nx, ny, nz] = delta.map((v) => v / dist);
      const horizontal = Math.hypot(nx, nz);
      const rx = nz / horizontal, rz = -nx / horizontal;
      for (const x of [left, left + width]) for (const y of [0, height]) for (const z of [0, depth]) {
        const dx = x - pose.look[0], dy = y - pose.look[1], dz = z - pose.look[2];
        const towardEye = nx * dx + ny * dy + nz * dz;
        const across = rx * dx + rz * dz;
        const vertical = horizontal * dy - ny * (nx * dx + nz * dz) / horizontal;
        required = Math.max(required, towardEye + 1.05 * Math.max(Math.abs(across) / aspect, Math.abs(vertical)) / tangent);
      }
    }
    if (dist > 0 && required > dist) {
      for (let i = 0; i < 3; i++) eye[i] = pose.look[i] + delta[i] * required / dist;
    }
  }
  return { eye, look: [...pose.look], up: [...pose.up], fov };
}

export function mixCam(a: Cam, b: Cam, k: number): Cam {
  const mix = (p: Vec, q: Vec): Vec => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return { eye: mix(a.eye, b.eye), look: mix(a.look, b.look), up: mix(a.up, b.up), fov: a.fov + (b.fov - a.fov) * k };
}

/** Where the camera points on the floor plan, in degrees clockwise from the back wall. */
export function heading(cam: Pick<Cam, "eye" | "look">): number {
  const dx = cam.look[0] - cam.eye[0];
  const dz = cam.look[2] - cam.eye[2];
  return Math.hypot(dx, dz) < 1e-6 ? 0 : deg(Math.atan2(dx, -dz));
}

/** Screen scale used by the floor plan drawing. */
export const planScale = (run: RunDesign) => Math.min(620 / run.width, 360 / run.roomDepth);

/** SVG transform that places the camera marker on a plan drawn at `scale` units per inch. */
export function markerTransform(cam: Pick<Cam, "eye" | "look">, scale: number, run: RunDesign) {
  // Put off-plan viewpoints on the nearest room edge, retaining their true direction.
  const x = Math.max(0, Math.min(run.width, cam.eye[0]));
  const z = Math.max(0, Math.min(run.roomDepth, cam.eye[2]));
  return `translate(${x * scale} ${z * scale}) rotate(${heading(cam)})`;
}

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/**
 * Guided stops generated from the design itself: the whole run, each cabinet (or the first,
 * middle and last when there are many), an angle from the end of the run, and a view from above.
 * Returns nothing for a layout that fails validation, so a bad shared scene cannot crash the viewer.
 */
export function tourStops(run: RunDesign): Stop[] {
  if (checkRun(run)) return [];
  const { width: w, height: h, depth: d, roomDepth: r, thickness: t, shelves, doors } = run;
  const eyeY = eyeHeight(run);
  const front = Math.min(d + t + 1, r);
  const span = Math.max(r - front, 0);
  const eyeLabel = `Eye ${Math.round(eyeY)}″`;
  const sizes = widths(run);
  const stops: Stop[] = [];
  const add = (stop: Omit<Stop, "cam"> & { cam?: string }) =>
    stops.push({ ...stop, cam: `CAM ${String(stops.length + 1).padStart(2, "0")} · ${stop.cam ?? eyeLabel}` });

  add({
    id: "overview",
    title: "Whole run",
    detail: `${plural(sizes.length, "cabinet")} across ${inches(w)}″, ${inches(h)}″ high and ${inches(d)}″ deep${
      doors ? " with doors" : ""
    }.`,
    pose: {
      eye: [w / 2, eyeY, front + span * 0.95],
      look: [w / 2, h * 0.48, d * 0.5],
      up: UP,
      fit: [w * 1.12, h * 1.2],
      bounds: [w, h, d + (doors ? t : 0)],
    },
  });

  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((sum, n) => sum + n, 0));
  const bays =
    sizes.length <= 5
      ? sizes.map((_, i) => i)
      : [...new Set([0, Math.floor((sizes.length - 1) / 2), sizes.length - 1])];
  for (const i of bays) {
    const cx = starts[i] + sizes[i] / 2;
    add({
      id: "bay-" + i,
      title: `Cabinet C${i + 1}`,
      detail: `${inches(sizes[i])}″ wide · ${shelves === 0 ? "no shelves" : plural(shelves, "shelf", "shelves")} · ${
        doors ? "with door" : "open front"
      }.`,
      pose: {
        eye: [cx, eyeY, front + span * 0.55],
        look: [cx, h * 0.5, d * 0.5],
        up: UP,
        left: starts[i],
        bounds: [sizes[i], h, d + (doors ? t : 0)],
        fit: [Math.max(sizes[i] * 1.4, 30), h * 1.2],
      },
    });
  }

  add({
    id: "angle",
    title: "Angle from the right",
    detail: `Shows the ${inches(d)}″ case depth${doors ? ` and ${inches(t)}″ door thickness` : ""} from the right-hand end.`,
    pose: {
      eye: [w + r * 0.45, eyeY, front + span * 0.85],
      look: [w * 0.4, h * 0.45, d * 0.35],
      up: UP,
      bounds: [w, h, d + (doors ? t : 0)],
      fit: [w * 0.9, h * 1.2],
    },
  });

  add({
    id: "overhead",
    title: "From above",
    detail: `Looking straight down on the ${inches(d)}″ case in a ${inches(r)}″ deep room. Verify clearances on site.`,
    cam: "Overhead",
    pose: {
      eye: [w / 2, h + Math.max(w * 0.8, r), r / 2],
      look: [w / 2, h, r / 2],
      up: [0, 0, -1],
      fit: [w * 1.1, r * 1.1],
    },
  });
  return stops;
}
