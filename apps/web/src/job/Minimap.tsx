import type { Ref } from "react";
import { widths, type RunDesign } from "./design";

/** Camera cone shared by the minimap and the split-view floor plan. Placed by setting `transform` on the outer group. */
export function CameraMarker({ markerRef, size }: { markerRef: Ref<SVGGElement>; size: number }) {
  return (
    <g ref={markerRef} data-camera-marker visibility="hidden">
      <g transform={`scale(${size})`}>
        <path d="M0 0 L-11 -24 Q0 -30 11 -24 Z" style={{ fill: "var(--copper, #b5622f)", fillOpacity: 0.3, stroke: "var(--copper, #b5622f)" }} strokeWidth={1.4 / size} />
        <circle r="3.6" style={{ fill: "var(--copper, #b5622f)" }} stroke="#fff" strokeWidth={1 / size} />
      </g>
    </g>
  );
}

/** Live top-down map of the walkthrough camera. Decorative: the stop list carries the same information in text. */
export function Minimap({ run, color, markerRef }: { run: RunDesign; color: string; markerRef: Ref<SVGGElement> }) {
  const { width: w, depth: d, roomDepth: r } = run;
  const margin = Math.max(w, r) * 0.05;
  let x = 0;
  return (
    <svg
      className="vw-minimap"
      aria-hidden="true"
      focusable="false"
      viewBox={`${-margin} ${-margin} ${w + margin * 2} ${r + margin * 2}`}
    >
      <rect x={0} y={0} width={w} height={r} style={{ fill: "var(--panel)", stroke: "var(--edge)" }} strokeWidth={Math.max(w, r) / 120} />
      {widths(run).map((width, i) => {
        const start = x;
        x += width;
        return (
          <rect key={i} x={start} y={0} width={width} height={d} fill={color} style={{ stroke: "var(--saw)" }} strokeWidth={Math.max(w, r) / 220} />
        );
      })}
      <CameraMarker markerRef={markerRef} size={Math.max(w, r) * 0.0042} />
    </svg>
  );
}
