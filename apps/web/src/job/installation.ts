export const steps = [
  ["pack", "Pack-out & hardware", "Check panels, fittings, fixings and tools."],
  ["studs", "Studs & laser datum", "Mark supports, services and the floor high point."],
  ["base", "Base cabinets", "Level, shim and fasten the base run."],
  ["upper", "Upper cabinets", "Check alignment and secure adjoining boxes."],
  ["scribe", "Fillers & trim", "Scribe edges and fit molding."],
  ["reveal", "Final reveal & handoff", "Adjust doors and drawers, then review with the client."],
] as const;

export interface Installation {
  date?: string;
  lead?: string;
  checked?: string[];
  complete?: boolean;
  notes?: { id: string; text: string; time: string; done: boolean }[];
}

export function readyForHandoff(site: Installation): boolean {
  const { checked } = site;
  return (
    Array.isArray(checked) &&
    steps.every(([id]) => checked.includes(id)) &&
    (site.notes === undefined || (Array.isArray(site.notes) && site.notes.every((note) => note?.done === true)))
  );
}
