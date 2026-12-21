import type { Scene } from "./design";
import { Elevation } from "./Elevation";
import { useState } from "react";
import { CheckIcon, ImageIcon, PlusIcon } from "../lib/icons";
import type { JobDetails } from "../book";
import { btnPrimary, btnQuiet } from "../ui/cls";

const steps = [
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

export function Install({
  details,
  onDetails,
  image,
  onDesign,
  scene,
}: {
  scene?: Scene;
  details: JobDetails;
  onDetails: (d: JobDetails) => void;
  image?: string;
  onDesign: () => void;
}) {
  const site = details.site ?? {};
  const checked = site.checked ?? [];
  const notes = site.notes ?? [];
  const count = steps.filter(([id]) => checked.includes(id)).length;
  const [note, setNote] = useState("");
  const ready = count === steps.length && notes.every((n) => n.done);
  function update(patch: Partial<Installation>) {
    onDetails({ ...details, site: { ...site, complete: false, ...patch } });
  }
  return (
    <div className="install-layout">
      <section className="studio-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Site install</h2>
          <button
            className={site.complete ? btnQuiet : btnPrimary}
            disabled={!ready && !site.complete}
            onClick={() => update({ complete: !site.complete })}
          >
            <CheckIcon className="size-4" />
            {site.complete ? "Reopen install" : "Mark install complete"}
          </button>
        </div>
        <div className="studio-form my-5 grid gap-3 sm:grid-cols-2">
          <label>
            Install date
            <input type="date" value={site.date ?? ""} onChange={(e) => update({ date: e.target.value })} />
          </label>
          <label>
            Lead technician
            <input maxLength={100} value={site.lead ?? ""} onChange={(e) => update({ lead: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            Site address
            <input
              maxLength={300}
              value={details.address}
              onChange={(e) => onDetails({ ...details, address: e.target.value })}
            />
          </label>
        </div>
        <div className="flex justify-between">
          <strong>Installation sequence</strong>
          <span>
            {count} / {steps.length} done
          </span>
        </div>
        <progress value={count} max={steps.length} className="my-3 h-2 w-full" />
        {steps.map(([id, title, description]) => (
          <label key={id} className="site-check">
            <input
              type="checkbox"
              checked={checked.includes(id)}
              onChange={(e) =>
                update({ checked: e.target.checked ? [...checked, id] : checked.filter((key) => key !== id) })
              }
            />
            <span>
              <strong>{title}</strong>
              <small>{description}</small>
            </span>
          </label>
        ))}
        <p role="status" className="mt-4 text-sm text-mute">
          {site.complete
            ? "Installation complete"
            : ready
              ? "Ready for handoff"
              : "Finish all steps and resolve open notes before handoff."}
        </p>
      </section>
      <div className="space-y-4">
        <section className="studio-panel">
          <h2 className="mb-3 text-lg font-semibold">Design reference</h2>
          {scene && (
            <p className="mb-3 text-sm text-mute">
              {scene.run.width}″ W × {scene.run.height}″ H × {scene.run.depth}″ D · {scene.box.name}
            </p>
          )}
          {!image && scene && <Elevation run={scene.run} />}
          {image && (
            <img className="mb-3 max-h-64 w-full rounded-xl object-contain" src={image} alt="Project reference" />
          )}
          <button className={btnQuiet} onClick={onDesign}>
            <ImageIcon className="size-4" />
            View design
          </button>
        </section>
        <section className="studio-panel">
          <h2 className="mb-3 text-lg font-semibold">Site punch list</h2>
          {notes.map((n) => (
            <label key={n.id} className="site-check">
              <input
                type="checkbox"
                checked={n.done}
                onChange={() =>
                  update({ notes: notes.map((item) => (item.id === n.id ? { ...item, done: !item.done } : item)) })
                }
              />
              <span>
                <strong>{n.text}</strong>
                <small>{new Date(n.time).toLocaleString()}</small>
              </span>
            </label>
          ))}
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              update({
                notes: [
                  ...notes,
                  { id: crypto.randomUUID(), text: note.trim(), time: new Date().toISOString(), done: false },
                ],
              });
              setNote("");
            }}
          >
            <input
              className="studio-input flex-1"
              aria-label="Add site note"
              placeholder="Add site note"
              maxLength={700}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className={btnPrimary} disabled={!note.trim()}>
              <PlusIcon className="size-4" /> Log
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
