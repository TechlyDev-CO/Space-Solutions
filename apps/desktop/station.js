const $ = (id) => document.getElementById(id);
function element(tag, text, cls = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function button(label, fn, primary = false) {
  const node = element("button", label, primary ? "primary" : "");
  node.onclick = fn;
  return node;
}
async function refresh() {
  const { url, tools, paths, signedIn } = await station("info");
  $("host").textContent = url ? new URL(url).hostname : "Local mode";
  $("refresh").hidden = $("logout").hidden = !signedIn;
  $("guide").hidden = $("setup").hidden = signedIn;
  $("signin").hidden = !url;
  $("tools").replaceChildren();
  for (const name of tools) {
    const row = element("div", "", "row");
    row.append(element("strong", name));
    if (paths[name]) row.append(button("Open", () => run("open", name)));
    const choose = button(paths[name] ? "Change" : "Set up", () => run("choose", name));
    choose.title = paths[name] || "Choose a local executable";
    row.append(choose);
    $("tools").append(row);
  }
  $("items").replaceChildren();
  if (!signedIn) return;
  const items = (await station("list")).filter(
    (job) => job.state !== "done" && (job.ticket || (job.state === "queued" && (!job.assigned || job.forMe))),
  );
  if (!items.length)
    $("items").append(element("article", "You’re caught up. New tasks from the web will appear here when you refresh."));
  for (const job of items) {
    const { id, ticket } = job;
    const card = element("article");
    const note = element("input", "");
    note.maxLength = 500;
    note.placeholder = "Completion note (optional)";
    note.setAttribute("aria-label", "Completion note");
    const change = (action) => () => run("change", { id, ticket, action, note: note.value });
    const row = element("div", "", "row");
    card.append(
      element(
        "small",
        [job.kind.toUpperCase(), ticket ? "In progress" : "Ready", job.due && "Due " + job.due]
          .filter(Boolean)
          .join("  ·  "),
      ),
      element("h2", job.title),
      element("strong", job.shop + " / " + job.project),
      element("small", job.member ? "Project team" : "Assigned task only"),
      element("p", job.brief),
    );
    if (!ticket) row.append(button("Start task", change("take"), true));
    else {
      card.append(note);
      if (job.hasScene) row.append(button("Render with Blender", change("render"), true));
      if (["plan", "render"].includes(job.kind))
        row.append(button("Choose exported image", change("upload"), !job.hasScene));
      else row.append(button("Mark complete", change("finish"), true));
      row.append(button("Release", change("release")));
    }
    card.append(row);
    $("items").append(card);
  }
}
onRendering((active) => {
  $("cancel").hidden = !active;
  $("cancel").disabled = !active;
});
$("cancel").onclick = async () => {
  $("cancel").disabled = true;
  $("status").textContent = "Stopping Blender…";
  try {
    await station("cancelRender");
  } catch (error) {
    $("status").textContent = error.message;
    $("cancel").disabled = false;
  }
};
let busy = false;
async function run(key, payload) {
  if (busy) return;
  busy = true;
  const rendering = key === "offline" || payload?.action === "render";
  $("status").textContent = rendering ? "Rendering on this computer. Keep this window open…" : "Working…";
  document.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const result = key === "refresh" ? null : await station(key, payload);
    if (key !== "open" && key !== "offline" && result !== false) await refresh();
    $("status").textContent = key === "offline" && result ? "Saved to " + result : result === true ? "Project updated." : "";
  } catch (error) {
    $("status").textContent = error.message;
  } finally {
    busy = false;
    document.querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
}
for (const key of ["connect", "refresh", "offline", "logout"]) $(key).onclick = () => run(key);
$("signin").onsubmit = (event) => {
  event.preventDefault();
  const password = $("password").value;
  $("password").value = "";
  run("login", { email: $("email").value.trim(), password });
};
run("refresh");
