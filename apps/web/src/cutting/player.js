// A guide occupies its own document so fullscreen, keyboard and scroll listeners live as long as the view.
// With `embed`, only the sheets (or the parts list) show inside another page. That page opens the full guide, and
// `embed` tells it where. `at` is that place when the full guide opens.
export function mountGuide(plan, id, { layouts: showLayouts = false, inherited = {}, revised = [], embed, at, close } = {}) {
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
  const across = data.reduce((n, s) => n + s.parts.filter((p) => p.rot && p.rect[2] !== p.rect[3]).length, 0);
  $("notice").textContent =
    (plan.metric ? "Millimeters" : "Inches") +
    " · Kerf " +
    f(plan.kerf * 100) +
    (plan.trim ? " · Trim " + f(plan.trim * 100) + " from each edge first." : ".") +
    (plan.grain
      ? " Grain runs along the " + f(stock(data[0])[2]) + " side. No piece is turned."
      : across
        ? " " + across + " of " + pieceCount + " pieces are turned. Set the grain direction on the cut list if your sheet has one."
        : "") +
    " Confirm units, material and thickness before cutting.";

  let sheetScroll = 0,
    sheet = 0,
    step = 0,
    mode = "sheets",
    done = new Set(),
    storage = true;
  function restore(text) {
    const old = JSON.parse(text ?? "null");
    if (!data[old?.sheet]?.cuts[old.step] || !Array.isArray(old.done)) return false;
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
    return true;
  }
  try {
    // Opening the overview still restores ticks and the position for the Cut guide tab.
    if (restore(localStorage.getItem(key) ?? inherited.checklist) && !showLayouts) mode = "guide";
  } catch {
    storage = false;
  }
  // Moving around the layouts or previewing a cut must not claim the previous guide's checklist.
  let browsing = showLayouts;
  function save(checklistChanged = false) {
    if (checklistChanged) browsing = false;
    if (browsing) return;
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
  // A big piece picked to cut up next. The guide finishes it, then goes back for
  // whatever the pick skipped on this sheet.
  let picked = "";
  const pieceOf = (i, ref) => data[i].pieces.find((p) => p.ref === ref);
  // The cut after this one. Looking through the plan stops at each cut; working skips the marked ones.
  function upcoming(working = false) {
    const skip = (i, j) => working && checked(i, j);
    if (picked) {
      const { cuts } = pieceOf(sheet, picked);
      const own = cuts.find((n) => n - 1 > step && !skip(sheet, n - 1));
      if (own) return [sheet, own - 1];
      const skipped = data[sheet].cuts.findIndex((_, j) => !checked(sheet, j) && !cuts.includes(j + 1));
      if (skipped >= 0) return [sheet, skipped];
    }
    for (let i = sheet; i < data.length; i++) {
      for (let j = i === sheet ? step + 1 : 0; j < data[i].cuts.length; j++) if (!skip(i, j)) return [i, j];
      // Finish what was skipped on this sheet before the next one goes on the saw.
      const [left] = working && i === sheet ? readyCuts(i) : [];
      if (left !== undefined) return [i, left];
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
  // Fit a size to its actual rectangle. Long narrow strips read along their long side.
  function fitSize(l, w, name = "", max = 345) {
    const a = f(l),
      b = f(w),
      one = name + a + "×" + b;
    const lines = [name + a, "×" + b];
    const width = (str) => [...str].reduce((n, k) => n + (".· ".includes(k) ? 0.34 : k === "×" ? 0.88 : 0.69), 0);
    const layouts = [];
    for (const rotated of [false, true]) {
      const W = rotated ? w : l,
        H = rotated ? l : w;
      for (const strings of [[one], lines]) {
        const font = Math.max(
          1,
          Math.min(max, (W - 68) / Math.max(...strings.map(width)), (H - 56) / (strings.length * 1.1)),
        );
        const score = font * (rotated ? 0.79 : 1) * (strings.length === 2 ? 0.94 : 1);
        layouts.push({ font, score, rotated, strings });
      }
    }
    return layouts.sort((a, b) => b.score - a.score)[0];
  }
  function mapText([x, y, l, w], { font, rotated, strings }, fill) {
    return (
      '<g transform="translate(' +
      (y + l / 2) +
      " " +
      (x + w / 2) +
      ") rotate(" +
      (rotated ? -90 : 0) +
      ')" font-size="' +
      font +
      '" font-weight="620" fill="' +
      fill +
      '" text-anchor="middle" style="font-variant-numeric:tabular-nums">' +
      strings
        .map((str, n) => '<text y="' + font * (0.34 + 1.09 * (n - (strings.length - 1) / 2)) + '">' + str + "</text>")
        .join("") +
      "</g>"
    );
  }
  // Uneven, so the lines read as wood grain and not as cuts.
  const grainLines = ([, , l, w]) =>
    plan.grain
      ? '<path data-grain="" class="grain" d="' +
        [0.04, 0.11, 0.15, 0.24, 0.31, 0.36, 0.46, 0.52, 0.59, 0.68, 0.72, 0.81, 0.88, 0.95].map((y) => "M0 " + y * w + "h" + l).join("") +
        '"/>'
      : "";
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
      const size = fitSize(l, w);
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
        mapText(p.rect, size, complete ? "white" : "#153934");
      if (complete && Math.min(l, w) > 930)
        svg +=
          '<path d="M' +
          (y + 70) +
          " " +
          (x + 135) +
          ' l66 66 127 -136" fill="none" stroke="white" stroke-width="42" stroke-linecap="round"/>';
      svg += "</g>";
    }
    svg += grainLines(stock(s));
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
  // The same sheet after its long cuts only: each strip is one piece to pick.
  let view = "pieces";
  const bigPick = new Map();
  const bigPieces = (i) => data[i].pieces.filter((p) => p.big);
  const pieceDone = (i, p) => p.cuts.every((n) => checked(i, n - 1));
  function bigMap(i) {
    const s = data[i],
      [, , L, D] = stock(s),
      big = bigPieces(i),
      inside = new Set(big.flatMap((p) => p.parts));
    const box = ([x, y, l, w], more) =>
      '<rect x="' + y + '" y="' + x + '" width="' + l + '" height="' + w + '" ' + more + "/>";
    let svg =
      '<svg viewBox="0 0 ' +
      L +
      " " +
      D +
      '" role="group" aria-label="Sheet ' +
      s.num +
      ', pieces left by the big cuts"><rect width="' +
      L +
      '" height="' +
      D +
      '" fill="#c9d0cc"/>';
    for (const p of s.parts)
      if (!inside.has(p.id))
        svg += box(p.rect, 'fill="#f3f5f2" stroke="#44665d" stroke-width="10"') + mapText(p.rect, fitSize(p.rect[2], p.rect[3]), "#153934");
    for (const [n, p] of big.entries()) {
      const complete = pieceDone(i, p);
      svg +=
        "<g" +
        (complete ? ' class="cut"' : "") +
        ' data-big="' +
        p.ref +
        '" data-sheet="' +
        i +
        '" tabindex="0" role="button" aria-pressed="' +
        (bigPick.get(i) === p.ref) +
        '" aria-label="Big piece ' +
        p.ref +
        ", " +
        dim(p.rect) +
        '"><title>' +
        p.ref +
        " · " +
        dim(p.rect) +
        (complete ? " · Done" : "") +
        "</title>" +
        box(p.rect, 'class="bigFace" fill="' + (complete ? "#146554" : colors[n % colors.length]) + '"') +
        s.parts
          .filter((v) => p.parts.includes(v.id))
          .map((v) => box(v.rect, 'class="bigInside"'))
          .join("") +
        mapText(p.rect, fitSize(p.rect[2], p.rect[3], p.ref + " · ", 520), complete ? "white" : "#153934") +
        box(p.rect, 'class="bigEdge"') +
        "</g>";
    }
    return svg + grainLines(stock(s)) + "</svg>";
  }
  function makes(i, p) {
    const sizes = new Map();
    for (const v of data[i].parts)
      if (p.parts.includes(v.id)) sizes.set(dim(v.rect), (sizes.get(dim(v.rect)) ?? 0) + 1);
    return "<ul>" + [...sizes].map(([size, n]) => "<li><b>" + n + "</b> at " + size + "</li>").join("") + "</ul>";
  }
  function bigList(i) {
    const big = bigPieces(i);
    if (!big.length) return '<p class="muted">The long cuts on this sheet leave finished pieces only.</p>';
    return (
      '<div class="bigList">' +
      big
        .map((p) => {
          const open = bigPick.get(i) === p.ref,
            t = data[i].cuts[p.made - 1],
            left = p.cuts.filter((n) => !checked(i, n - 1)).length;
          return (
            '<div class="bigRow' +
            (open ? " open" : "") +
            '"><button data-action="big" data-args="' +
            i +
            "," +
            p.ref +
            '" aria-expanded="' +
            open +
            '"><b>' +
            p.ref +
            "</b><strong>" +
            dim(p.rect) +
            "</strong><small>" +
            (left ? p.parts.length + (p.parts.length === 1 ? " piece" : " pieces") : "✓ Done") +
            "</small></button>" +
            (open
              ? "<div><p>Cut " +
                num(p.made) +
                " frees it: " +
                f(t.value) +
                " from " +
                (t.axis === "x" ? "top" : "left") +
                (t.ref === "Stock" ? "" : " of " + t.ref) +
                ".</p><p>" +
                p.cuts.length +
                (p.cuts.length === 1 ? " more cut makes:" : " more cuts make:") +
                "</p>" +
                makes(i, p) +
                '<button class="action" data-action="pick" data-args="' +
                i +
                "," +
                p.ref +
                '">Cut up ' +
                p.ref +
                ' →</button><button data-action="jump" data-args="' +
                i +
                "," +
                (p.made - 1) +
                '">Show cut ' +
                num(p.made) +
                "</button></div>"
              : "") +
            "</div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  const sheetMap = (i) => (view === "big" ? bigMap(i) : measuredMap(i, readyCuts(i)));
  function chooseBig(i, ref) {
    bigPick.set(i, bigPick.get(i) === ref ? "" : ref);
    const inMap = document.activeElement?.closest("[data-big]");
    const place = $("largeMap").open ? $("largeMap") : $("card" + i);
    $("card" + i).innerHTML = card(i);
    if ($("largeMap").open) drawLarge(i);
    // Redrawing drops keyboard focus. Return it to the same piece.
    place.querySelector(inMap ? '[data-big="' + ref + '"]' : '[data-action="big"][data-args="' + i + "," + ref + '"]')?.focus({ preventScroll: true });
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
    const complete = count === s.cuts.length;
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
      "</b>" +
      (revised.includes(s.num) ? '<em class="revisedTag">Revised</em>' : "") +
      '<span class="sheetCount ' +
      (complete ? "allDone" : "") +
      '">' +
      status +
      "</span></span></button>" +
      sheetMap(i) +
      '<div class="row mapmeta"><small>' +
      s.parts.length +
      " panels · " +
      (100 * s.util).toFixed(1) +
      "% used</small>" +
      (count
        ? '<button class="enlarge" data-action="clear" data-args="' +
          i +
          '" aria-label="Clear the ' +
          count +
          " done cut" +
          (count === 1 ? "" : "s") +
          " on sheet " +
          s.num +
          '">Clear done</button>'
        : "") +
      '<button class="enlarge" data-action="enlarge" data-args="' +
      i +
      '">Zoom +</button></div>' +
      (view === "big" ? bigList(i) : pieceDetails(i, ready, complete, count, sizes))
    );
  }
  function pieceDetails(i, ready, complete, count, sizes) {
    const remaining = data[i].cuts.length - count;
    return (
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
  // Draw a card again without closing the lists someone opened on it.
  function redraw(i) {
    const el = $("card" + i);
    const expanded = [...el.querySelectorAll("details[open]")].map((node) => node.className);
    el.innerHTML = card(i);
    for (const cls of expanded) {
      const d = el.querySelector("." + cls);
      if (d) d.open = true;
    }
  }
  function quickMark(i, j, yes) {
    if (yes && stateOf(i, j) !== "Ready") return;
    const el = $("card" + i),
      top = el.getBoundingClientRect().top;
    if (yes) done.add(i + "-" + j);
    else undo(i, j);
    sheet = i;
    step = nextOpen(i);
    save(true);
    redraw(i);
    overviewTitle();
    window.scrollBy(0, el.getBoundingClientRect().top - top);
    const toast = $("toast");
    // An embedded page is as tall as its sheets, so its bottom edge can be far off screen.
    if (embed) toast.style.top = el.offsetTop + 10 + "px";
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
  // Ticks are only a record. Let a sheet that was never cut start again without touching the others.
  function clearSheet(i) {
    const ticks = [...done].filter((item) => item.startsWith(i + "-"));
    if (!confirm("Mark every cut on sheet " + num(i + 1) + " as not cut? The other sheets keep their progress.")) return;
    for (const item of ticks) done.delete(item);
    if (sheet === i) step = 0;
    save(true);
    $("card" + i).innerHTML = card(i);
    overviewTitle();
    $("card" + i).querySelector(".sheetOpen").focus({ preventScroll: true });
  }
  function enlarge(i) {
    if (embed) return embed({ sheet: i, zoom: true, view, line: selection.get(i), big: bigPick.get(i) });
    const dlg = $("largeMap");
    $("bigTitle").textContent = "Sheet " + num(i + 1) + " · " + dim(stock(data[i]));
    drawLarge(i);
    dlg.showModal();
    // Big pieces carry their size in the middle, so open there.
    const box = $("bigDrawing");
    box.scrollTo(view === "big" ? (box.scrollWidth - box.clientWidth) / 2 : 0, 0);
  }
  function drawLarge(i) {
    const box = $("bigDrawing"),
      { scrollLeft, scrollTop } = box;
    box.innerHTML = sheetMap(i);
    box.scrollTo(scrollLeft, scrollTop);
    $("largeMap").querySelector(".lineReadout").innerHTML =
      view === "big" ? bigList(i) : selection.has(i) ? lineDetails(i, selection.get(i)) : "";
  }
  function showOverview(c) {
    const big = view === "big";
    c.innerHTML =
      '<div class="row" id="sheetTitle"></div><div class="views" role="group" aria-label="Show on each sheet">' +
      '<button data-action="view" data-args="pieces" aria-pressed="' +
      !big +
      '">Finished pieces</button><button data-action="view" data-args="big" aria-pressed="' +
      big +
      '">Big cuts</button></div>' +
      '<div class="mapKey"><span id="overall" aria-live="polite"></span>' +
      (big ? "" : '<span class="dashKey">Ready cut</span>') +
      '<span class="solidKey">Finished ' +
      (big ? "cutting" : "panel") +
      "</span></div>" +
      '<p class="overviewNote">' +
      (big
        ? "The pieces left by the long cuts, before any branch. Tap one to see its cuts. Sizes are across × down."
        : "Tap a line to measure it here. Tap a piece to open its cut. Sizes are across × down.") +
      "</p>" +
      '<div class="sheetgrid">' +
      data.map((s, i) => '<article id="card' + i + '">' + card(i) + "</article>").join("") +
      "</div>" +
      '<dialog id="largeMap"><div class="row"><b id="bigTitle"></b><button data-close>Close</button></div><p class="muted">' +
      (big ? "Drag to pan. Tap a piece to see its cuts." : "Drag to pan. Tap a line to measure it or a piece to open its cut.") +
      '</p><div id="bigDrawing"></div><div class="lineReadout" aria-live="polite"></div></dialog>' +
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
    if (embed) return embed({ sheet: i, step: j, panel: node.dataset.panel });
    if ($("largeMap")?.open) $("largeMap").close();
    jump(i, j);
    selectedPart = node.dataset.panel;
    drawStep();
  }
  // Put a piece that still needs cutting under the blade.
  function pickPiece(i, ref) {
    const { cuts } = pieceOf(i, ref);
    if ($("largeMap")?.open) $("largeMap").close();
    jump(i, (cuts.find((n) => !checked(i, n - 1)) ?? cuts[0]) - 1, ref);
  }
  function openBig(event) {
    const map = event.target.closest("[data-big]"),
      tag = event.target.closest("[data-pick]");
    if (map) chooseBig(+map.dataset.sheet, map.dataset.big);
    if (tag) pickPiece(sheet, tag.dataset.pick);
    return Boolean(map || tag);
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
      if (button.dataset.action === "view" && view !== i) {
        view = i;
        showOverview($("content"));
        $("content").querySelector('[data-args="' + i + '"]').focus({ preventScroll: true });
      }
      if (button.dataset.action === "big") chooseBig(+i, j);
      if (button.dataset.action === "pick") pickPiece(+i, j);
      if (button.dataset.action === "jump") {
        if ($("largeMap")?.open) $("largeMap").close();
        jump(+i, j === undefined ? undefined : +j);
      }
      if (button.dataset.action === "enlarge") enlarge(+i);
      if (button.dataset.action === "clear") clearSheet(+i);
      if (button.dataset.action === "quickMark") quickMark(+i, +j, yes === "true");
      return;
    }
    if (openBig(event)) return;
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
    if (openBig(event)) {
      event.preventDefault();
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
    const stored = Number(localStorage.getItem(key + "-interval") ?? inherited.interval);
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
  function jump(i, j = nextOpen(i), ref = "") {
    if (embed) return embed({ sheet: i, step: j, ref });
    selectedPart = "";
    picked = ref;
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
    } else if (picked) {
      // Its cuts are not always next to each other. Go back the way Next came.
      j = (pieceOf(i, picked).cuts.findLast((n) => n - 1 < step) ?? step) - 1;
    }
    if (j < 0) {
      i--;
      j = data[i]?.cuts.length - 1;
    }
    show(i, j);
  }
  function show(i, j) {
    if (!data[i]) return;
    if (picked && (i !== sheet || !pieceOf(i, picked).cuts.includes(j + 1))) picked = "";
    sheet = i;
    step = j;
    refreshCut();
    save();
  }
  // One drawing of the whole sheet as the plan has it at the current cut: pieces
  // already free, pieces to cut again, offcuts and the piece under the blade.
  // Green and a check are only for cuts marked done, never for how far one has looked.
  const icons = {
    part: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="5" width="15" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    done: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M5.6 10.3l3 3 5.8-6.2" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    keep: '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="5.5" r="2.6"/><circle cx="5" cy="14.5" r="2.6"/><path d="M7.2 7l10 8.5M7.2 13l10-8.5"/></g></svg>',
    off: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    trim: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.8l8 14.2H2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 8v4.2M10 14.6v.1" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  };
  const kinds = { part: "Final size", keep: "Cut again later", off: "Offcut", trim: "Edge trim" };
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

  // The sheet as it lies at the saw before cut j: what is free, what is waiting
  // for another cut and what is offcut. The piece being cut is drawn apart. A cut
  // marked done out of order counts too, unless it needs cut j first.
  function sheetAt(i, j) {
    const s = data[i],
      free = new Set(),
      after = new Set([j]),
      offcuts = [],
      pending = new Map([["Stock", stock(s)]]);
    for (const [k, t] of s.cuts.entries()) {
      if (after.has(parseInt(t.ref, 10) - 1)) after.add(k);
      if (after.has(k) || (k > j && !checked(i, k))) continue;
      pending.delete(t.ref);
      for (const o of t.out) {
        if (o.kind === "part") free.add(o.ref);
        else if (o.kind === "keep") pending.set(o.ref, o.rect);
        else if (o.kind === "off") offcuts.push(o.rect);
      }
    }
    pending.delete(s.cuts[j].ref);
    return { free, offcuts, pending };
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
      const cut = checked(sheet, p.step - 1),
        free = now.free.has(p.id);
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
        (cut ? " · Done" : " · Cut " + p.step) +
        "</title>" +
        rect(p.rect, cut ? "gDone" : free ? "gFree" : "gFuture") +
        (free ? label(p.rect, compact(p.rect)) : "") +
        "</g>";
    }
    svg += rect(t.rect, "gInputEdge");
    if (picked) svg += rect(pieceOf(sheet, picked).rect, "gPicked");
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
    // Name and size of each piece that goes back on the saw, clear of the measurement.
    const taken = [[cx - tagW / 2, cy - tagH / 2, tagW, tagH]];
    const pieceTag = (ref, r) => {
      const [x, y, w, h] = area(r),
        size = Math.min(w, h) < 18 ? 10.5 : 12.5,
        tall = size + 7,
        side = h > w;
      for (const text of [ref + " · " + compact(r), compact(r)]) {
        const long = text.length * size * 0.6 + 12;
        if (Math.max(w, h) < long + 4) continue;
        for (const at of [0.25, 0.75, 0.5, 0.14, 0.86, 0.38, 0.62]) {
          const [tw, th] = side ? [tall, long] : [long, tall];
          const px = side ? x + w / 2 : Math.max(x + tw / 2 + 2, Math.min(x + w - tw / 2 - 2, x + w * at)),
            py = side ? Math.max(y + th / 2 + 2, Math.min(y + h - th / 2 - 2, y + h * at)) : y + h / 2;
          const at4 = [px - tw / 2, py - th / 2, tw, th];
          if (taken.some(([a, b, c, d]) => at4[0] < a + c + 3 && a < at4[0] + tw + 3 && at4[1] < b + d + 3 && b < at4[1] + th + 3))
            continue;
          taken.push(at4);
          const box = (grow, cls) =>
            '<rect class="' + cls + '" x="' + n(-long / 2 - grow) + '" y="' + n(-tall / 2 - grow) + '" width="' + n(long + 2 * grow) + '" height="' + n(tall + 2 * grow) + '" rx="' + n(tall / 2) + '"/>';
          return (
            '<g class="gPiece" data-pick="' +
            ref +
            '" tabindex="0" role="button" aria-label="Cut up piece ' +
            ref +
            ", " +
            dim(r) +
            '" transform="translate(' +
            n(px) +
            " " +
            n(py) +
            ")" +
            (side ? " rotate(-90)" : "") +
            '">' +
            box(8, "gReach") +
            box(0, "gPill") +
            '<text font-size="' +
            size +
            '" text-anchor="middle" dominant-baseline="central">' +
            text +
            "</text></g>"
          );
        }
      }
      return "";
    };
    // Longest first, so a crowded sheet keeps the big pieces labeled.
    const waiting = [...now.pending, ...t.out.filter((o) => o.kind === "keep").map((o) => [o.ref, o.rect])].sort(
      ([, a], [, b]) => b[2] * b[3] - a[2] * a[3],
    );
    const tags = waiting.map(([ref, r]) => pieceTag(ref, r)).join("");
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
      "</text></g>" +
      tags +
      "</svg>";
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
    const again = o.kind === "keep",
      cut = part && checked(sheet, step);
    return (
      (again
        ? '<button type="button" data-action="pick" data-args="' + sheet + "," + o.ref + '" title="Cut up ' + o.ref + ' next" class="gChip '
        : '<div class="gChip ') +
      o.kind +
      (cut ? " done" : "") +
      '">' +
      icons[cut ? "done" : o.kind] +
      "<span><b>" +
      (o.rect ? dim(o.rect) : "No remainder") +
      "</b><small>" +
      // The name goes on the piece at the saw, so keep it when the line is cut short.
      code +
      " · " +
      (cut ? "Done" : kinds[o.kind]) +
      "</small></span>" +
      (again ? "</button>" : "</div>")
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
          : "<span>Not cut yet</span>";
    // Green on the track is what was cut. The gray under it is the cut on screen.
    const runs = [];
    for (const [n, cut] of data.flatMap((s, i) => s.cuts.map((_, j) => checked(i, j))).entries()) {
      if (!cut) continue;
      if (runs.at(-1)?.[1] === n) runs.at(-1)[1]++;
      else runs.push([n, n + 1]);
    }
    $("cutRuns").innerHTML = runs
      .map(([a, b]) => '<span class="gCut" style="left:' + (100 * a) / total + "%;width:" + (100 * (b - a)) / total + '%"></span>')
      .join("");
    $("next").disabled = atEnd();
    $("mark").disabled = state !== "Ready";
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
    $("sheetSize").textContent = dim(stock(s)) + (plan.grain ? " · grain along " + f(stock(s)[2]) : "");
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
    // Which big piece this cut is part of, and how far along it is.
    const whole = picked ? pieceOf(sheet, picked) : s.pieces.find((p) => p.big && p.cuts.includes(t.step));
    $("whole").hidden = !whole;
    if (whole)
      $("whole").innerHTML =
        "<span>" +
        (picked ? "Cutting up <b>" : "Part of <b>") +
        whole.ref +
        "</b> · " +
        dim(whole.rect) +
        " · " +
        (whole.cuts.indexOf(t.step) + 1) +
        " of " +
        whole.cuts.length +
        "</span>" +
        (picked ? '<button type="button" id="unpick">All cuts</button>' : "");
    $("whole").classList.toggle("on", Boolean(picked));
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
      '<div id="trackFill"></div><div id="cutRuns"></div>' +
      ticks +
      '<div class="timebar" aria-hidden="true"><div id="elapsed"></div></div></div>' +
      '<div class="gBody"><div class="gStage"><div id="drawing"></div><div id="banner" class="gBanner"></div></div>' +
      '<div class="gInfo"><div id="whole" class="gWhole"></div><p id="inputPiece" class="gPanel"></p>' +
      '<div class="gMeasure" aria-live="polite"><span>Cut at</span><strong id="value"></strong><em id="same">Same setting</em></div>' +
      '<p id="instruction" class="gHint"></p><div id="results" class="gChips"></div>' +
      '<div id="cutState" class="gState"></div></div></div>' +
      '<div class="gNav"><button type="button" id="back">‹ Back</button><button type="button" id="next">Next ›</button>' +
      '<button type="button" class="action" id="mark">✓ Cut done</button></div></div>';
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
      browsing = false;
      jump(0, 0);
    };
    $("cutState").onclick = (e) => {
      const action = e.target.closest("button")?.dataset.cut;
      if (action === "undo") {
        pause(true);
        undo(sheet, step);
        save(true);
        refreshCut(false);
      }
      if (action === "first") jump(sheet, depends(sheet, step));
    };
    $("whole").onclick = (e) => {
      if (e.target.id !== "unpick") return;
      picked = "";
      refreshCut(false);
    };
    $("back").onclick = () => move(-1);
    // Back and Next only turn the page. Looking ahead must never count as cutting.
    $("next").onclick = () => move(1);
    $("mark").onclick = async () => {
      if (stateOf(sheet, step) !== "Ready") return;
      pause(true);
      done.add(sheet + "-" + step);
      save(true);
      const next = upcoming(true);
      if (!next) {
        if ($("player").classList.contains("wide")) await toggleWide();
        mode = "sheets";
        render();
        $("content").scrollIntoView({ block: "start" });
      } else {
        selectedPart = "";
        show(...next);
      }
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
  if (at?.zoom) {
    view = at.view;
    if (at.line !== undefined) selection.set(at.sheet, at.line);
    if (at.big) bigPick.set(at.sheet, at.big);
    render();
    enlarge(at.sheet);
    // Closing the zoom goes back to the page it was opened from, unless a tap went on to a cut.
    $("largeMap").addEventListener("close", () => mode === "sheets" && close());
  } else if (at) {
    jump(at.sheet, at.step, at.ref);
    if (at.panel) {
      selectedPart = at.panel;
      drawStep();
    }
  }
  if (embed)
    // The full guide, here or in another tab, changed the checks.
    addEventListener("storage", (event) => {
      if (event.key !== key && event.key !== null) return;
      try {
        if (!restore(event.newValue)) done = new Set();
      } catch {
        return;
      }
      if (mode !== "sheets") return;
      for (const i of data.keys()) redraw(i);
      overviewTitle();
    });
}
