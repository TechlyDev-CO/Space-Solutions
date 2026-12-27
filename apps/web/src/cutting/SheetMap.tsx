import type { KeyboardEvent, ReactNode } from "react";
import { sizes, stockOf, type Rect } from "./checklist";
import type { Guide } from "./useGuide";

/** What tapping something on a sheet does. */
export interface MapActions {
  onLine: (sheet: number, step: number) => void;
  onPart: (sheet: number, step: number, id: string) => void;
  onBig: (sheet: number, ref: string) => void;
}

/** Fit a size to its actual rectangle. Long narrow strips read along their long side. */
function fitSize(l: number, w: number, a: string, b: string, max = 345) {
  const across = [false, true].flatMap((turned) => {
    const [W, H] = turned ? [w, l] : [l, w];
    return [[a + b], [a, b]].map((lines) => {
      // Every character of the number font is as wide as the next.
      const longest = Math.max(...lines.map((line) => line.length * 0.62));
      const font = Math.max(1, Math.min(max, (W - 68) / longest, (H - 56) / (lines.length * 1.1)));
      return { font, turned, lines, score: font * (turned ? 0.79 : 1) * (lines.length === 2 ? 0.94 : 1) };
    });
  });
  return across.sort((x, y) => y.score - x.score)[0];
}

function Size({ rect: [x, y, l, w], guide, name = "", max }: { rect: Rect; guide: Guide; name?: string; max?: number }) {
  const { f } = sizes(guide.plan);
  const { font, turned, lines } = fitSize(l, w, name + f(l), "×" + f(w), max);
  return (
    <g transform={`translate(${y + l / 2} ${x + w / 2}) rotate(${turned ? -90 : 0})`} fontSize={font} textAnchor="middle">
      {lines.map((line, n) => (
        <text key={n} y={font * (0.34 + 1.09 * (n - (lines.length - 1) / 2))}>
          {line}
        </text>
      ))}
    </g>
  );
}

const Box = ({ rect: [x, y, l, w], className }: { rect: Rect; className: string }) => (
  <rect x={y} y={x} width={l} height={w} className={className} />
);

// Uneven, so the lines read as wood grain and not as cuts.
const GRAIN = [0.04, 0.11, 0.15, 0.24, 0.31, 0.36, 0.46, 0.52, 0.59, 0.68, 0.72, 0.81, 0.88, 0.95];

function Sheet({ guide, i, label, children }: { guide: Guide; i: number; label: string; children: ReactNode }) {
  const [, , l, w] = stockOf(guide.plan.sheets[i]);
  return (
    <svg viewBox={`0 0 ${l} ${w}`} role="group" aria-label={`Sheet ${i + 1}, ${label}`}>
      <rect width={l} height={w} className="board" />
      {children}
      {guide.plan.grain ? <path data-grain="" className="grain" d={GRAIN.map((y) => `M0 ${y * w}h${l}`).join("")} /> : null}
    </svg>
  );
}

const onKey = (act: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
};

/** Pieces of one size share a tone. The tones are in cut-guide.css. */
const tone = (n: number) => "tone" + (n % 7);

/** Every finished piece with its size, and every cut line. The dashed lines can be cut now. */
export function PieceMap({ guide, i, line, actions }: { guide: Guide; i: number; line?: number; actions: MapActions }) {
  const { work, plan } = guide;
  const { parts, cuts } = plan.sheets[i];
  const size = sizes(plan);
  const ready = work.ready(i);
  return (
    <Sheet guide={guide} i={i} label="finished dimensions in placement order">
      {parts.map((p) => {
        const done = work.checked(i, p.step - 1);
        const [x, y, l, w] = p.rect;
        const open = () => actions.onPart(i, p.step - 1, p.id);
        return (
          <g
            key={p.id}
            data-panel={p.id}
            data-done={done}
            tabIndex={0}
            role="button"
            aria-label={`Piece ${p.id.split("-").at(-1)}, ${size.dim(p.rect)}, cut ${p.step}`}
            onClick={open}
            onKeyDown={onKey(open)}
          >
            <title>{`${p.id} · ${size.dim(p.rect)}${done ? " · Done" : ""}`}</title>
            <Box rect={p.rect} className={"face " + (done ? "cutFace" : tone(+p.tag.slice(1) - 1))} />
            <Size rect={p.rect} guide={guide} />
            {done && Math.min(l, w) > 930 ? <path d={`M${y + 70} ${x + 135} l66 66 127 -136`} className="tick" /> : null}
          </g>
        );
      })}
      {cuts.map((cut, j) => {
        const [x, y, l, w] = cut.rect;
        const d = cut.axis === "x" ? `M${y} ${x + cut.value} h${l}` : `M${y + cut.value} ${x} v${w}`;
        const { set, length, way } = size.line(cut);
        return (
          <g
            key={cut.step}
            role="button"
            tabIndex={0}
            aria-label={`Measure cut ${cut.step}, ${way}, ${set}`}
            data-line={j}
            data-ready={ready.includes(j) ? cut.step : undefined}
            className={line === j ? "selectedLine" : undefined}
            onClick={() => actions.onLine(i, j)}
            onKeyDown={onKey(() => actions.onLine(i, j))}
          >
            <title>{`Cut ${cut.step} · ${way} · ${set} · ${length} long`}</title>
            <path d={d} className="visibleLine" />
            <path d={d} className="hitLine" />
          </g>
        );
      })}
    </Sheet>
  );
}

/** The same sheet after its long cuts only: each strip is one piece to pick. */
export function BigMap({ guide, i, picked, actions }: { guide: Guide; i: number; picked?: string; actions: MapActions }) {
  const { work, plan } = guide;
  const { parts, pieces } = plan.sheets[i];
  const { dim } = sizes(plan);
  const big = pieces.filter((p) => p.big);
  const inside = new Set(big.flatMap((p) => p.parts));
  return (
    <Sheet guide={guide} i={i} label="pieces left by the big cuts">
      {parts
        .filter((p) => !inside.has(p.id))
        .map((p) => (
          <g key={p.id}>
            <Box rect={p.rect} className="face tone0" />
            <Size rect={p.rect} guide={guide} />
          </g>
        ))}
      {big.map((p, n) => {
        const done = work.pieceDone(i, p);
        const pick = () => actions.onBig(i, p.ref);
        return (
          <g
            key={p.ref}
            className={done ? "cut" : undefined}
            data-big={p.ref}
            tabIndex={0}
            role="button"
            aria-pressed={picked === p.ref}
            aria-label={`Big piece ${p.ref}, ${dim(p.rect)}`}
            onClick={pick}
            onKeyDown={onKey(pick)}
          >
            <title>{`${p.ref} · ${dim(p.rect)}${done ? " · Done" : ""}`}</title>
            <Box rect={p.rect} className={"bigFace " + (done ? "cutFace" : tone(n + 1))} />
            {parts
              .filter((v) => p.parts.includes(v.id))
              .map((v) => (
                <Box key={v.id} rect={v.rect} className="bigInside" />
              ))}
            <Size rect={p.rect} guide={guide} name={p.ref + " · "} max={520} />
            <Box rect={p.rect} className="bigEdge" />
          </g>
        );
      })}
    </Sheet>
  );
}
