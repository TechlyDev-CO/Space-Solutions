import { useState } from "react";
import { importCabinetQuoteBackup } from "@cabinet-studio/shop";

interface BackupPanelProps {
  onImport: (text: string) => void;
}

export function BackupPanel({ onImport }: BackupPanelProps) {
  const [note, setNote] = useState("");
  return (
    <section className="flex flex-col gap-2 rounded-card border border-edge p-4">
      <h2 className="text-lg font-semibold">Cabinet Quote backup</h2>
      <label className="min-h-11 self-start rounded-full border border-edge px-4 py-2">
        Choose a backup
        <input
          className="sr-only"
          type="file"
          accept="application/json,.json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void file.text().then((text) => {
              let data: unknown;
              try {
                data = JSON.parse(text);
              } catch {
                setNote("That file is not JSON.");
                return;
              }
              const imported = importCabinetQuoteBackup(data);
              if (!imported.jobs.length && imported.errors.length) {
                setNote(imported.errors[0]);
                return;
              }
              setNote(imported.errors.length ? imported.errors[0] : `${imported.jobs.length} job${imported.jobs.length === 1 ? "" : "s"} ready.`);
              onImport(text);
            });
          }}
        />
      </label>
      {note ? <p className="text-sm">{note}</p> : null}
    </section>
  );
}
