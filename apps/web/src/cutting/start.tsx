import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PortalHeader } from "../job/SignOff";
import { btnPrimary, btnQuiet } from "../ui/cls";
import "../styles.css";
import "../studio.css";
import { GuideViews } from "./GuideViews";
import { makePlan, type Snapshot } from "./plan";
import { loadGuide } from "./saved";
import { validSeconds } from "./useGuide";

const root = createRoot(document.getElementById("root")!);
const show = (children: ReactNode) =>
  root.render(
    <StrictMode>
      <main className="ss-ui mx-auto max-w-[1232px] space-y-5 p-5">
        <PortalHeader subtitle="Cut guide" />
        {children}
      </main>
    </StrictMode>,
  );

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
    if (validSeconds(seconds)) localStorage.setItem(key + "-interval", String(seconds));
  } catch {
    // Invalid or unavailable local storage does not prevent viewing a plan.
  }
}

/** Fragment keys stay in the browser. The signed-in workspace supplies the session. */
async function openGuide(): Promise<{ id: string; snapshot: Snapshot }> {
  const match = /^#([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/.exec(location.hash.split("~")[0]);
  if (!match) throw new Error("Missing link");
  const [, id, secret] = match;
  return { id, snapshot: await loadGuide(id, secret) };
}

async function start() {
  show(<h1 className="text-2xl font-semibold">Opening cut guide…</h1>);
  try {
    const { id, snapshot } = await openGuide();
    const plan = makePlan(snapshot);
    const [fragment, progress] = location.hash.split("~");
    if (progress && progress.length < 32000) {
      history.replaceState(null, "", location.pathname + location.search + fragment);
      offerProgress(plan, id, progress);
    }
    document.title = plan.title + " · Cut guide";
    show(
      <>
        <h1 className="text-2xl font-semibold">{plan.title}</h1>
        <GuideViews projectId="" snapshot={snapshot} saved={{ id }} />
      </>,
    );
  } catch {
    show(
      <>
        <h1 className="text-2xl font-semibold">Couldn’t open this cut guide</h1>
        <p>This private link may have changed. Sign in and open the saved plan from your project.</p>
        <div className="flex flex-wrap gap-2">
          <a className={btnPrimary} href="/">
            Go to sign in
          </a>
          <button type="button" className={btnQuiet} onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      </>,
    );
  }
}
window.addEventListener("hashchange", () => location.reload());
void start();
