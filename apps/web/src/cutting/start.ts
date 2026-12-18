import { getBackend } from "../backend";
import { makePlan, type Snapshot } from "./plan";
import { mountGuide } from "./player";
import shell from "./shell.html?raw";
import "./player.css";

const root = document.getElementById("root")!;
function bytes(base64: string) {
  return Uint8Array.from(atob(base64.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

// A previous viewer on another origin can offer a one-time checklist import.
// Never change a checklist silently, or replace checks already made here.
function offerProgress(plan: ReturnType<typeof makePlan>, id: string, value: string) {
  try {
    const key = "cabinet-guide:" + id;
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved?.done?.length) return;
    const { done, sheet, step, seconds } = JSON.parse(atob(value));
    if (!Array.isArray(done) || !Number.isInteger(sheet) || !Number.isInteger(step) || !plan.sheets[sheet]?.cuts[step])
      return;
    const checked = plan.sheets
      .flatMap((s, i) => s.cuts.map((_, j) => i + "-" + j))
      .filter((item) => done.includes(item));
    if (
      !checked.length ||
      !confirm(
        "Import " +
          checked.length +
          " checked cuts from your previous guide? Verify them against the pieces at the saw.",
      )
    )
      return;
    localStorage.setItem(key, JSON.stringify({ done: checked, sheet, step }));
    if (Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600)
      localStorage.setItem(key + "-interval", String(seconds));
  } catch {
    // Invalid or unavailable local storage does not prevent viewing a plan.
  }
}

async function openGuide(): Promise<{ id: string; snapshot: Snapshot }> {
  if (location.hash === "#local" && window.parent !== window) {
    // Only the same-origin workspace can supply an unsaved plan. No upload or
    // persistent copy of project data is needed to use the player.
    const { snapshot, projectId } = await new Promise<{ snapshot: Snapshot; projectId: string }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Workspace unavailable")), 10000);
      function receive(event: MessageEvent) {
        if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== "cut-plan")
          return;
        clearTimeout(timeout);
        window.removeEventListener("message", receive);
        resolve(event.data);
      }
      window.addEventListener("message", receive);
      window.parent.postMessage("cut-guide-ready", location.origin);
    });
    const data = new TextEncoder().encode(JSON.stringify([projectId, snapshot.sheets, snapshot.kerf, snapshot.trim]));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    return { id: btoa(String.fromCharCode(...digest)), snapshot };
  }
  // Fragment keys stay in the browser. The anonymous RPC accepts just the ID.
  const match = /^#([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/.exec(
    location.hash.split("~")[0],
  );
  if (!match) throw new Error("Missing link");
  const [, id, secret] = match;
  const backend = getBackend();
  if (!backend) throw new Error("Backend unavailable");
  const { data, error } = await backend.rpc("read_cut_guide", { tok: id });
  if (error || typeof data !== "string") throw new Error("Guide unavailable");
  const packet = bytes(data);
  const key = await crypto.subtle.importKey("raw", bytes(secret), "AES-GCM", false, ["decrypt"]);
  const json = await crypto.subtle.decrypt({ name: "AES-GCM", iv: packet.slice(0, 12) }, key, packet.slice(12));
  return { id, snapshot: JSON.parse(new TextDecoder().decode(json)) };
}

function download(id: string, name: string, type: string, content?: string) {
  if (!content) return;
  const link = document.getElementById(id) as HTMLAnchorElement;
  link.href = URL.createObjectURL(new Blob([bytes(content)], { type }));
  link.download = name;
  link.hidden = false;
}

async function start() {
  root.innerHTML = "<main><h1>Opening cut guide…</h1></main>";
  try {
    const { id, snapshot } = await openGuide();
    const plan = makePlan(snapshot);
    const [fragment, progress] = location.hash.split("~");
    if (progress && progress.length < 32000 && fragment !== "#local") {
      history.replaceState(null, "", location.pathname + location.search + fragment);
      offerProgress(plan, id, progress);
    }
    document.title = plan.title + " · Cut guide";
    root.innerHTML = shell;
    download("pdf", plan.title + " - Cutlist.pdf", "application/pdf", snapshot.pdf);
    download(
      "excel",
      plan.title + " - Cutlist.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      snapshot.excel,
    );
    mountGuide(plan, id);
  } catch {
    root.innerHTML =
      "<main><h1>Couldn’t open this cut guide</h1><p>Check your connection and open the complete link again. If it has been revoked, ask the sender for a new one.</p><button>Try again</button></main>";
    root.querySelector("button")!.onclick = () => location.reload();
  }
}
window.addEventListener("hashchange", () => location.reload());
void start();
