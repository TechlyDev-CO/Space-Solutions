/** Shared class strings for the design layer. Targets are 44 px (spec principle 6). */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink";

const base = `inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none ${focusRing}`;
export const btnPrimary = `${base} bg-saw text-on-saw hover:brightness-95`;
export const btnQuiet = `${base} border border-edge bg-panel text-ink hover:bg-ply`;
/** A small file action, such as a download. */
export const btnFile = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-edge bg-panel px-4 text-sm font-medium transition-colors hover:bg-ply [&>svg]:size-4 [&>svg]:text-saw-ink ${focusRing}`;
export const chip =
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-medium leading-5";
