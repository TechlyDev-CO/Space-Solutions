export interface LayoutPart {
  label: string;
  xIn: number;
  yIn: number;
  lengthIn: number;
  widthIn: number;
  rotated: boolean;
}

export interface LayoutSheet {
  index: number;
  placements: LayoutPart[];
}

export function partLabels(sheets: LayoutSheet[]): string[] {
  return sheets.flatMap((sheet) =>
    sheet.placements.map(
      (part) => `${part.label}    ${part.lengthIn} x ${part.widthIn} in    sheet ${sheet.index}`,
    ),
  );
}

export function layoutCsv(sheets: LayoutSheet[]): string {
  const rows = ["sheet,part,x,y,length,width,rotated"];
  for (const sheet of sheets) {
    for (const part of sheet.placements) {
      rows.push(
        [sheet.index, csvCell(part.label), part.xIn, part.yIn, part.lengthIn, part.widthIn, part.rotated ? "yes" : "no"].join(
          ",",
        ),
      );
    }
  }
  return `${rows.join("\n")}\n`;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

/** One-page text PDF. Enough for the cut summary and the customer quote. */
export function textPdf(title: string, lines: string[]): string {
  const escaped = [title, ...lines].map(pdfText).join(") Tj T* (");
  const stream = `BT /F1 12 Tf 72 740 Td 16 TL (${escaped}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return body;
}

function pdfText(value: string): string {
  // Keep the PDF ASCII so string lengths are byte offsets, including in UTF-8 downloads.
  const winAnsi = "€?‚ƒ„…†‡ˆ‰Š‹Œ?Ž??‘’“”•–—˜™š›œ?žŸ";
  return Array.from(value.normalize("NFC"), (char) => {
    const code = char.codePointAt(0)!;
    if (code < 32 || code === 127) return " ";
    if (code < 128) return /[()\\]/.test(char) ? "\\" + char : char;
    const byte = code >= 160 && code <= 255 ? code : winAnsi.indexOf(char) + 128;
    return byte < 128 ? "?" : "\\" + byte.toString(8).padStart(3, "0");
  }).join("");
}

export interface ShopReportInput {
  title: string;
  lines: Array<{ label: string; amount: number | null; source: string }>;
  makeCost: number | null;
  buyCost: number | null;
  cheaper: "make" | "buy" | null;
  cost: number | null;
  sell: number | null;
  partialTotalLabel: string;
}

function reportMoney(amount: number | null): string {
  if (amount == null) return "Price needed";
  return `$${amount.toFixed(2)}`;
}

/** Shop copy: cost, make, buy, and every line with its source. Not the customer quote. */
export function shopReportLines(input: ShopReportInput): string[] {
  return [
    "Shop copy. Costs stay in the shop.",
    `Make: ${reportMoney(input.makeCost)}`,
    `Buy: ${reportMoney(input.buyCost)}`,
    `Cheaper route: ${input.cheaper ?? "not set"}`,
    `Cost: ${reportMoney(input.cost)}`,
    `Sell: ${reportMoney(input.sell)}`,
    ...input.lines.map((line) => `${line.label}: ${reportMoney(line.amount)} — ${line.source}`),
    input.partialTotalLabel,
  ];
}

export function shopReportPdf(input: ShopReportInput): string {
  return textPdf(input.title, shopReportLines(input));
}

/** One row per estimate line. Excel and the shop both open this. */
export function breakdownCsv(rows: Array<{ label: string; amount: number | null; source: string }>): string {
  const lines = ["label,amount,source"];
  for (const row of rows) {
    lines.push([csvCell(row.label), row.amount == null ? "" : String(row.amount), csvCell(row.source)].join(","));
  }
  return `${lines.join("\n")}\n`;
}

function xmlCell(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** SpreadsheetML workbook. Excel opens it; a blank amount stays blank, never 0. */
export function spreadsheetXml(name: string, rows: string[][]): string {
  const body = rows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) => {
            const number = cell !== "" && Number.isFinite(Number(cell));
            const type = number ? "Number" : "String";
            return `<Cell><Data ss:Type="${type}">${xmlCell(cell)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="${xmlCell(name)}"><Table>${body}</Table></Worksheet>
</Workbook>
`;
}
