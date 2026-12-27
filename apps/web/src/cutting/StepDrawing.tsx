import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { sizes, stockOf, type PlanCut, type Rect } from "./checklist";
import type { Guide } from "./useGuide";

type Edge = "top" | "left" | "bottom";

/** The edge a cut is measured from, as the sheet is drawn. */
const edgeOf = (cut: PlanCut, turned: boolean): Edge => (cut.axis === "x" ? (turned ? "left" : "top") : turned ? "bottom" : "left");
const n = (v: number) => v.toFixed(1);
const onKey = (act: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
};

/**
 * One drawing of the whole sheet as it is at the current cut: pieces already free, pieces to cut again, offcuts and
 * the piece under the blade. Green is only for cuts marked done, never for how far one has looked.
 */
export function StepDrawing({ guide, onEdge }: { guide: Guide; onEdge: (edge: Edge) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [[W, H], setSize] = useState([0, 0]);
  const { plan, work, sheet: i, step, picked, panel } = guide;
  const sheet = plan.sheets[i];
  const cut = sheet.cuts[step];
  const [, , L, D] = stockOf(sheet);

  useLayoutEffect(() => {
    const node = box.current!;
    const read = () => setSize([node.clientWidth, node.clientHeight]);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  // The sheet is drawn lengthwise or turned a quarter turn, whichever is larger on this screen. Turning maps the top
  // edge to the left and the left edge to the bottom, so each cut is still measured from the side marked on it.
  const pad = 14;
  const top = step === 0 ? 40 : pad;
  const flat = Math.min((W - 2 * pad) / L, (H - top - pad) / D);
  const upright = Math.min((W - 2 * pad) / D, (H - top - pad) / L);
  const turned = upright > flat * 1.04;
  const edge = edgeOf(cut, turned);
  useLayoutEffect(() => onEdge(edge), [edge]);

  return (
    <div className="gDrawing" ref={box}>
      {W && H ? draw() : null}
    </div>
  );

  function draw() {
    const { dim, compact, f } = sizes(plan);
    const k = Math.max(0.0001, turned ? upright : flat);
    const ox = (W - (turned ? D : L) * k) / 2;
    const oy = top + (H - top - pad - (turned ? L : D) * k) / 2;
    // Plan coordinates run along the sheet length (x) and across it (y).
    const pt = (x: number, y: number) => (turned ? [ox + y * k, oy + (L - x) * k] : [ox + x * k, oy + y * k]);
    const area = ([y, x, l, w]: Rect) => {
      const [x1, y1] = pt(x, y);
      const [x2, y2] = pt(x + l, y + w);
      return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
    };
    const face = (r: Rect, cls: string, key?: string | number) => {
      const [x, y, width, height] = area(r).map(n);
      return <rect key={key} className={cls} x={x} y={y} width={width} height={height} />;
    };
    // Fit a size label inside its panel, turning it along narrow strips.
    const label = (r: Rect) => {
      const text = compact(r);
      const [x, y, w, h] = area(r);
      for (const size of [15, 13, 11.5, 10]) {
        const long = text.length * size * 0.62 + 8;
        for (const side of [false, true])
          if ((side ? h : w) >= long && (side ? w : h) >= size + 5)
            return (
              <text
                className="gSize"
                fontSize={size}
                transform={`translate(${n(x + w / 2)} ${n(y + h / 2)})${side ? " rotate(-90)" : ""}`}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {text}
              </text>
            );
      }
      return null;
    };

    const now = work.sheetAt(i, step);
    const value = f(cut.value);
    // Blade path, centered on the kerf, and the measured section up to it.
    const [y, x, l, w] = cut.rect;
    const across = cut.axis === "x";
    const at = (across ? y : x) + cut.value + plan.kerf * 50;
    const [b1x, b1y] = across ? pt(x, at) : pt(at, y);
    const [b2x, b2y] = across ? pt(x + l, at) : pt(at, y + w);
    const blade = `M${n(b1x)} ${n(b1y)}L${n(b2x)} ${n(b2y)}`;
    const middle = across ? x + l / 2 : y + w / 2;
    const [d1x, d1y] = across ? pt(middle, y) : pt(x, middle);
    const [d2x, d2y] = across ? pt(middle, y + cut.value) : pt(x + cut.value, middle);
    const span = Math.hypot(d2x - d1x, d2y - d1y) || 1;
    const ux = (d2x - d1x) / span;
    const uy = (d2y - d1y) / span;
    const tick = (px: number, py: number) => `M${n(px - uy * 6)} ${n(py + ux * 6)}l${n(uy * 12)} ${n(-ux * 12)}`;
    const font = Math.max(14, Math.min(19, W / 26));
    const tagW = value.length * font * 0.62 + 14;
    const tagH = font + 10;
    // Keep the measurement beside a short section instead of covering it.
    const along = Math.abs(ux) > 0.5 ? tagW : tagH;
    let cx = (d1x + d2x) / 2;
    let cy = (d1y + d2y) / 2;
    if (span < along + 10) {
      cx = d2x + ux * (along / 2 + 9);
      cy = d2y + uy * (along / 2 + 9);
    }
    cx = Math.max(tagW / 2 + 2, Math.min(W - tagW / 2 - 2, cx));
    cy = Math.max(tagH / 2 + 2, Math.min(H - tagH / 2 - 2, cy));

    // Name and size of each piece that goes back on the saw, clear of the measurement.
    const taken = [[cx - tagW / 2, cy - tagH / 2, tagW, tagH]];
    const pieceTag = (ref: string, r: Rect): ReactNode => {
      const [x, y, w, h] = area(r);
      const size = Math.min(w, h) < 18 ? 10.5 : 12.5;
      const tall = size + 7;
      const side = h > w;
      for (const text of [ref + " · " + compact(r), compact(r)]) {
        const long = text.length * size * 0.62 + 12;
        if (Math.max(w, h) < long + 4) continue;
        for (const at of [0.25, 0.75, 0.5, 0.14, 0.86, 0.38, 0.62]) {
          const [tw, th] = side ? [tall, long] : [long, tall];
          const px = side ? x + w / 2 : Math.max(x + tw / 2 + 2, Math.min(x + w - tw / 2 - 2, x + w * at));
          const py = side ? Math.max(y + th / 2 + 2, Math.min(y + h - th / 2 - 2, y + h * at)) : y + h / 2;
          const [bx, by] = [px - tw / 2, py - th / 2];
          if (taken.some(([a, b, c, d]) => bx < a + c + 3 && a < bx + tw + 3 && by < b + d + 3 && b < by + th + 3)) continue;
          taken.push([bx, by, tw, th]);
          const pill = (grow: number, cls: string) => (
            <rect
              className={cls}
              x={n(-long / 2 - grow)}
              y={n(-tall / 2 - grow)}
              width={n(long + 2 * grow)}
              height={n(tall + 2 * grow)}
              rx={n(tall / 2)}
            />
          );
          const pick = () => guide.go(i, (cutsOf(ref).find((c) => !work.checked(i, c - 1)) ?? cutsOf(ref)[0]) - 1, { picked: ref });
          return (
            <g key={ref} transform={`translate(${n(px)} ${n(py)})${side ? " rotate(-90)" : ""}`}>
              <g
                className="gPiece"
                data-pick={ref}
                tabIndex={0}
                role="button"
                aria-label={`Cut up piece ${ref}, ${dim(r)}`}
                onClick={pick}
                onKeyDown={onKey(pick)}
              >
                {pill(8, "gReach")}
                {pill(0, "gPill")}
                <text fontSize={size} textAnchor="middle" dominantBaseline="central">
                  {text}
                </text>
              </g>
            </g>
          );
        }
      }
      return null;
    };
    const cutsOf = (ref: string) => work.piece(i, ref).cuts;
    // Longest first, so a crowded sheet keeps the big pieces labeled.
    const waiting = [...now.pending, ...cut.out.flatMap((o): [string, Rect][] => (o.kind === "keep" ? [[o.ref, o.rect!]] : []))].sort(
      ([, a], [, b]) => b[2] * b[3] - a[2] * a[3],
    );

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="group"
        aria-label={`Sheet ${sheet.num} of ${plan.sheets.length}. Cut ${cut.step}: ${dim(cut.rect)} panel, cut at ${value} from the ${edge} edge.`}
      >
        {face(stockOf(sheet), "gStock")}
        {now.offcuts.map((r, at) => face(r, "gOff", at))}
        {[...now.pending].map(([ref, r]) => face(r, "gLater", ref))}
        {face(cut.rect, "gInput")}
        {cut.out.map((o, at) => (o.kind === "off" ? face(o.rect!, "gInputOff", at) : null))}
        {sheet.parts.map((p) => {
          const done = work.checked(i, p.step - 1);
          const free = now.free.has(p.id);
          const open = () => guide.go(i, p.step - 1, { panel: p.id });
          return (
            <g
              key={p.id}
              data-panel={p.id}
              className={p.id === panel ? "picked" : undefined}
              tabIndex={0}
              role="button"
              aria-label={`Piece ${p.id.split("-").at(-1)}, ${dim(p.rect)}, cut ${p.step}`}
              onClick={open}
              onKeyDown={onKey(open)}
            >
              <title>{`${p.tag}/${p.id.split("-").at(-1)} · ${dim(p.rect)}${done ? " · Done" : " · Cut " + p.step}`}</title>
              {face(p.rect, done ? "gDone" : free ? "gFree" : "gFuture")}
              {free ? label(p.rect) : null}
            </g>
          );
        })}
        {face(cut.rect, "gInputEdge")}
        {picked ? face(work.piece(i, picked).rect, "gPicked") : null}
        <path className="gDim" d={`M${n(d1x)} ${n(d1y)}L${n(d2x)} ${n(d2y)}`} />
        <path className="gTick" d={tick(d1x, d1y) + tick(d2x, d2y)} />
        <path className="gBladeHalo" d={blade} />
        <path className="gBladeBase" d={blade} />
        {/* A new key draws the blade path again for each cut. */}
        <path key={i + "-" + step} className="gBlade" pathLength={1} d={blade} />
        <g className="gTag">
          <rect x={n(cx - tagW / 2)} y={n(cy - tagH / 2)} width={n(tagW)} height={n(tagH)} rx={6} />
          <text x={n(cx)} y={n(cy)} fontSize={n(font)} textAnchor="middle" dominantBaseline="central">
            {value}
          </text>
        </g>
        {waiting.map(([ref, r]) => pieceTag(ref, r))}
      </svg>
    );
  }
}
