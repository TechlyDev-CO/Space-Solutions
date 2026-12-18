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
    zoom = false,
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

  let wideScroll = 0,
    wasZoomed = false;
  function setWide(active) {
    const player = $("player");
    if (!player || player.classList.contains("wide") === active) return;
    if (active) {
      wideScroll = window.scrollY;
      wasZoomed = zoom;
      if (zoom) $("zoom").click();
    }
    document.documentElement.classList.toggle("viewing", active);
    player.classList.toggle("wide", active);
    $("full").textContent = active ? "✕ Exit" : "⛶ Full screen";
    $("full").setAttribute("aria-pressed", String(active));
    $("full").setAttribute("aria-label", active ? "Exit full screen" : "Full screen");
    if (!active) {
      if (wasZoomed && !zoom) $("zoom").click();
      window.scrollTo({ top: wideScroll, behavior: "instant" });
    }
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
    showSelected();
  }
  function showSelected() {
    const s = data[sheet];
    for (const p of s.parts) {
      const node = $("drawing").querySelector('[data-panel="' + p.id + '"]');
      if (!node) continue;
      const active = p.id === selectedPart;
      node.classList.toggle("picked", active);
      node.classList.toggle("completed", checked(sheet, p.step - 1));
      node.setAttribute("aria-pressed", String(active));
    }
    const chosen = s.parts.find((p) => p.id === selectedPart);
    $("tapHint").textContent = chosen
      ? "Piece " + chosen.id.split("-").at(-1) + " · " + dim(chosen.rect) + " · Cut " + chosen.step
      : "Tap a piece to jump to its cut";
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

  function map(s, labels = true) {
    let html =
      '<svg viewBox="0 0 ' +
      stock(s)[2] +
      " " +
      stock(s)[3] +
      '" role="group" aria-label="Sheet ' +
      s.num +
      ' cutting diagram"><rect width="' +
      stock(s)[2] +
      '" height="' +
      stock(s)[3] +
      '"  fill="#d9e1dc"/>';
    for (const p of s.parts) {
      const [x, y, l, w] = p.rect,
        dir = l < 1250 && w > l,
        wide = dir ? w : l,
        short = dir ? l : w;
      const font = Math.min(254, wide / 5.6, short * 0.54);
      html +=
        "<g" +
        tapAttrs(p, s.num - 1) +
        "><title>" +
        p.id +
        " · " +
        p.tag +
        " · " +
        dim(p.rect) +
        '</title><rect x="' +
        y +
        '" y="' +
        x +
        '" width="' +
        l +
        '" height="' +
        w +
        '" fill="' +
        colors[(+p.tag.slice(1) - 1) % 7] +
        '" stroke="#2b5246" stroke-width="9"/>';
      if (labels) {
        const detail = short > 680 && wide > 1150;
        html +=
          '<g transform="translate(' +
          (y + l / 2) +
          " " +
          (x + w / 2) +
          ") rotate(" +
          (dir ? -90 : 0) +
          ')" text-anchor="middle" fill="#123d34"><text y="' +
          (detail ? -font * 0.14 : font * 0.35) +
          '" font-size="' +
          font +
          '" font-weight="680">' +
          p.tag +
          "/" +
          p.id.split("-").at(-1) +
          "</text>" +
          (detail ? '<text y="' + font * 0.89 + '" font-size="' + font * 0.78 + '">' + dim(p.rect) + "</text>" : "") +
          "</g>";
      }
      html += "</g>";
    }
    return html + "</svg>";
  }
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
    $("play").textContent = running ? "Ⅱ  Pause" : remaining ? "▶ Resume" : "▶ Play";
    $("play").setAttribute("aria-pressed", String(running));
    $("play").classList.toggle("running", running);
    $("play").disabled = atEnd() || !validSeconds($("seconds").valueAsNumber);
    $("timing").textContent = atEnd() ? "Last cut" : running ? "Playing" : remaining ? "Paused" : "Auto-play";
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
    if (entering) {
      zoom = false;
      render();
    } else refreshCut();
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
  function focusCut(t, force = false) {
    if (!zoom) return;
    const el = $("drawing"),
      [x, y, l, w] = t.rect,
      scale = el.scrollWidth / stock(data[sheet])[2];
    const target = (start, end, pos, span) => {
      if (!force && ((start >= pos + 8 && end <= pos + span - 8) || (start <= pos + 8 && end >= pos + span - 8)))
        return pos;
      return (start + end - span) / 2;
    };
    const left = scale * (y + (t.axis === "y" ? t.value : 0)),
      top = scale * (x + (t.axis === "x" ? t.value : 0));
    el.scrollTo({
      left: target(left, t.axis === "y" ? left : scale * (y + l), el.scrollLeft, el.clientWidth),
      top: target(top, t.axis === "x" ? top : scale * (x + w), el.scrollTop, el.clientHeight),
      behavior: force || reduced.matches ? "instant" : "smooth",
    });
  }
  function highlight(t) {
    const [x, y, l, w] = t.rect,
      b = t.value;
    const line = t.axis === "x" ? "M" + y + " " + (x + b) + " h" + l : "M" + (y + b) + " " + x + " v" + w;
    $("shade").setAttribute(
      "d",
      "M0 0H" +
        stock(data[sheet])[2] +
        "V" +
        stock(data[sheet])[3] +
        "H0Z M" +
        y +
        " " +
        x +
        "h" +
        l +
        "v" +
        w +
        "h-" +
        l +
        "Z",
    );
    for (const [name, value] of Object.entries({ x: y, y: x, width: l, height: w }))
      $("outline").setAttribute(name, value);
    for (const id of ["lineEdge", "line", "trace"]) $(id).setAttribute("d", line);
    if (!reduced.matches) {
      $("trace")
        .getAnimations()
        .forEach((a) => a.cancel());
      $("trace").animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 420, easing: "ease-out" });
    }
    focusCut(t);
  }
  function refreshChecks() {
    const s = data[sheet];
    $("check").checked = done.has(sheet + "-" + step);
    $("progress").value = s.cuts.filter((_, i) => done.has(sheet + "-" + i)).length;
    $("status").textContent =
      done.size +
      " of " +
      total +
      " cuts checked. " +
      (storage ? "Progress stays in this browser." : "Progress lasts for this session.");
    for (const [i, el] of [...$("steps").children].entries()) {
      el.classList.toggle("active", i === step);
      const status = stateOf(sheet, i);
      el.dataset.status = status;
      el.querySelector("span").textContent =
        num(i + 1) +
        " · " +
        s.cuts[i].ref +
        " · " +
        (status === "Waiting" ? "Needs " + num(depends(sheet, i) + 1) : status === "Done" ? "✓ Done" : "Ready");
      el.title = dim(s.cuts[i].rect);
      const option = $("cut").options[i];
      option.textContent = "Cut " + (i + 1) + " / " + s.cuts.length + (status === "Done" ? " ✓" : "");
    }
    showSelected();
    const selected = stateOf(sheet, step);
    $("check").disabled = selected === "Waiting";
    $("cutState").disabled = selected !== "Waiting";
    $("cutState").onclick = () => {
      const parent = depends(sheet, step);
      if (parent >= 0) jump(sheet, parent);
    };
    $("cutState").textContent =
      selected === "Waiting"
        ? "Needs cut " + num(depends(sheet, step) + 1)
        : selected === "Ready"
          ? "Ready to cut"
          : "✓ Done";
    $("cutState").dataset.status = selected;
    const target = nextJob();
    $("goReady").hidden = !target || (target[0] === sheet && target[1] === step);
    if (target)
      $("goReady").textContent =
        target[0] === sheet ? "Ready · Cut " + num(target[1] + 1) + " →" : "Ready · Sheet " + num(target[0] + 1) + " →";
    const overall = data.slice(0, sheet).reduce((n, s) => n + s.cuts.length, 0) + step + 1;
    $("wideCount").textContent = "Cut " + overall + " of " + total;
    $("position").textContent =
      "Sheet " + num(sheet + 1) + "/" + data.length + " · Cut " + (step + 1) + "/" + s.cuts.length;
    $("track").value = overall;
    const next = upcoming();
    $("next").textContent = !next ? "Finish" : next[0] !== sheet ? "Next sheet →" : "Next cut →";
    paintTimer();
  }
  // Orient the input so the cut travels vertically. A quarter turn maps the
  // top edge of a horizontal rip to the left edge in this view.
  function drawSaw(animate = false) {
    const box = $("saw");
    if (!box || !box.clientWidth || !box.clientHeight) return;
    const t = data[sheet].cuts[step],
      horizontal = t.axis === "x";
    const across = t.rect[horizontal ? 3 : 2],
      length = t.rect[horizontal ? 2 : 3];
    const W = box.clientWidth,
      H = box.clientHeight;
    const ratio = Math.min((W - 20) / across, (H - 24) / length);
    if (ratio <= 0) return;
    const w = across * ratio,
      h = length * ratio;
    const x = (W - w) / 2,
      y = (H - h) / 2,
      cut = x + t.value * ratio;
    const label = f(t.value),
      font = Math.min(25, Math.max(14, W / 15));
    const labelW = label.length * font * 0.64 + 14;
    const labelCenter = cut - x < labelW + 4 && x + w - cut > labelW + 8 ? cut + labelW / 2 + 5 : (cut + x) / 2;
    const bend = Math.max(labelW / 2 + 2, Math.min(W - labelW / 2 - 2, labelCenter));
    const mid = H / 2;
    const outside = h <= font * 3 || cut - x < labelW + 4;
    const captionY = outside && y > font * 2 ? y - font : mid - font * 0.95;
    const blade = Math.max(3, Math.min(7, W * 0.014));
    const axis = horizontal ? "top" : "left";
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cut ${label} from the ${axis} of the original piece. Cut length ${f(length)}.">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e1e9ed" stroke="#50656e" stroke-width="1.5"/>
      <rect x="${x}" y="${y}" width="${cut - x}" height="${h}" fill="#c6e4dc" stroke="#335952" stroke-width="1.5"/>
      <path d="M${x} ${mid}H${cut}" stroke="#244d46" stroke-dasharray="4 3" stroke-width="1.6"/>
      <path d="M${x} ${mid - 6}v12 M${cut} ${mid - 6}v12" fill="none" stroke="#244d46" stroke-width="2"/>
      <path d="M${cut} ${y}v${h}" stroke="#fff" stroke-width="${blade + 3}"/>
      <path d="M${cut} ${y}v${h}" stroke="#ea9c90" stroke-width="${blade}"/>
      <path class="blade" d="M${cut} ${y}v${h}" pathLength="1" stroke-dasharray="1" stroke="#bd352a" stroke-width="${blade}"/>
      <rect x="${bend - labelW / 2}" y="${captionY - font * 0.74}" width="${labelW}" height="${font * 1.35}" rx="5" fill="#fff" fill-opacity=".96"/>
      <text x="${bend}" y="${captionY}" text-anchor="middle" dominant-baseline="central" fill="#123d36" font-weight="730" font-size="${font}">${label}</text>
    </svg>`;
    if (animate && !reduced.matches)
      box.querySelector(".blade").animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: Math.min(800, seconds * 600),
        easing: "ease-in-out",
      });
  }
  let stageObserver;
  function showMap(active) {
    $("stage").classList.toggle("mapOnly", active);
    $("mapMode").textContent = active ? "Saw view" : "Sheet map ↗";
    $("mapMode").setAttribute("aria-pressed", String(active));
    if (!active && zoom) $("zoom").click();
    drawSaw();
  }

  function refreshCut() {
    const s = data[sheet],
      t = s.cuts[step],
      trim = t.out[1].kind === "trim";
    if ($("drawing").dataset.sheet !== String(sheet)) {
      $("drawing").dataset.sheet = sheet;
      $("drawing").style.setProperty("--ratio", stock(s)[2] + "/" + stock(s)[3]);
      $("drawing").innerHTML = map(s).replace(
        "</svg>",
        '<path id="shade" fill="#fcfcfa" opacity=".76" fill-rule="evenodd"/><rect id="outline" stroke="#0f5a46" stroke-width="32" fill="none"/><path id="lineEdge" stroke="#fff" stroke-width="100"/><path id="line" stroke="#e1a172" stroke-width="56"/><path id="trace" pathLength="1" stroke-dasharray="1" stroke="#c34e11" stroke-width="56"/></svg>',
      );
      $("cut").innerHTML = s.cuts
        .map((d, i) => '<option value="' + i + '">Cut ' + d.step + " / " + s.cuts.length + "</option>")
        .join("");
      $("listTitle").textContent = "All " + s.cuts.length + " cuts on sheet " + num(s.num);
      $("steps").innerHTML = s.cuts
        .map(
          (v, i) =>
            '<button data-index="' +
            i +
            '"><span></span><b>' +
            v.axis.toUpperCase() +
            " " +
            f(v.value) +
            "</b></button>",
        )
        .join("");
      $("progress").max = s.cuts.length;
    }
    $("sheet").value = sheet;
    $("cut").value = step;
    $("inputPiece").textContent = (t.ref === "Stock" ? "Full sheet" : "Use piece " + t.ref) + " · " + dim(t.rect);
    const previous = s.cuts[step - 1];
    const repeat = previous && previous.axis === t.axis && Math.abs(previous.value - t.value) < 0.00005;
    $("measure").innerHTML =
      "<span>Cut at </span><strong>" +
      f(t.value) +
      "</strong><span> " +
      (plan.metric ? "mm" : "in") +
      " · from " +
      (t.axis === "x" ? "top" : "left") +
      "</span>";
    $("setup").textContent = step === 0 ? "New sheet" : repeat ? "Repeat setting" : "New setting";
    $("setup").classList.toggle("repeat", !!repeat);
    $("stage").classList.toggle("turned", t.axis === "x");
    $("span").textContent =
      (t.axis === "x" ? "Top edge at left" : "Vertical cut") +
      " · " +
      lineDescription(t).length +
      (plan.metric ? " mm" : " in") +
      " long";
    $("outputs").innerHTML = t.out
      .map(
        (o, k) =>
          "<div><small>" +
          t.step +
          "AB"[k] +
          " · " +
          { keep: "Cut later", part: "Finished size", trim: "Edge trim", off: "Offcut" }[o.kind] +
          "</small><b>" +
          (o.rect ? dim(o.rect) : "Check clearance") +
          "</b></div>",
      )
      .join("");
    drawSaw(true);
    $("instruction").textContent = trim
      ? "Edge trim narrower than kerf. Check support and clearance."
      : "Measure on " +
        (t.ref === "Stock" ? "the full sheet" : "piece " + t.ref) +
        " · " +
        (t.axis === "x" ? "X, along the horizontal edge" : "Y, along the vertical edge");
    $("instruction").classList.toggle("caution", trim);
    $("results").innerHTML = t.out.map((o, i) => showOut(o, i, t)).join("");
    $("back").disabled = sheet === 0 && step === 0;

    highlight(t);
    refreshChecks();
    paintTimer();
  }
  function mountPlayer(c) {
    c.innerHTML =
      '<div id="player"><div class="toolbar"><span id="wideCount"></span><span id="position"></span><progress id="track" max="' +
      total +
      '" aria-label="Cut position"></progress><select id="sheet" aria-label="Choose sheet">' +
      data.map((d, i) => '<option value="' + i + '">Sheet ' + num(d.num) + " / " + data.length + "</option>").join("") +
      '</select><select id="cut" aria-label="Choose step"></select></div>' +
      '<div class="panel"><div class="row"><span class="tag" id="inputPiece"></span><span class="controlsTop"><button class="small" id="zoom">Zoom +</button><button class="small" id="full" aria-pressed="false" aria-label="Full screen">⛶ Full screen</button></span></div>' +
      '<div id="stage"><div id="work"><div id="saw"></div><span id="span"></span></div><div id="locator"><button id="mapMode" type="button" aria-pressed="false">Sheet map ↗</button><div id="drawing" class="drawing"></div><div id="outputs"></div></div></div><p id="tapHint" class="caption"></p>' +
      '<div id="setup"></div><div id="measure" class="value" aria-live="polite"></div><p id="instruction" class="caption"></p><div id="results" class="out"></div>' +
      '<div class="nav"><button id="back">← Back</button><button class="action" id="next">Next cut →</button></div>' +
      '<div class="timer"><span id="timing">Auto-play</span><label><input id="seconds" type="number" inputmode="numeric" min="1" max="3600" required aria-label="Seconds per cut" value="' +
      seconds +
      '"> sec / cut</label><button id="play">▶ Play</button></div>' +
      '<div class="timebar" aria-hidden="true"><div id="elapsed"></div></div>' +
      '<div class="cutstatus"><button id="cutState"></button><button id="goReady">Next ready →</button></div><label class="done"><input id="check" type="checkbox">Cut completed</label><progress id="progress" aria-label="Sheet progress"></progress></div>' +
      '<details id="list"><summary id="listTitle"></summary><div id="steps"></div></details></div>';
    stageObserver = new ResizeObserver(() => drawSaw());
    stageObserver.observe($("saw"));
    $("mapMode").onclick = () => showMap(!$("stage").classList.contains("mapOnly"));
    $("full").onclick = toggleWide;
    $("goReady").onclick = () => {
      const target = nextJob();
      if (target) jump(...target);
    };
    $("sheet").onchange = (e) => jump(+e.target.value);
    $("cut").onchange = (e) => jump(sheet, +e.target.value);
    $("steps").onclick = (e) => {
      const button = e.target.closest("button");
      if (button) {
        jump(sheet, +button.dataset.index);
        $("player").scrollIntoView({ block: "start", behavior: reduced.matches ? "instant" : "smooth" });
      }
    };
    $("zoom").onclick = () => {
      if (!zoom) showMap(true);
      zoom = !zoom;
      $("drawing").classList.toggle("big", zoom);
      if (!zoom) $("drawing").scrollTo({ left: 0, top: 0, behavior: "instant" });
      $("zoom").textContent = zoom ? "Fit sheet" : "Zoom +";
      focusCut(data[sheet].cuts[step], true);
    };
    $("back").onclick = () => move(-1);
    $("next").onclick = async () => {
      if (atEnd()) {
        pause(true);
        if ($("player").classList.contains("wide")) await toggleWide();
        mode = "sheets";
        render();
        $("content").scrollIntoView({ block: "start" });
      } else move(1);
    };
    $("check").onchange = (e) => {
      pause(true);
      const idx = sheet + "-" + step;
      if (e.target.checked && stateOf(sheet, step) === "Ready") done.add(idx);
      else undo(sheet, step);
      save();
      refreshChecks();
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

  function showOut(o, i, t) {
    let tag =
      o.kind === "trim"
        ? "Edge trim"
        : o.kind === "keep"
          ? "Save " + o.ref
          : o.kind === "part"
            ? o.tag +
              " / " +
              o.ref.split("-").at(-1) +
              " " +
              labelText(data[sheet].parts.find((p) => p.id === o.ref)?.label ?? "")
            : "Offcut " + o.ref.split("-").at(-1);
    let side = t.axis === "x" ? ["Top", "Bottom"] : ["Left", "Right"];
    return (
      "<div><span>" +
      side[i] +
      " · " +
      t.step +
      "AB"[i] +
      "</span><b>" +
      tag +
      "</b><span>" +
      (o.rect ? dim(o.rect) : "No remainder") +
      "</span></div>"
    );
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
      zoom = false;
      render();
      if (id === "sheets") window.scrollTo(0, sheetScroll);
      if (mode === "guide")
        $("player").scrollIntoView({ block: "start", behavior: reduced.matches ? "instant" : "smooth" });
    };
  render();
}
