import { breakdownCsv, shopReportPdf, spreadsheetXml, textPdf, type MaterialEstimate } from "@cabinet-studio/shop";
import { downloadText, usd } from "./money";

interface SendStepProps {
  example?: boolean;
  projectName: string;
  quoteName: string;
  link: string;
  estimate: MaterialEstimate;
  expert: boolean;
  remote: boolean;
  shared: string[];
  setShared: (ids: string[]) => void;
  documents: Array<{ id: string; title: string; image?: string }>;
}

export function SendStep({
  example,
  projectName,
  quoteName,
  link,
  estimate,
  expert,
  remote,
  shared,
  setShared,
  documents,
}: SendStepProps) {
  const title = quoteName || projectName;
  const lines = [
    "Cabinets: " + usd.format(estimate.sell ?? 0),
    ...estimate.lines
      .filter((line) => ["installation", "discount", "tax"].includes(line.id) && line.amount)
      .map((line) => line.label + ": " + usd.format(line.amount!)),
    "Total: " + usd.format(estimate.total ?? 0),
  ];
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-semibold">Client quote</h2>
      {example ? (
        <p>The quote PDF shows the client price. Keep the shop report and cost breakdown with your team.</p>
      ) : (
        <>
          <p>
            Anyone with the link can view this quote, the saved layout and the images you select. Shop costs stay private.
            Creating a link does not send an email.
          </p>
          {!remote && <p className="text-warn">Sample mode · Links only work in this browser.</p>}
        </>
      )}
      {estimate.total == null ? (
        <p className="text-warn">Return to Price to resolve missing items before sharing.</p>
      ) : (
        <section className="studio-panel">
          <h3 className="font-semibold">{title}</h3>
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      )}
      {documents.map((doc) => (
        <label className="flex gap-3 items-center" key={doc.id}>
          <input
            type="checkbox"
            checked={shared.includes(doc.id)}
            onChange={(e) => setShared(e.target.checked ? [...shared, doc.id] : shared.filter((id) => id !== doc.id))}
          />
          <img src={doc.image} alt="" className="h-14 w-20 object-cover rounded" />
          Include {doc.title}
        </label>
      ))}
      {link && (
        <p className="break-all text-sm">
          Last saved version ·{" "}
          <a className="underline" target="_blank" rel="noreferrer" href={link}>
            {link}
          </a>
        </p>
      )}
      <button
        type="button"
        disabled={estimate.total == null}
        className="min-h-11 self-start rounded-full border border-edge px-5 disabled:opacity-50"
        onClick={() =>
          downloadText(`${title.replace(/\s+/g, "-").toLowerCase()}-quote.pdf`, textPdf(title, lines), "application/pdf")
        }
      >
        Quote PDF
      </button>
      {expert ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() =>
              downloadText(
                "shop-report.pdf",
                shopReportPdf({
                  title: `${title} shop report`,
                  lines: estimate.lines,
                  makeCost: estimate.makeCost,
                  buyCost: estimate.buyCost,
                  cheaper: estimate.cheaper,
                  cost: estimate.cost,
                  sell: estimate.sell,
                  partialTotalLabel: estimate.partialTotalLabel,
                }),
                "application/pdf",
              )
            }
          >
            Shop report
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() => downloadText("breakdown.csv", breakdownCsv(estimate.lines), "text/csv")}
          >
            Breakdown CSV
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() =>
              downloadText(
                "quote.xls",
                spreadsheetXml(title, [
                  ["Label", "Amount"],
                  ...estimate.lines.map((line) => [line.label, line.amount == null ? "" : String(line.amount)]),
                ]),
                "application/vnd.ms-excel",
              )
            }
          >
            Excel workbook
          </button>
        </div>
      ) : null}
    </div>
  );
}
