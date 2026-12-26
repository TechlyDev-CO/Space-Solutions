import { bytes,loadGuide } from "./saved";
import { makePlan, type Snapshot } from "./plan";
import { planId } from "./progress";
import { mountGuide, type GuideOptions } from "./player";
import type { PlanMessage } from "./frame";
import shell from "./shell.html?raw";
import "@fontsource-variable/geist";
import "@fontsource-variable/outfit";
import "./player.css";

const root = document.getElementById("root")!;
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

/** Post to the page that holds this guide. */
function tell(message: object) {
  window.parent.postMessage(message, location.origin);
}

/** The guide as part of the cut list: only the sheets or the parts list, as tall as they need. */
function embedded(): GuideOptions["embed"] {
  document.documentElement.classList.add("embed");
  const main = root.querySelector("main")!;
  new ResizeObserver(() => tell({ type: "cut-height", height: Math.ceil(main.getBoundingClientRect().height) })).observe(main);
  window.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== "cut-view") return;
    document.getElementById(event.data.view === "parts" ? "parts" : "sheets")?.click();
  });
  return (at) => tell({ type: "cut-open", at });
}

async function openGuide(): Promise<{ id: string; snapshot: Snapshot; message?: PlanMessage }> {
  if (location.hash === "#local" && window.parent !== window) {
    // Only the same-origin workspace can supply an unsaved plan. No upload or
    // persistent copy of project data is needed to use the player.
    const message = await new Promise<PlanMessage>((resolve, reject) => {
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
    const { snapshot, projectId, progressId } = message;
    if (progressId && /^[a-f0-9-]{36}$/.test(progressId)) return { id: progressId, snapshot, message };
    return { id: await planId(projectId, snapshot), snapshot, message };
  }
  // Fragment keys stay in the browser. The signed-in workspace supplies the session.
  const match = /^#([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/.exec(
    location.hash.split("~")[0],
  );
  if (!match) throw new Error("Missing link");
  const [, id, secret] = match;
  return {id,snapshot:await loadGuide(id,secret)};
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
    const { id, snapshot, message } = await openGuide();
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
    mountGuide(plan, id, {
      layouts: message?.layouts,
      inherited: message?.inherited,
      revised: message?.revised,
      at: message?.at,
      embed: message?.embed ? embedded() : undefined,
      close: () => tell({ type: "cut-close" }),
    });
  } catch {
    root.innerHTML =
      "<main><h1>Couldn’t open this cut guide</h1><p>This private link may have changed. Sign in and open the saved plan from your project.</p><a href='/'>Go to sign in</a> <button>Try again</button></main>";
    root.querySelector("button")!.onclick = () => location.reload();
  }
}
window.addEventListener("hashchange", () => location.reload());
void start();
