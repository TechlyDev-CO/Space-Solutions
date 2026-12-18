// A guide occupies its own document so fullscreen, keyboard and scroll listeners live as long as the view.
export function mountGuide(plan, id) {
  const data = plan.sheets,
    colors = ["#BCDCD2", "#F3D9AF", "#C7D9E9", "#E0E9BC", "#EFD1C3", "#D9D4EB", "#BFDFE5"],
    $ = (id) => document.getElementById(id),
    num = (i) => String(i).padStart(2, "0"),
    f = (n) => String(Number((plan.metric ? n * 0.254 : n / 100).toFixed(plan.metric ? 3 : 6))),
    dim = (r) => f(r[2]) + " × " + f(r[3]),
    key = "cabinet-guide:" + id;
  const total = data.reduce((n, s) => n + s.cuts.length, 0);
  const pieceCount = data.reduce((n, s) => n + s.parts.length, 0);
  const stock = (s) => s.cuts[0].rect;
  const labelText = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  $("title").textContent = plan.title;
  $("stock").textContent = dim(stock(data[0]));
  $("sheetCount").textContent = data.length;
  $("pieceCount").textContent = pieceCount;
  $("cutCount").textContent = total;
  $("yield").textContent = Number(((100 * data.reduce((n, s) => n + s.util, 0)) / data.length).toFixed(2)) + "%";
  $("notice").textContent =
    (plan.metric ? "Millimeters" : "Inches") +
    " · Kerf " +
    f(plan.kerf * 100) +
    (plan.trim ? " · Trim " + f(plan.trim * 100) + " from each edge first." : "") +
    " Confirm units, material, thickness and grain before cutting.";

  let sheetScroll = 0,
    sheet = 0,
    step = 0,
    mode = "sheets",
    done = new Set(),
    storage = true;
  try {
    const old = JSON.parse(localStorage.getItem(key));
    if (data[old?.sheet]?.cuts[old.step] && Array.isArray(old.done)) {
      // Store progress against the source sequence. Rescheduling must never
      // move an existing checkmark to a different physical cut.
      const sourceChecks = new Set(old.done);
      done = new Set(
        data.flatMap((s, i) =>
          s.sourceOrder.flatMap((original, j) => (sourceChecks.has(i + "-" + original) ? [i + "-" + j] : [])),
        ),
      );
      sheet = old.sheet;
      step = data[sheet].sourceOrder.indexOf(old.step);
      mode = "guide";
    }
  } catch {
    storage = false;
  }
  function save() {
    try {
      const sourceChecks = [...done].map((item) => {
        const [i, j] = item.split("-");
        return i + "-" + data[i].sourceOrder[j];
      });
      localStorage.setItem(key, JSON.stringify({ done: sourceChecks, sheet, step: data[sheet].sourceOrder[step] }));
    } catch {
      storage = false;
    }
  }
  const checked = (i, j) => done.has(i + "-" + j);
  function depends(i, j) {
    let t = data[i].cuts[j];
    while (t.ref !== "Stock") {
      const parent = parseInt(t.ref, 10) - 1;
      if (!checked(i, parent)) return parent;
      t = data[i].cuts[parent];
    }
    return -1;
  }
  function undo(i, j) {
    done.delete(i + "-" + j);
    // Any later cut whose input no longer exists must also become waiting.
    for (let k = j + 1; k < data[i].cuts.length; k++) if (checked(i, k) && depends(i, k) >= 0) done.delete(i + "-" + k);
  }
  function stateOf(i, j) {
    if (checked(i, j)) return "Done";
    return depends(i, j) < 0 ? "Ready" : "Waiting";
  }
  function readyCuts(i) {
    return data[i].cuts.map((_, j) => j).filter((j) => stateOf(i, j) === "Ready");
  }
  function nextOpen(i) {
    return readyCuts(i)[0] ?? 0;
  }
  function upcoming() {
    for (let i = sheet; i < data.length; i++) {
      for (let j = i === sheet ? step + 1 : 0; j < data[i].cuts.length; j++) if (!checked(i, j)) return [i, j];
    }
    return null;
  }
  function nextJob() {
    for (let n = 0; n < data.length; n++) {
      const i = (sheet + n) % data.length,
        j = readyCuts(i)[0];
      if (j !== undefined) return [i, j];
    }
    return null;
  }
  function measuredMap(i, ready) {
    const s = data[i];
    let svg =
      '<svg viewBox="0 0 ' +
      stock(s)[2] +
      " " +
      stock(s)[3] +
      '" role="group" aria-label="Sheet ' +
      s.num +
      ', finished dimensions in placement order"><rect width="' +
      stock(s)[2] +
      '" height="' +
      stock(s)[3] +
      '"  fill="#e1e6e2"/>';
    for (const p of s.parts) {
      const [x, y, l, w] = p.rect,
        complete = checked(i, p.step - 1);
      const a = f(l),
        b = f(w),
        one = a + "×" + b;
      const lines = [a, "×" + b];
      const width = (str) => [...str].reduce((n, k) => n + (k === "." ? 0.34 : k === "×" ? 0.88 : 0.69), 0);
      // Fit each label to its actual rectangle. Long narrow strips read along their long side.
      const layouts = [];
      for (const rotated of [false, true]) {
        const W = rotated ? w : l,
          H = rotated ? l : w;
        for (const strings of [[one], lines]) {
          const font = Math.max(
            1,
            Math.min(345, (W - 68) / Math.max(...strings.map(width)), (H - 56) / (strings.length * 1.1)),
          );
          const score = font * (rotated ? 0.79 : 1) * (strings.length === 2 ? 0.94 : 1);
          layouts.push({ font, score, rotated, strings });
        }
      }
      const { font, rotated, strings } = layouts.sort((a, b) => b.score - a.score)[0];
      const color = complete ? "#146554" : colors[(+p.tag.slice(1) - 1) % colors.length];
      svg +=
        "<g" +
        tapAttrs(p, i) +
        ' data-done="' +
        complete +
        '"><title>' +
        p.id +
        " · " +
        dim(p.rect) +
        (complete ? " · Done" : "") +
        "</title>" +
        '<rect x="' +
        y +
        '" y="' +
        x +
        '" width="' +
        l +
        '" height="' +
        w +
        '" fill="' +
        color +
        '" stroke="' +
        (complete ? "#fff" : "#44665d") +
        '" stroke-width="10"/>' +
        '<g transform="translate(' +
        (y + l / 2) +
        " " +
        (x + w / 2) +
        ") rotate(" +
        (rotated ? -90 : 0) +
        ')" font-size="' +
        font +
        '" font-weight="620" fill="' +
        (complete ? "white" : "#153934") +
        '" text-anchor="middle" style="font-variant-numeric:tabular-nums">' +
        strings
          .map((str, n) => '<text y="' + font * (0.34 + 1.09 * (n - (strings.length - 1) / 2)) + '">' + str + "</text>")
          .join("") +
        "</g>";
      if (complete && Math.min(l, w) > 930)
        svg +=
          '<path d="M' +
          (y + 70) +
          " " +
          (x + 135) +
          ' l66 66 127 -136" fill="none" stroke="white" stroke-width="42" stroke-linecap="round"/>';
      svg += "</g>";
    }
    for (const [j, t] of s.cuts.entries()) {
      const [x, y, l, w] = t.rect,
        b = t.value;
      const d = t.axis === "x" ? "M" + y + " " + (x + b) + " h" + l : "M" + (y + b) + " " + x + " v" + w;
      const { set, length, orientation } = lineDescription(t);
      svg +=
        '<g role="button" tabindex="0" aria-label="Measure cut ' +
        t.step +
        ", " +
        orientation +
        ", " +
        set +
        '" data-line="' +
        j +
        '" data-sheet="' +
        i +
        '" class="' +
        (selection.get(i) === j ? "selectedLine" : "") +
        '" ' +
        (ready.includes(j) ? 'data-ready="' + t.step + '"' : "") +
        "><title>Cut " +
        t.step +
        " · " +
        orientation +
        " · " +
        set +
        " · " +
        length +
        ' long</title><path d="' +
        d +
        '" class="visibleLine"/><path d="' +
        d +
        '" class="hitLine"/></g>';
    }
    return svg + "</svg>";
  }
  const selection = new Map();
  function lineDescription(t) {
    const horizontal = t.axis === "x";
    const length = f(t.rect[horizontal ? 2 : 3]);
    const set = f(t.value) + " from " + (horizontal ? "top" : "left");
    return { length, set, orientation: horizontal ? "Horizontal" : "Vertical" };
  }
  function lineDetails(i, j) {
    const t = data[i].cuts[j],
      { length, set, orientation } = lineDescription(t);
    const outputs = t.out.map((o) => (o.rect ? dim(o.rect) : "Edge trim"));
    const state = stateOf(i, j);
    return `<div class="lineInfo">
       <div class="row"><b>Cut ${num(t.step)} · ${orientation}</b><span>${state === "Waiting" ? "Needs cut " + num(depends(i, j) + 1) : state}</span></div>
       <strong>${set} · ${length} long</strong>
       <div>${t.ref === "Stock" ? "Sheet" : "Piece " + t.ref} · ${dim(t.rect)} → ${outputs.join(" + ")}</div>
       <button data-action="jump" data-args="${i},${j}">Show in guide →</button></div>`;
  }
  function lineList(i) {
    const cuts = data[i].cuts;
    return `<details class="history"><summary>All cut measurements · ${cuts.length}</summary>
      <div class="lineList">${cuts
        .map((t, j) => {
          const { length, set, orientation } = lineDescription(t);
          const state = stateOf(i, j);
          return `<div class="lineRow"><button class="readLine" data-action="inspect" data-args="${i},${j}" aria-pressed="${selection.get(i) === j}">
        <span><b>${num(t.step)} · ${orientation}</b> · ${length} long</span>
        <span>${set} · ${t.ref === "Stock" ? "Sheet" : t.ref} · ${dim(t.rect)}</span>
        <small>${state === "Waiting" ? "Needs cut " + num(depends(i, j) + 1) : state} · ${t.out.map((o) => (o.rect ? dim(o.rect) : "Edge trim")).join(" + ")}</small></button>
        ${state === "Done" ? `<button class="undo" aria-label="Undo cut ${t.step}" data-action="quickMark" data-args="${i},${j},false">Undo</button>` : ""}</div>`;
        })
        .join("")}</div></details>`;
  }
  function inspect(i, j, fromList = false) {
    selection.set(i, j);
    const card = $("card" + i);
    for (const node of [card, ...($("largeMap").open ? [$("largeMap")] : [])]) {
      for (const path of node.querySelectorAll("[data-line]"))
        path.classList.toggle("selectedLine", Number(path.dataset.line) === j);
      node.querySelector(".lineReadout").innerHTML = lineDetails(i, j);
    }
    for (const [k, row] of card.querySelectorAll(".readLine").entries()) row.setAttribute("aria-pressed", k === j);
    if (fromList)
      card.querySelector("svg").scrollIntoView({ block: "nearest", behavior: reduced.matches ? "instant" : "smooth" });
  }

  function quickCut(i, j) {
    const t = data[i].cuts[j],
      side = t.axis === "x" ? "top" : "left",
      from = t.ref === "Stock" ? "Full sheet" : "Piece " + t.ref;
    return (
      '<div class="quickCut"><button class="openCut" data-action="jump" data-args="' +
      i +
      "," +
      j +
      '"><small>Cut ' +
      num(t.step) +
      " · " +
      from +
      " · " +
      dim(t.rect) +
      "</small><b>" +
      f(t.value) +
      " from " +
      side +
      " →</b></button>" +
      '<button class="mark" aria-label="Mark sheet ' +
      (i + 1) +
      " cut " +
      t.step +
      ' done" data-action="quickMark" data-args="' +
      i +
      "," +
      j +
      ',true">✓ Done</button></div>' +
      (t.out[1].kind === "trim" ? '<p class="trimAlert">Narrow edge trim. Verify clearance and support.</p>' : "")
    );
  }
  function card(i) {
    const s = data[i],
      ready = readyCuts(i),
      count = s.cuts.filter((_, j) => checked(i, j)).length;
    const complete = count === s.cuts.length,
      remaining = s.cuts.length - count;
    const status = complete ? "✓ Complete" : count + " / " + s.cuts.length + " done";
    const sizes = new Map();
    for (const p of s.parts) {
      const label = dim(p.rect),
        item = sizes.get(label) ?? { n: 0, finished: 0 };
      item.n++;
      if (checked(i, p.step - 1)) item.finished++;
      sizes.set(label, item);
    }

    return (
      '<button class="sheetOpen" aria-label="Open sheet ' +
      s.num +
      '" data-action="jump" data-args="' +
      i +
      '"><span class="row"><b>Sheet ' +
      num(s.num) +
      '</b><span class="sheetCount ' +
      (complete ? "allDone" : "") +
      '">' +
      status +
      "</span></span></button>" +
      measuredMap(i, ready) +
      '<div class="row mapmeta"><small>' +
      s.parts.length +
      " panels · " +
      (100 * s.util).toFixed(1) +
      '% used</small><button class="enlarge" data-action="enlarge" data-args="' +
      i +
      '">Zoom +</button></div>' +
      '<div class="lineReadout" aria-live="polite">' +
      (selection.has(i) ? lineDetails(i, selection.get(i)) : "") +
      "</div>" +
      (complete
        ? '<div class="finished">✓ All ' + count + " cuts complete</div>"
        : '<div class="readyTitle">' +
          ready.length +
          " ready to cut <span>" +
          (remaining - ready.length) +
          " waiting</span></div>" +
          ready.map((j) => quickCut(i, j)).join("")) +
      '<details class="sizeDetails"><summary>Sizes &amp; quantities · ' +
      sizes.size +
      "</summary>" +
      "<table><thead><tr><th>On sheet</th><th>Qty</th><th>Done</th></tr></thead><tbody>" +
      [...sizes]
        .map(([label, v]) => "<tr><td>" + label + "</td><td>" + v.n + "</td><td>" + v.finished + "</td></tr>")
        .join("") +
      "</tbody></table></details>" +
      lineList(i)
    );
  }
  function overviewTitle() {
    const next = nextJob();
    $("sheetTitle").innerHTML =
      "<h2>Sheet layouts</h2>" +
      (next
        ? '<button class="action" data-action="jump" data-args="' +
          next[0] +
          "," +
          next[1] +
          '">' +
          (done.size ? "Next ready" : "Start cutting") +
          " →</button>"
        : '<b class="completeText">All cuts done</b>');
    $("overall").textContent = done.size + " of " + total + " cuts done";
    $("status").textContent =
      done.size +
      " of " +
      total +
      " cuts checked. " +
      (storage ? "Progress stays in this browser." : "Progress lasts for this session.");
  }
  function quickMark(i, j, yes) {
    if (yes && stateOf(i, j) !== "Ready") return;
    const el = $("card" + i),
      top = el.getBoundingClientRect().top;
    const expanded = [...el.querySelectorAll("details[open]")].map((node) => node.className);
    if (yes) done.add(i + "-" + j);
    else undo(i, j);
    sheet = i;
    step = nextOpen(i);
    save();
    el.innerHTML = card(i);
    for (const cls of expanded) {
      const d = el.querySelector("." + cls);
      if (d) d.open = true;
    }
    overviewTitle();
    window.scrollBy(0, el.getBoundingClientRect().top - top);
    const toast = $("toast");
    toast.innerHTML =
      "<span>Sheet " +
      num(i + 1) +
      " · Cut " +
      num(j + 1) +
      (yes ? " done" : " unchecked") +
      "</span>" +
      (yes ? '<button data-action="quickMark" data-args="' + i + "," + j + ',false">Undo</button>' : "");
    toast.hidden = false;
    clearTimeout(toast.hide);
    toast.hide = setTimeout(() => (toast.hidden = true), 4200);
  }
  function enlarge(i) {
    const dlg = $("largeMap");
    $("bigTitle").textContent = "Sheet " + num(i + 1) + " · " + dim(stock(data[i]));
    $("bigDrawing").innerHTML = measuredMap(i, readyCuts(i));
    dlg.querySelector(".lineReadout").innerHTML = selection.has(i) ? lineDetails(i, selection.get(i)) : "";
    dlg.showModal();
    $("bigDrawing").scrollTo(0, 0);
  }
  function showOverview(c) {
    c.innerHTML =
      '<div class="row" id="sheetTitle"></div><div class="mapKey"><span id="overall" aria-live="polite"></span><span class="dashKey">Ready cut</span><span class="solidKey">Finished panel</span></div>' +
      '<p class="overviewNote">Tap a line to measure it here. Tap a piece to open its cut. Sizes are across × down.</p>' +
      '<div class="sheetgrid">' +
      data.map((s, i) => '<article id="card' + i + '">' + card(i) + "</article>").join("") +
      "</div>" +
      '<dialog id="largeMap"><div class="row"><b id="bigTitle"></b><button data-close>Close</button></div><p class="muted">Drag to pan. Tap a line to measure it or a piece to open its cut.</p><div id="bigDrawing"></div><div class="lineReadout" aria-live="polite"></div></dialog>' +
      '<div id="toast" role="status" hidden></div>';
    overviewTitle();
  }

  let wideScroll = 0;
  function setWide(active) {
    const player = $("player");
    if (!player || player.classList.contains("wide") === active) return;
    if (active) wideScroll = window.scrollY;
    document.documentElement.classList.toggle("viewing", active);
    player.classList.toggle("wide", active);
    $("full").innerHTML = active ? tools.close : tools.full;
    $("full").setAttribute("aria-pressed", String(active));
    $("full").setAttribute("aria-label", active ? "Exit full screen" : "Full screen");
    $("full").title = active ? "Exit full screen" : "Full screen";
    if (!active) window.scrollTo({ top: wideScroll, behavior: "instant" });
  }
  async function toggleWide() {
    const player = $("player");
    if (player.classList.contains("wide")) {
      if (document.fullscreenElement === player) {
        try {
          await document.exitFullscreen();
        } catch {}
      }
      setWide(false);
    } else {
      setWide(true);
      try {
        if (document.fullscreenEnabled && player.requestFullscreen)
          await player.requestFullscreen({ navigationUI: "hide" });
      } catch {
        /* The fixed viewport view remains available. */
      }
    }
  }
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) setWide(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("player")?.classList.contains("wide") && !document.fullscreenElement) setWide(false);
    // Arrow keys step through the guide unless a field or dialog has the keyboard.
    if (mode !== "guide" || e.altKey || e.ctrlKey || e.metaKey || e.target.closest("input, select, textarea, dialog"))
      return;
    if (e.key === "ArrowRight") $("next").click();
    if (e.key === "ArrowLeft" && !$("back").disabled) $("back").click();
  });

  let selectedPart = "";
  function tapAttrs(p, i) {
    return (
      ' data-panel="' +
      p.id +
      '" data-sheet="' +
      i +
      '" data-step="' +
      (p.step - 1) +
      '" tabindex="0" role="button" aria-label="Piece ' +
      p.id.split("-").at(-1) +
      ", " +
      dim(p.rect) +
      ", cut " +
      p.step +
      '"'
    );
  }
  function selectPanel(node) {
    const i = +node.dataset.sheet,
      j = +node.dataset.step;
    if ($("largeMap")?.open) $("largeMap").close();
    jump(i, j);
    selectedPart = node.dataset.panel;
    drawStep();
  }
  // Mobile browsers can retarget a narrow stroke to an adjacent panel when
  // synthesizing a click. Hit-test the original tap, without blocking panning.
  let touchedLine;
  $("content").addEventListener(
    "touchstart",
    (event) => {
      const touch = event.touches[0];
      touchedLine =
        event.touches.length === 1
          ? document.elementFromPoint(touch.clientX, touch.clientY)?.closest("[data-line]")
          : null;
    },
    { passive: true },
  );
  $("content").addEventListener("touchcancel", () => {
    touchedLine = null;
  });
  $("content").addEventListener("click", (event) => {
    const actual = event.target.closest("[data-line]");
    const line =
      touchedLine?.isConnected && (event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents)
        ? touchedLine
        : actual;
    touchedLine = null;
    if (line) {
      inspect(+line.dataset.sheet, +line.dataset.line);
      return;
    }
    const button = event.target.closest("button");
    if (button?.hasAttribute("data-close")) $("largeMap").close();
    if (button?.dataset.toggle) $(button.dataset.toggle).toggleAttribute("hidden");
    if (button?.dataset.action) {
      const [i, j, yes] = button.dataset.args.split(",");
      if (button.dataset.action === "inspect") inspect(+i, +j, true);
      if (button.dataset.action === "jump") {
        if ($("largeMap")?.open) $("largeMap").close();
        jump(+i, j === undefined ? undefined : +j);
      }
      if (button.dataset.action === "enlarge") enlarge(+i);
      if (button.dataset.action === "quickMark") quickMark(+i, +j, yes === "true");
      return;
    }
    const piece = event.target.closest("[data-panel]");
    if (piece) {
      event.stopPropagation();
      selectPanel(piece);
    }
  });
  $("content").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const line = event.target.closest("[data-line]");
    if (line) {
      event.preventDefault();
      inspect(+line.dataset.sheet, +line.dataset.line);
      return;
    }
    const piece = event.target.closest("[data-panel]");
    if (piece) {
      event.preventDefault();
      selectPanel(piece);
    }
  });

  let seconds = 5,
    timer = null,
    remaining = 0,
    deadline = 0,
    clockBar = null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const atEnd = () => !upcoming();
  const validSeconds = (n) => Number.isInteger(n) && n >= 1 && n <= 3600;
  try {
    const stored = Number(localStorage.getItem(key + "-interval"));
    if (validSeconds(stored)) seconds = stored;
  } catch {}
  function paintTimer() {
    if (!$("play")) return;
    const running = timer !== null;
    const label = running ? "Pause auto-play" : remaining ? "Resume auto-play" : "Auto-play every few seconds";
    // Replace the icon only when it changes. Swapping it mid-click would drop the click.
    if ($("play").dataset.icon !== String(running)) {
      $("play").dataset.icon = String(running);
      $("play").innerHTML = running ? tools.pause : tools.play;
    }
    $("play").title = label;
    $("play").setAttribute("aria-label", label);
    $("play").setAttribute("aria-pressed", String(running));
    $("play").disabled = atEnd() || !validSeconds($("seconds").valueAsNumber);
    $("player").classList.toggle("playing", running || remaining > 0);
  }
  function pause(reset = false) {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      remaining = Math.max(1, deadline - performance.now());
      clockBar?.pause();
    }
    if (reset) {
      remaining = 0;
      clockBar?.cancel();
      clockBar = null;
    }
    paintTimer();
  }
  function startTimer() {
    if (mode !== "guide" || document.hidden || atEnd() || timer !== null || !validSeconds($("seconds").valueAsNumber))
      return;
    const duration = remaining || seconds * 1000;
    const from = 1 - duration / (seconds * 1000);
    remaining = 0;
    deadline = performance.now() + duration;
    clockBar?.cancel();
    clockBar = $("elapsed").animate([{ transform: "scaleX(" + from + ")" }, { transform: "scaleX(1)" }], {
      duration,
      fill: "forwards",
      easing: "linear",
    });
    timer = setTimeout(() => {
      timer = null;
      if (mode !== "guide" || document.hidden) {
        pause(true);
        return;
      }
      move(1, true);
      if (atEnd()) pause(true);
      else startTimer();
    }, duration);
    paintTimer();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  window.addEventListener("pagehide", () => pause());
  function setSeconds() {
    const n = $("seconds").valueAsNumber;
    if (n !== seconds || !validSeconds(n)) pause(true);
    if (validSeconds(n)) {
      seconds = n;
      try {
        localStorage.setItem(key + "-interval", String(seconds));
      } catch {}
    }
    paintTimer();
  }
  function jump(i, j = nextOpen(i)) {
    selectedPart = "";
    pause(true);
    if (mode === "sheets") sheetScroll = window.scrollY;
    const entering = mode !== "guide";
    sheet = i;
    step = j;
    mode = "guide";
    if (entering) render();
    else refreshCut();
    save();
    // Only opening a sheet or selecting a row below the diagram should move the page.
    if (entering || (!$("player").classList.contains("wide") && $("player").getBoundingClientRect().bottom < 100)) {
      $("player").scrollIntoView({ block: "start", behavior: reduced.matches ? "instant" : "smooth" });
    }
  }
  function move(k, automatic = false) {
    selectedPart = "";
    if (!automatic) pause(true);
    let i = sheet,
      j = step + k;
    if (k > 0) {
      const target = upcoming();
      if (!target) return;
      [i, j] = target;
    } else if (j < 0) {
      i--;
      j = data[i]?.cuts.length - 1;
    }
    if (!data[i]) return;
    sheet = i;
    step = j;
    refreshCut();
    save();
  }
  // One drawing of the whole sheet, replayed up to the current cut: finished
  // panels, pieces to cut again, offcuts and the piece under the blade.
  const icons = {
    part: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M5.6 10.3l3 3 5.8-6.2" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    keep: '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="5.5" r="2.6"/><circle cx="5" cy="14.5" r="2.6"/><path d="M7.2 7l10 8.5M7.2 13l10-8.5"/></g></svg>',
    off: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    trim: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.8l8 14.2H2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 8v4.2M10 14.6v.1" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  };
  const kinds = { part: "Finished panel", keep: "Cut again later", off: "Offcut", trim: "Edge trim" };
  const tool = (d, fill) =>
    '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' +
    d +
    '" ' +
    (fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"') +
    "/></svg>";
  const tools = {
    play: tool("M6.5 4.2l9 5.8-9 5.8z", true),
    pause: tool("M5.5 4h3.2v12H5.5zM11.3 4h3.2v12h-3.2z", true),
    restart: tool("M4.6 10.4A5.6 5.6 0 1 0 6.4 5.9M6.3 2.6l.2 3.5-3.4.4"),
    full: tool("M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"),
    close: tool("M5 5l10 10M15 5L5 15"),
  };
  const compact = (r) => f(r[2]) + "×" + f(r[3]);

  // The sheet as it lies at the saw before cut j: what is finished, what is
  // waiting for another cut and what is offcut. The piece being cut is drawn apart.
  function sheetAt(i, j) {
    const s = data[i],
      finished = new Set(),
      offcuts = [],
      pending = new Map([["Stock", stock(s)]]);
    for (const t of s.cuts.slice(0, j)) {
      pending.delete(t.ref);
      for (const o of t.out) {
        if (o.kind === "part") finished.add(o.ref);
        else if (o.kind === "keep") pending.set(o.ref, o.rect);
        else if (o.kind === "off") offcuts.push(o.rect);
      }
    }
    pending.delete(s.cuts[j].ref);
    return { finished, offcuts, pending };
  }

  // The sheet is drawn lengthwise or turned a quarter turn, whichever is larger
  // on this screen. Turning maps the top edge to the left and the left edge to
  // the bottom, so each cut is still measured from the side marked on the drawing.
  let turned = false;
  function edgeOf(t) {
    return t.axis === "x" ? (turned ? "left" : "top") : turned ? "bottom" : "left";
  }
  function drawStep(animate = false) {
    const box = $("drawing");
    if (!box || !box.clientWidth || !box.clientHeight) return;
    const W = box.clientWidth,
      H = box.clientHeight,
      s = data[sheet],
      t = s.cuts[step],
      L = stock(s)[2],
      D = stock(s)[3];
    const pad = 14,
      top = step === 0 ? 40 : pad;
    const flat = Math.min((W - 2 * pad) / L, (H - top - pad) / D),
      upright = Math.min((W - 2 * pad) / D, (H - top - pad) / L);
    turned = upright > flat * 1.04;
    const k = Math.max(0.0001, turned ? upright : flat),
      ox = (W - (turned ? D : L) * k) / 2,
      oy = top + (H - top - pad - (turned ? L : D) * k) / 2;
    // Plan coordinates run along the sheet length (x) and across it (y).
    const pt = (x, y) => (turned ? [ox + y * k, oy + (L - x) * k] : [ox + x * k, oy + y * k]);
    const area = ([y, x, l, w]) => {
      const [x1, y1] = pt(x, y),
        [x2, y2] = pt(x + l, y + w);
      return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
    };
    const n = (v) => v.toFixed(1);
    const rect = (r, cls) => {
      const [x, y, w, h] = area(r);
      return '<rect class="' + cls + '" x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '"/>';
    };
    // Fit a size label inside its panel, turning it along narrow strips.
    const label = (r, text) => {
      const [x, y, w, h] = area(r);
      for (const size of [15, 13, 11.5, 10]) {
        const long = text.length * size * 0.64 + 10,
          tall = size + 5;
        for (const side of [false, true])
          if ((side ? h : w) >= long && (side ? w : h) >= tall)
            return (
              '<text class="gSize" font-size="' +
              size +
              '" transform="translate(' +
              n(x + w / 2) +
              " " +
              n(y + h / 2) +
              ")" +
              (side ? " rotate(-90)" : "") +
              '" text-anchor="middle" dominant-baseline="central">' +
              text +
              "</text>"
            );
      }
      return "";
    };
    const now = sheetAt(sheet, step),
      edge = edgeOf(t),
      value = f(t.value);
    let svg =
      '<svg viewBox="0 0 ' +
      W +
      " " +
      H +
      '" role="group" aria-label="Sheet ' +
      s.num +
      " of " +
      data.length +
      ". Cut " +
      t.step +
      ": " +
      dim(t.rect) +
      " panel, cut at " +
      value +
      " from the " +
      edge +
      ' edge.">' +
      rect(stock(s), "gStock");
    for (const r of now.offcuts) svg += rect(r, "gOff");
    for (const r of now.pending.values()) svg += rect(r, "gLater");
    svg += rect(t.rect, "gInput");
    for (const o of t.out) if (o.kind === "off") svg += rect(o.rect, "gInputOff");
    for (const p of s.parts) {
      const finished = now.finished.has(p.id);
      svg +=
        "<g" +
        tapAttrs(p, sheet) +
        (p.id === selectedPart ? ' class="picked"' : "") +
        "><title>" +
        p.tag +
        "/" +
        p.id.split("-").at(-1) +
        " · " +
        dim(p.rect) +
        (finished ? " · Finished" : " · Cut " + p.step) +
        "</title>" +
        rect(p.rect, finished ? "gDone" : "gFuture") +
        (finished ? label(p.rect, compact(p.rect)) : "") +
        "</g>";
    }
    svg += rect(t.rect, "gInputEdge");
    // Blade path, centered on the kerf, and the measured section up to it.
    const [y, x, l, w] = t.rect,
      across = t.axis === "x",
      at = (across ? y : x) + t.value + plan.kerf * 50;
    const [b1x, b1y] = across ? pt(x, at) : pt(at, y),
      [b2x, b2y] = across ? pt(x + l, at) : pt(at, y + w);
    const blade = "M" + n(b1x) + " " + n(b1y) + "L" + n(b2x) + " " + n(b2y);
    const middle = across ? x + l / 2 : y + w / 2;
    const [d1x, d1y] = across ? pt(middle, y) : pt(x, middle),
      [d2x, d2y] = across ? pt(middle, y + t.value) : pt(x + t.value, middle);
    const span = Math.hypot(d2x - d1x, d2y - d1y) || 1,
      ux = (d2x - d1x) / span,
      uy = (d2y - d1y) / span;
    const tick = (px, py) => "M" + n(px - uy * 6) + " " + n(py + ux * 6) + "l" + n(uy * 12) + " " + n(-ux * 12);
    const font = Math.max(14, Math.min(19, W / 26)),
      tagW = value.length * font * 0.62 + 14,
      tagH = font + 10;
    // Keep the measurement beside a short section instead of covering it.
    const along = Math.abs(ux) > 0.5 ? tagW : tagH;
    let cx = (d1x + d2x) / 2,
      cy = (d1y + d2y) / 2;
    if (span < along + 10) {
      cx = d2x + ux * (along / 2 + 9);
      cy = d2y + uy * (along / 2 + 9);
    }
    cx = Math.max(tagW / 2 + 2, Math.min(W - tagW / 2 - 2, cx));
    cy = Math.max(tagH / 2 + 2, Math.min(H - tagH / 2 - 2, cy));
    svg +=
      '<path class="gDim" d="M' +
      n(d1x) +
      " " +
      n(d1y) +
      "L" +
      n(d2x) +
      " " +
      n(d2y) +
      '"/><path class="gTick" d="' +
      tick(d1x, d1y) +
      tick(d2x, d2y) +
      '"/><path class="gBladeHalo" d="' +
      blade +
      '"/><path class="gBladeBase" d="' +
      blade +
      '"/><path class="gBlade" pathLength="1" stroke-dasharray="1" d="' +
      blade +
      '"/><g class="gTag"><rect x="' +
      n(cx - tagW / 2) +
      '" y="' +
      n(cy - tagH / 2) +
      '" width="' +
      n(tagW) +
      '" height="' +
      n(tagH) +
      '" rx="6"/><text x="' +
      n(cx) +
      '" y="' +
      n(cy) +
      '" font-size="' +
      n(font) +
      '" text-anchor="middle" dominant-baseline="central">' +
      value +
      "</text></g></svg>";
    box.innerHTML = svg;
    if (animate && !reduced.matches)
      box.querySelector(".gBlade").animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: Math.min(700, seconds * 500),
        easing: "ease-in-out",
      });
    $("instruction").textContent =
      (t.out[1].kind === "trim" ? "Edge trim is narrower than the blade. Check support and clearance. " : "") +
      "Measure from the " +
      edge +
      " edge, in " +
      (plan.metric ? "millimeters." : "inches.");
    $("instruction").classList.toggle("caution", t.out[1].kind === "trim");
  }

  function chip(o) {
    const part = o.kind === "part" ? data[sheet].parts.find((p) => p.id === o.ref) : null;
    const code = part
      ? part.tag + "/" + part.id.split("-").at(-1) + (part.label ? " " + labelText(part.label) : "")
      : o.kind === "trim"
        ? "Check clearance"
        : o.ref;
    return (
      '<div class="gChip ' +
      o.kind +
      '">' +
      icons[o.kind] +
      "<span><b>" +
      (o.rect ? dim(o.rect) : "No remainder") +
      "</b><small>" +
      kinds[o.kind] +
      " · " +
      code +
      "</small></span></div>"
    );
  }

  function refreshChecks() {
    const state = stateOf(sheet, step),
      box = $("cutState");
    box.dataset.status = state;
    box.innerHTML =
      state === "Done"
        ? '<span>✓ Cut done</span><button type="button" data-cut="undo">Undo</button>'
        : state === "Waiting"
          ? "<span>Cut " + num(depends(sheet, step) + 1) + ' comes first</span><button type="button" data-cut="first">Go to it</button>'
          : "<span>Next marks this cut done</span>";
    const next = upcoming();
    $("next").textContent = !next ? "Finish ✓" : next[0] !== sheet ? "Next sheet ›" : "Next ›";
    $("back").disabled = sheet === 0 && step === 0;
    $("status").textContent =
      done.size +
      " of " +
      total +
      " cuts checked. " +
      (storage ? "Progress stays in this browser." : "Progress lasts for this session.");
    paintTimer();
  }

  function refreshCut(animate = true) {
    const s = data[sheet],
      t = s.cuts[step];
    const overall = data.slice(0, sheet).reduce((n, x) => n + x.cuts.length, 0) + step + 1;
    $("wideCount").textContent = "Cut " + overall + " of " + total;
    $("sheet").value = sheet;
    $("sheetSize").textContent = dim(stock(s));
    $("trackFill").style.transform = "scaleX(" + overall / total + ")";
    $("banner").hidden = step !== 0;
    $("banner").innerHTML =
      "<b>New sheet</b> · " +
      dim(stock(s)) +
      " · " +
      s.cuts.length +
      " cuts · " +
      s.parts.length +
      " panels";
    $("inputPiece").innerHTML =
      (t.ref === "Stock" ? "Sheet " : "Panel ") +
      "<b>" +
      dim(t.rect) +
      "</b>" +
      (t.ref === "Stock" ? "" : " <small>" + t.ref + "</small>");
    const prev = s.cuts[step - 1];
    $("same").classList.toggle("on", !!prev && prev.axis === t.axis && Math.abs(prev.value - t.value) < 0.00005);
    $("value").textContent = f(t.value);
    $("results").innerHTML = t.out.map(chip).join("");
    refreshChecks();
    drawStep(animate);
  }

  let stageObserver;
  function mountPlayer(c) {
    let ticks = "",
      count = 0;
    for (const s of data.slice(0, -1)) {
      count += s.cuts.length;
      ticks += '<i style="left:' + ((100 * count) / total).toFixed(3) + '%"></i>';
    }
    c.innerHTML =
      '<div id="player"><div class="gTop"><div class="gWhere"><b id="wideCount"></b><span><select id="sheet" aria-label="Choose sheet">' +
      data.map((d, i) => '<option value="' + i + '">Sheet ' + d.num + " of " + data.length + "</option>").join("") +
      '</select><span id="sheetSize"></span></span></div>' +
      '<div class="gTools"><button type="button" class="gIcon" id="play" aria-pressed="false"></button>' +
      '<label class="gSecs" title="Seconds per cut"><input id="seconds" type="number" inputmode="numeric" min="1" max="3600" required aria-label="Seconds per cut for auto-play" value="' +
      seconds +
      '">s</label><button type="button" class="gIcon" id="restart" title="Start over" aria-label="Start over">' +
      tools.restart +
      "</button>" +
      '<button type="button" class="gIcon" id="full" aria-pressed="false" title="Full screen" aria-label="Full screen">' +
      tools.full +
      "</button></div></div>" +
      '<div class="gTrack" id="track" title="Jump to a point in the plan">' +
      '<div id="trackFill"></div>' +
      ticks +
      '<div class="timebar" aria-hidden="true"><div id="elapsed"></div></div></div>' +
      '<div class="gBody"><div class="gStage"><div id="drawing"></div><div id="banner" class="gBanner"></div></div>' +
      '<div class="gInfo"><p id="inputPiece" class="gPanel"></p>' +
      '<div class="gMeasure" aria-live="polite"><span>Cut at</span><strong id="value"></strong><em id="same">Same setting</em></div>' +
      '<p id="instruction" class="gHint"></p><div id="results" class="gChips"></div>' +
      '<div id="cutState" class="gState"></div></div></div>' +
      '<div class="gNav"><button type="button" id="back">‹ Back</button><button type="button" class="action" id="next">Next ›</button></div></div>';
    stageObserver = new ResizeObserver(() => drawStep());
    stageObserver.observe($("drawing"));
    $("full").onclick = toggleWide;
    $("sheet").onchange = (e) => jump(+e.target.value);
    $("track").onclick = (e) => {
      const box = $("track").getBoundingClientRect();
      let at = Math.max(0, Math.min(total - 1, Math.floor(((e.clientX - box.left) / box.width) * total)));
      for (const [i, s] of data.entries()) {
        if (at < s.cuts.length) return jump(i, at);
        at -= s.cuts.length;
      }
    };
    $("restart").onclick = () => {
      if (done.size && !confirm("Start over? This clears " + done.size + " checked cuts in this browser.")) return;
      done.clear();
      jump(0, 0);
    };
    $("cutState").onclick = (e) => {
      const action = e.target.closest("button")?.dataset.cut;
      if (action === "undo") {
        pause(true);
        undo(sheet, step);
        save();
        refreshChecks();
      }
      if (action === "first") jump(sheet, depends(sheet, step));
    };
    $("back").onclick = () => move(-1);
    $("next").onclick = async () => {
      pause(true);
      // Next is the saw operator's "done": record the cut, then show the next open one.
      if (stateOf(sheet, step) === "Ready") {
        done.add(sheet + "-" + step);
        save();
      }
      if (atEnd()) {
        if ($("player").classList.contains("wide")) await toggleWide();
        mode = "sheets";
        render();
        $("content").scrollIntoView({ block: "start" });
      } else move(1);
    };
    $("seconds").onfocus = () => pause();
    $("seconds").oninput = setSeconds;
    $("seconds").onchange = () => {
      if (!validSeconds($("seconds").valueAsNumber)) $("seconds").value = seconds;
      setSeconds();
    };
    $("seconds").onkeydown = (e) => {
      if (e.key === "Enter") $("seconds").blur();
    };
    $("play").onclick = () => {
      if (timer !== null) pause();
      else startTimer();
    };
    refreshCut();
  }

  function render() {
    stageObserver?.disconnect();
    for (const id of ["sheets", "guide", "parts"]) $(id).setAttribute("aria-pressed", mode === id);
    $("status").textContent =
      done.size +
      " of " +
      total +
      " cuts checked. " +
      (storage ? "Progress stays in this browser." : "Progress lasts for this session.");
    const c = $("content");
    if (mode === "sheets") {
      showOverview(c);
      return;
    }
    if (mode === "parts") {
      const sizes = {};
      data.forEach((s, i) =>
        s.parts.forEach((p) => {
          const v = (sizes[p.tag] ??= {
            size: p.rot ? f(p.rect[3]) + " × " + f(p.rect[2]) : dim(p.rect),
            qty: 0,
            turn: 0,
            by: {},
            label: p.label,
          });
          v.qty++;
          v.turn += p.rot ? 1 : 0;
          v.by[i] = (v.by[i] || 0) + 1;
        }),
      );
      c.innerHTML =
        '<div class="panel"><h2>' +
        Object.keys(sizes).length +
        " sizes · " +
        pieceCount +
        ' pieces</h2><p class="muted">Original dimensions before rotation. Tap a code for its sheet numbers.</p><table><thead><tr><th>Code</th><th>Length × width</th><th>Qty</th><th>90°</th></tr></thead><tbody>' +
        Object.keys(sizes)
          .sort()
          .map((k) => {
            const v = sizes[k];
            return (
              '<tr><td><button data-toggle="' +
              k +
              '" >' +
              k +
              " " +
              labelText(v.label) +
              "</button></td><td>" +
              v.size +
              "</td><td>" +
              v.qty +
              "</td><td>" +
              v.turn +
              '</td></tr><tr hidden id="' +
              k +
              '"><td colspan="4">' +
              Object.keys(v.by)
                .map(
                  (i) =>
                    '<button data-action="jump" data-args="' +
                    i +
                    '" style="margin:3px">Sheet ' +
                    num(+i + 1) +
                    " × " +
                    v.by[i] +
                    "</button>",
                )
                .join("") +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div>";
      return;
    }
    mountPlayer(c);
  }
  for (const id of ["sheets", "guide", "parts"])
    $(id).onclick = () => {
      if (mode === id) return;
      if (mode === "sheets") sheetScroll = window.scrollY;
      if (id === "guide" && checked(sheet, step)) {
        const target = nextJob();
        if (target) {
          [sheet, step] = target;
          save();
        }
      }
      pause(true);
      mode = id;
      render();
      if (id === "sheets") window.scrollTo(0, sheetScroll);
      if (mode === "guide")
        $("player").scrollIntoView({ block: "start", behavior: reduced.matches ? "instant" : "smooth" });
    };
  render();
}
