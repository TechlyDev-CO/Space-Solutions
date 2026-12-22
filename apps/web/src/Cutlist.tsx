import { useEffect, useMemo, useState } from "react";
import type { JobPart } from "@cabinet-studio/shop";
import { layoutCsv, partLabels, textPdf } from "@cabinet-studio/shop";
import type { Settings } from "@cabinet-studio/settings";
import { optimize, type CutResult } from "@cabinet-studio/cutlist";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { playbackCuts } from "./cutting/plan";
import { MODE_LABEL } from "./copy";

export function Cutlist({
  clientName,
  projectName,
  settings,
  parts,
  onImport,
}: {
  clientName: string;
  projectName: string;
  settings: Settings;
  parts: JobPart[];
  onImport: () => void;
}) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  const result = useMemo(
    () =>
      optimize(
        {
          parts,
          stock: {
            lengthIn: settings.stock.sheetLengthIn,
            widthIn: settings.stock.sheetWidthIn,
            quantity: settings.stock.quantity,
            cost: settings.stock.sheetCost,
          },
          kerfIn: settings.stock.kerfIn,
          trimIn: settings.stock.trimIn,
          mode: settings.cutting.mode,
          grain: parts.some((part) => part.grain),
        },
        settings.cutting.goalOrder,
      ),
    [parts, settings],
  );

  const schedule = useMemo(() => {
    const sheets = result.sheets.map((sheet) => playbackCuts(sheet, settings.stock.kerfIn, settings.stock.trimIn));
    return sheets.some((cuts) => !cuts) ? null : sheets.flatMap((cuts) => cuts ?? []);
  }, [result, settings.stock.kerfIn, settings.stock.trimIn]);
  const steps = schedule ?? [];
  const current = steps[Math.min(step, Math.max(steps.length - 1, 0))];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setStep((value) => {
        if (value >= steps.length - 1) {
          setPlaying(false);
          return value;
        }
        return value + 1;
      });
    }, 700);
    return () => window.clearInterval(timer);
  }, [playing, steps.length]);

  if (parts.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Cut list</h1>
        <p className="text-sm text-muted-foreground">Import parts before optimizing this job.</p>
        <Button type="button" className="self-start" onClick={onImport}>
          Import parts
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Cut list</h1>
        <p className="text-sm text-muted-foreground">
          {clientName}, {projectName}
        </p>
      </div>
      <Card className="max-w-lg">
        <CardHeader>
          <CardTitle>{result.estimateOnly ? "Estimated material" : "This layout"}</CardTitle>
          <CardDescription>{MODE_LABEL[result.mode]}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-3">
            <Stat label="Sheets" value={String(result.sheetCount)} detail={result.estimateOnly ? "Estimate, no saw layout" : MODE_LABEL[result.mode]} />
            <Stat
              label="Cuts"
              value={result.estimateOnly ? "None" : String(result.cutCount)}
              detail={result.estimateOnly ? "Subcontract buys the cutting" : `${result.cutLengthIn} in of cut`}
            />
            <Stat
              label="Left out"
              value={String(result.unplaced.length)}
              detail={result.unplaced[0]?.reason ?? "Every part is on a sheet"}
            />
          </dl>
        </CardContent>
      </Card>
      {result.estimateOnly ? null : !schedule ? (
        <p role="alert">Couldn’t verify the cut sequence. Check the sheet size, trim and kerf before cutting.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => setPlaying((value) => !value)}>
              {playing ? "Pause" : "Play"}
            </Button>
            <Button type="button" variant="outline" disabled={step <= 0} onClick={() => setStep((value) => Math.max(0, value - 1))}>
              Back
            </Button>
            <p className="text-sm text-muted-foreground">
              {steps.length === 0
                ? "No cuts"
                : `Cut ${Math.min(step, steps.length - 1) + 1} of ${steps.length}${current ? `, sheet ${current.sheet}, ${current.label}` : ""}`}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={step >= steps.length - 1}
              onClick={() => setStep((value) => Math.min(steps.length - 1, value + 1))}
            >
              Next
            </Button>
          </div>
          <div className="flex flex-wrap items-start gap-4">
            {result.sheets.map((sheet) => (
              <SheetCard key={sheet.index} result={result} sheetIndex={sheet.index} active={current} />
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => downloadText(`${projectName}-cutlist.csv`, layoutCsv(result.sheets), "text/csv")}>
          Download CSV
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            downloadText(
              `${projectName}-cutlist.pdf`,
              textPdf(`${projectName} cut list`, [
                `${result.sheetCount} sheets`,
                `${result.cutCount} cuts`,
                `${result.cutLengthIn} in of cut`,
                ...partLabels(result.sheets),
              ]),
              "application/pdf",
            )
          }
        >
          Download PDF
        </Button>
        <Button type="button" variant="outline" onClick={() => printLabels(partLabels(result.sheets))}>
          Print labels
        </Button>
      </div>
    </div>
  );
}

function downloadText(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function printLabels(lines: string[]) {
  const page = window.open("", "_blank");
  if (!page) return;
  const items = lines.map((line) => `<p>${line.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</p>`).join("");
  page.document.write(`<!doctype html><title>Labels</title><style>body{font-family:sans-serif}p{border:1px solid #ccc;padding:12px}</style>${items}`);
  page.document.close();
  page.focus();
  page.print();
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      <p className="text-sm text-muted-foreground">{detail}</p>
    </div>
  );
}

function SheetCard({
  result,
  sheetIndex,
  active,
}: {
  result: CutResult;
  sheetIndex: number;
  active: CutResult["sheets"][number]["cuts"][number] | undefined;
}) {
  const sheet = result.sheets[sheetIndex - 1];
  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>Sheet {sheet.index}</CardTitle>
        <CardDescription>
          {sheet.placements.length} parts · {sheet.offcutSqIn} sq in unused
        </CardDescription>
      </CardHeader>
      <CardContent>
        <svg viewBox={`0 0 ${sheet.lengthIn} ${sheet.widthIn}`} role="img" aria-label={`Sheet ${sheet.index}`} className="h-auto w-full">
          <rect className="fill-wood" x="0" y="0" width={sheet.lengthIn} height={sheet.widthIn} />
          {sheet.placements.map((part) => (
            <g key={part.id}>
              <rect
                className="fill-card stroke-foreground"
                strokeWidth={0.25}
                x={part.xIn}
                y={part.yIn}
                width={part.lengthIn}
                height={part.widthIn}
              />
              <text className="fill-foreground" x={part.xIn + 0.4} y={part.yIn + 2.2} fontSize="2.2">
                {part.label}
              </text>
            </g>
          ))}
          {active && active.sheet === sheet.index ? (
            active.kind === "through" ? (
              <line className="stroke-destructive" strokeWidth={0.7} x1={active.x1} y1={active.y1} x2={active.x2} y2={active.y2} />
            ) : (
              <rect
                className="fill-none stroke-destructive"
                strokeWidth={0.7}
                x={active.x1}
                y={active.y1}
                width={active.x2 - active.x1}
                height={active.y2 - active.y1}
              />
            )
          ) : null}
        </svg>
      </CardContent>
    </Card>
  );
}
