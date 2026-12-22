import { textPdf, type MaterialEstimate } from "@cabinet-studio/shop";
import { downloadText, usd } from "./money";

export function proposalTerms(total: number | null, depositPct?: number | null, leadTime?: string) {
  if (total == null) return [];
  const notes: string[] = [];
  if (depositPct && depositPct > 0 && depositPct <= 100) {
    const depositCents = Math.round((Math.round(total * 100) * depositPct) / 100);
    notes.push(`Deposit (${depositPct}%): ${usd.format(depositCents / 100)}`);
  }
  if (leadTime?.trim()) notes.push("Lead time: " + leadTime.trim());
  return notes;
}

export function proposalLines(estimate: MaterialEstimate, depositPct?: number | null, leadTime?: string) {
  if (estimate.total == null || !estimate.complete || estimate.sell == null) return [];
  return [
    "Cabinets: " + usd.format(estimate.sell),
    ...estimate.lines
      .filter((line) => ["installation", "discount", "tax"].includes(line.id) && line.amount)
      .map((line) => line.label + ": " + usd.format(line.amount!)),
    "Total: " + usd.format(estimate.total),
    ...proposalTerms(estimate.total, depositPct, leadTime),
  ];
}

export function downloadQuote(title: string, lines: string[]) {
  if (lines.length)
    downloadText(title.replace(/\s+/g, "-").toLowerCase() + "-quote.pdf", textPdf(title, lines), "application/pdf");
}
