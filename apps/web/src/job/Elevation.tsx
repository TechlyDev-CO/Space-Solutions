import { checkRun, widths, type RunDesign } from "./design";

/** Front elevation from the saved cabinet run, for jobs without a rendered image. */
export function Elevation({ run }: { run: RunDesign }) {
  if (checkRun(run)) return null;
  const { width, height, thickness: t, shelves, doors } = run;
  const stroke = Math.max(width, height) / 450;
  let left = 0;
  return (
    <svg
      viewBox={`-2 -2 ${width + 4} ${height + 4}`}
      aria-label="Cabinet elevation"
      role="img"
      className="mb-3 max-h-60 w-full"
      stroke="var(--saw-ink)"
      strokeWidth={stroke}
      fill="var(--panel)"
    >
      {widths(run).map((w, index) => {
        const x = left;
        left += w;
        return (
          <g key={index} transform={`translate(${x},0)`}>
            <rect width={w} height={height} fill="var(--saw-soft)" />
            <rect x={t} y={t} width={w - 2 * t} height={height - 2 * t} />
            {doors ? (
              <path
                d={`M${w - t} ${t} L${t} ${height / 2} L${w - t} ${height - t}`}
                strokeDasharray="1 1"
                fill="none"
              />
            ) : (
              Array.from({ length: shelves }, (_, i) => (
                <rect
                  key={i}
                  x={t}
                  y={((i + 1) * (height - t)) / (shelves + 1)}
                  width={w - 2 * t}
                  height={t}
                  fill="var(--saw-soft)"
                />
              ))
            )}
          </g>
        );
      })}
    </svg>
  );
}
