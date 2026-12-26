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

// Helvetica widths in thousandths of an em, ASCII 32–126. Reserve extra space for other WinAnsi glyphs.
const widths = [
  278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
  556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,
];

function wrapPdfLine(value: string): string[] {
  const chars = Array.from(value.normalize("NFC"));
  const lines: string[] = [];
  for (let start = 0; start < chars.length;) {
    let end = start, space = -1, width = 0;
    while (end < chars.length) {
      width += widths[chars[end].codePointAt(0)! - 32] ?? 1100;
      if (width > 39000) break; // 468 points between the margins at 12 pt.
      if (chars[end] === " ") space = end;
      end++;
    }
    if (end < chars.length && space > start) end = space;
    lines.push(chars.slice(start, end).join(""));
    start = end + Number(chars[end] === " ");
  }
  return lines.length ? lines : [""];
}

export function textPdf(title: string, lines: string[]): string {
  const rows = [title, ...lines].flatMap(wrapPdfLine);
  const pages = Math.ceil(rows.length / 43);
  const kids = Array.from({ length: pages }, (_, i) => (4 + 2 * i) + " 0 R").join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  for (let i = 0; i < pages; i++) {
    const escaped = rows.slice(i * 43, (i + 1) * 43).map(pdfText).join(") Tj T* (");
    const stream = `BT /F1 12 Tf 72 740 Td 16 TL (${escaped}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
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
