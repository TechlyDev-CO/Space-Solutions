import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile, stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function connection({ url, key }) {
  if (
    typeof url !== "string" ||
    !/^https:\/\/[a-z0-9-]+\.backend\.amplify\.app\/?$/.test(url) ||
    typeof key !== "string" ||
    !key.trim() ||
    key.length > 4096
  )
    throw Error("Choose a connection file from the Work page.");
  return { url: new URL(url).origin, key };
}

export async function readJSON(file) {
  if ((await stat(file)).size > 512000) throw Error("Choose a file under 512 KB.");
  return JSON.parse(await readFile(file, "utf8"));
}

export async function render(
  scene,
  blender,
  root,
  script = fileURLToPath(new URL("render_cabinets.py", import.meta.url)),
  signal,
) {
  if (
    scene?.version !== 1 ||
    scene.units !== "in" ||
    !Array.isArray(scene.panels) ||
    !scene.panels.length ||
    scene.panels.length > 500 ||
    Buffer.byteLength(JSON.stringify(scene)) > 512000
  )
    throw Error("Choose a Cabinet Studio scene under 512 KB.");
  await mkdir(root, { recursive: true });
  const folder = await mkdtemp(join(root, "Render-"));
  const source = join(folder, "scene.json"),
    output = join(folder, "preview.png");
  await writeFile(source, JSON.stringify(scene));
  const cancelled = () => Error("Render cancelled. No preview was sent.");
  if (signal?.aborted) throw cancelled();
  await new Promise((resolve, reject) => {
    const task = spawn(
      blender,
      ["--background", "--factory-startup", "--python-exit-code", "1", "--python", script, "--", source, output],
      { shell: false, stdio: "ignore", windowsHide: true },
    );
    let timer;
    let failed = false;
    function stop() {
      task.kill("SIGTERM");
      timer = setTimeout(() => {
        if (task.exitCode === null && task.signalCode === null) task.kill("SIGKILL");
      }, 2000);
    }
    signal?.addEventListener("abort", stop, { once: true });
    // A kill request may emit an error while the process is still alive. Only close unlocks the workstation.
    task.on("error", () => {
      failed = true;
    });
    task.once("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted) reject(cancelled());
      else if (failed) reject(Error("Could not start Blender. Choose its executable under Local tools."));
      else if (code !== 0) reject(Error("Blender stopped. Check the scene and your Blender installation."));
      else resolve();
    });
  });
  const result = await stat(output).catch(() => null);
  if (signal?.aborted) throw cancelled();
  if (!result?.isFile() || !result.size) throw Error("Blender produced no image. The task is still open.");
  return output;
}

export function compress(image) {
  if (image.isEmpty()) throw Error("Choose a valid PNG or JPEG.");
  const { width, height } = image.getSize();
  for (const limit of [1600, 1200, 900, 640]) {
    const ratio = Math.min(1, limit / Math.max(width, height));
    const scaled =
      ratio === 1
        ? image
        : image.resize({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) });
    for (const quality of [86, 72, 55]) {
      const data = "data:image/jpeg;base64," + scaled.toJPEG(quality).toString("base64");
      if (data.length <= 400000) return data;
    }
  }
  throw Error("Choose a smaller preview.");
}
