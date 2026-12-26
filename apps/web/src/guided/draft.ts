import {
  priceKey,
  resolveSettings,
  sheetPrice,
  type Material,
  type SettingPath,
  type SettingsLayer,
} from "@cabinet-studio/settings";
import { parseShorthand, type JobPart } from "@cabinet-studio/shop";
import { emptyDetails, type HardwareLine, type JobDetails } from "../book";
import { writeLayer } from "../model";
import { camTotal } from "../job/cams";
import { checkRun, cutParts, panels, type RunDesign } from "../job/design";

export type Answers = Record<string, string>;
export type Choice = [value: string, label: string, hint?: string, swatch?: string];
export interface Question {
  id: string;
  label: string;
  title: string;
  hint?: string;
  choices?: Choice[];
  type?: "number" | "measure" | "text" | "pieces" | "file" | "stop";
  initial?: string;
  min?: number;
  max?: number;
  whole?: boolean;
  locked?: boolean;
  suggestion?: string;
  value?: string;
}
export interface ImportData {
  parts: (JobPart & { materialId?: string; colorId?: string; section?: string; bandingCode?: string })[];
  hardware: HardwareLine[];
}
export type GuidedJob = { parts: JobPart[]; details: JobDetails; layer: SettingsLayer };
export const sources: Choice[] = [
  ["file", "I have a design file", "Cabinet Vision or a CSV cut list"],
  ["design", "Design with me", "Start with a wall and a few measurements"],
  ["manual", "Enter pieces by hand"],
];
export const size = (n: number) => String(+n.toFixed(5)) + "″";

export function inches(raw: string) {
  const match = raw
    .trim()
    .match(/^(?:(\d+)\s+)?(\d+(?:\.\d+)?|\.\d+)(?:\/(\d+))?\s*(mm|cm|m|inches|inch|in|″|"|feet|ft|')?$/i);
  if (!match || (match[1] && !match[3])) return NaN;
  const unit = match[4]?.toLowerCase();
  return (
    (Number(match[1] ?? 0) + Number(match[2]) / Number(match[3] ?? 1)) *
    (unit === "mm"
      ? 1 / 25.4
      : unit === "cm"
        ? 1 / 2.54
        : unit === "m"
          ? 1000 / 25.4
          : ["ft", "feet", "'"].includes(unit)
            ? 12
            : 1)
  );
}
function manual(text: string) {
  const parts: JobPart[] = [];
  for (const [i, row] of text.trim().split(/\n+/).entries()) {
    const p = parseShorthand(row);
    if ("error" in p) return { parts, error: "Line " + (i + 1) + ". " + p.error };
    parts.push({ ...p, id: "manual-" + i, grain: false, bandLong: 1, bandShort: 0 });
  }
  return { parts, error: limit(parts) };
}
export function limit(parts: JobPart[]) {
  return !parts.length ||
    parts.some(
      (p) => ![p.lengthIn, p.widthIn].every((n) => n > 0 && n <= 1200) || !Number.isInteger(p.qty) || p.qty < 1,
    ) ||
    parts.reduce((n, p) => n + p.qty, 0) > 1000
    ? "Use 1–1,000 pieces per plan and sizes up to 1,200 inches. Split larger jobs into batches."
    : "";
}
export function validate(q: Question, raw: string) {
  const v = raw.trim();
  if (!v) return "Enter an answer to continue.";
  if (q.type === "pieces") return manual(v).error;
  if (q.type === "measure" || q.type === "number") {
    const n = q.type === "measure" ? inches(v) : Number(v);
    if (!Number.isFinite(n) || n < (q.min ?? 0) || n > (q.max ?? 1e6) || (q.whole && !Number.isInteger(n)))
      return (
        "Enter " +
        (q.whole ? "a whole number" : "a value") +
        " from " +
        (q.min ?? 0) +
        " to " +
        (q.max ?? 1e6) +
        (q.type === "measure" ? " inches. Try 3/4 or 18 mm." : ".")
      );
    if (q.id === "width" && !Number.isInteger(n * 16))
      return (
        "The cabinet layout uses 1/16-inch increments. Check the fit and try " +
        size(Math.floor(n * 16) / 16) +
        " or a smaller width."
      );
  }
  if (q.type === "text" && v.length > 80) return "Use 80 characters or fewer.";
  return "";
}

// Guided chat reads common intents locally. Never guess a stock or silently round a wall measurement.
export function brief(raw: string, catalog: Material[]): Answers {
  const text = raw.trim();
  const code = text.match(/^CS1\|([\d.]+)\|([\d.]+)\|([\d.]+)\|(\d+)\|(\d+)\|(open|doors)$/);
  if (code)
    return {
      source: "design",
      width: code[1],
      height: code[2],
      depth: code[3],
      count: code[4],
      shelves: code[5],
      doors: code[6],
    };
  const s = text
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) =>
      String(" one two three four five six seven eight nine ten".split(" ").indexOf(w)),
    );
  const a: Answers = {};
  if (/\b(file|import|cabinet vision|csv|collada|dae|cvj)\b/.test(s)) a.source = "file";
  else if (!manual(text).error) {
    a.source = "manual";
    a.rows = text;
  } else if (
    /^\d+ .+ \d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s+(?:in |from |using )?(?:mdf|melamine|plywood)$/i.test(text)
  ) {
    a.source = "manual";
    a.rows = text.replace(/\s+(?:in |from |using )?(?:mdf|melamine|plywood)$/i, "");
  } else if (/\b(design|wall|bookcases?|cabinets?|bays?|closet|wardrobe|layout)\b/.test(s)) {
    a.source = "design";
    const width = s.match(/(\d+(?:\.\d+)?)\s*[- ]?(inch(?:es)?|in\b|″|"|feet|ft\b|mm|cm|m\b|')\s*(?:wide|wall|run)/);
    if (width) a.width = width[1] + width[2];
    const count = s.match(/(\d+)\s+(?:open |equal |closed )?(?:cabinets?|bays?|bookcases?|units?)/);
    if (count) a.count = count[1];
    const shelves = s.match(/(\d+)\s+(?:fixed )?(?:shelves|shelf)/);
    if (shelves) a.shelves = shelves[1];
    if (/open|no doors|without doors/.test(s)) a.doors = "open";
    else if (/doors?|closed/.test(s)) a.doors = "doors";
  } else if (/pieces|shelves|panels|cut list|manual/.test(s)) a.source = "manual";
  if (/price|quote|cost|estimate/.test(s)) a.goal = "quote";
  else if (/cut plan|cut list|cutting/.test(s)) a.goal = "cut";
  if (/no install|without install/.test(s)) a["installation.enabled"] = "no";
  const kind = s.match(/\b(veneer|mdf|melamine|plywood)\b/)?.[1];
  const matches = catalog.filter((m) => m.kind === kind);
  if (matches.length === 1 && !/\b(no|not|without|instead|or)\b/.test(s)) {
    const name = matches[0].name.toLowerCase().replace(/\s+\d+\/\d+$/, "");
    if (s.includes(name)) a.stock = matches[0].id;
  }
  return a;
}

export function draft(
  a: Answers,
  catalog: Material[],
  file: ImportData | undefined,
  global?: SettingsLayer,
  client?: SettingsLayer,
  sample = false,
) {
  const questions: Question[] = [];
  const details = emptyDetails();
  const base = resolveSettings({ global, client });
  let layer: SettingsLayer = { values: {} };
  function ask(q: Question, fallback = "") {
    const raw = q.locked ? q.initial : (a[q.id] ?? q.initial);
    const value = raw && (!q.choices || q.choices.some((c) => c[0] === raw)) && !validate(q, raw) ? raw : undefined;
    questions.push({ ...q, value });
    return value ?? fallback;
  }
  function measure(id: string, label: string, title: string, hint: string, initial?: number, min = 0.01, max = 1200) {
    return inches(
      ask(
        { id, label, title, hint, type: "measure", min, max, initial: initial == null ? undefined : String(initial) },
        String(initial ?? 1),
      ),
    );
  }
  function rate(
    id: string,
    label: string,
    title: string,
    initial?: number | null,
    hint = "Enter the amount in US dollars. Use 0 only when there is no charge.",
    max = 1e6,
    locked = false,
  ) {
    const value = ask({
      id,
      label,
      title,
      hint,
      type: "number",
      initial: initial == null ? undefined : String(initial),
      max,
      locked,
    });
    return value ? +value : null;
  }
  function setting(path: SettingPath, title: string, hint: string, max = 1e6, initial?: number) {
    const field = base.fields[path];
    const value = rate(
      path,
      title.replace(/\?$/, ""),
      title,
      (field.value as number | null) ?? (field.locked ? undefined : initial),
      hint,
      max,
      field.locked,
    );
    if (!field.locked && value != null && value !== field.value) layer = writeLayer(layer, path, value);
  }
  const source = ask({
    id: "source",
    label: "Starting point",
    title: "How would you like to start?",
    choices: sources,
  });
  const generated = source === "design";
  const imported = source === "file" ? file : undefined;
  let parts: JobPart[] = [];
  let problem = "";
  if (source === "manual") {
    const rows = ask({
      id: "rows",
      label: "Pieces",
      title: "What pieces do you need?",
      type: "pieces",
      hint: "Use one line per size in inches. Put the dimension along the grain first. For example, 6 shelves 28.5 x 14.5.",
    });
    if (rows) parts = manual(rows).parts;
  }
  if (source === "file") {
    ask({
      id: "file",
      type: "file",
      label: "Import",
      title: "Which file are you working from?",
      hint: "Use a CUT or Collada export from Cabinet Vision, or a CSV in inches. Your file stays in this browser.",
      initial: imported ? imported.parts.length + " rows" : undefined,
    });
    parts =
      imported?.parts.map(({ id, label, qty, lengthIn, widthIn, bandLong, bandShort, grain }) => ({
        id,
        label,
        qty,
        lengthIn,
        widthIn,
        bandLong,
        bandShort,
        grain,
      })) ?? [];
    details.hardware = imported?.hardware.map((h) => ({ ...h })) ?? [];
    if (imported) problem = limit(parts);
  }
  let run: RunDesign | undefined;
  if (generated) {
    const width = measure(
      "width",
      "Wall width",
      "How wide is the available space?",
      "Allow for fillers and clearance first. Use inches or include a unit, like 8 ft or 2438.4 mm.",
    );
    const count = +ask(
      {
        id: "count",
        label: "Cabinets",
        title: "How many cabinets fit along the wall?",
        type: "number",
        whole: true,
        min: 1,
        max: 24,
        hint:
          "The guide divides the available width into equal bays. A starting point is " +
          Math.min(24, Math.max(1, Math.ceil(width / 32))) +
          ".",
      },
      "1",
    );
    const doors =
      ask({
        id: "doors",
        label: "Fronts",
        title: "How should the front look?",
        choices: [
          ["open", "Open shelves"],
          ["doors", "Doors", "One slab door per cabinet"],
        ],
      }) === "doors";
    const height = measure("height", "Height", "How tall is each cabinet?", "Enter the outside height.", 72);
    const depth = measure(
      "depth",
      "Depth",
      "How deep is the cabinet?",
      "Outside depth including the full-thickness back, before doors.",
      16,
    );
    const roomDepth = measure(
      "roomDepth",
      "Room depth",
      "How deep is the room?",
      "Used for the floor plan and walkthrough.",
      Math.max(132, depth + 12),
      1,
      1200,
    );
    const shelves = +ask({
      id: "shelves",
      label: "Shelves per cabinet",
      title: "How many shelves in each cabinet?",
      type: "number",
      whole: true,
      min: 0,
      max: 12,
      initial: "4",
    });
    run = { width, count, height, depth, roomDepth, doors, shelves, thickness: 0.75 };
    if (doors) details.hardware = [{ id: "run-hinges", label: "Door hardware set", qty: count, unitPrice: null }];
  }
  const goal = ask(
    {
      id: "goal",
      label: "Result",
      title: "What do you need first?",
      choices: [
        ["cut", "A cutting plan", "Step through each sheet at the saw"],
        ["quote", "An estimate and quote", "Price materials, labor and installation"],
        ...(generated
          ? [["view", "A floor plan and walkthrough", "Preview the design or export for Blender"] as Choice]
          : []),
      ],
    },
    "cut",
  );
  const quote = goal === "quote";
  const snapshots: Material[] = [];
  function selectSetting(
    path: SettingPath,
    label: string,
    title: string,
    choices: Choice[],
    initial: string,
    confirm = false,
  ) {
    const field = base.fields[path];
    const value = ask(
      {
        id: path,
        label,
        title,
        choices,
        initial: confirm && !field.locked ? undefined : initial,
        locked: field.locked,
      },
      initial,
    );
    if (!field.locked && value !== initial)
      layer = writeLayer(layer, path, path === "installation.enabled" ? value === "yes" : value);
    return value;
  }
  const mode =
    goal === "view"
      ? base.settings.cutting.mode
      : selectSetting(
          "cutting.mode",
          "Cutting",
          "Who will cut the panels?",
          [
            ["panel_saw", "Shop saw"],
            ["cnc", "CNC"],
            ["subcontract", "A supplier"],
          ],
          base.settings.cutting.mode,
        );
  const eligible = catalog.filter((m) => m.colors.length && m.thicknessIn > 0);
  const stockChoices: Choice[] = eligible.map((m) => [
    m.id,
    m.name,
    size(m.thicknessIn) + (m.grain ? " · Directional" : ""),
    m.colors[0].swatch,
  ]);
  stockChoices.push(
    ["+other", "Another sheet material", "Laminate, composite or a custom panel"],
    ["+wood", "Solid wood", "Boards or ready-made panels"],
  );
  function stock(prefix: string, role: string, mapped?: { materialId: string; colorId: string }, edges = true) {
    const id =
      mapped?.materialId ??
      ask({
        id: prefix,
        label: role,
        title: prefix === "front" ? "What are the doors made of?" : "What material are you using?",
        hint: generated
          ? "The cabinet sides, shelves and applied back use the same thickness."
          : "Choose the stock you will cut. Existing piece dimensions stay as entered.",
        choices: stockChoices,
      });
    const m = eligible.find((m) => m.id === id);
    const key = prefix + "/" + id;
    const solid = m?.kind === "solid_wood" || id === "+wood";
    if (solid) {
      const form = ask({
        id: key + "/form",
        label: "Solid wood",
        title: "How are you buying the wood?",
        choices: [
          [
            "panel",
            "Ready-made rectangular panels",
            "Plan sheet cuts only. Check movement, joinery and grain before building.",
          ],
          ["boards", "Individual boards", "Rough lumber, planks or boards to glue up"],
        ],
      });
      if (form === "boards")
        ask({
          id: key + "/boards",
          label: "Boards",
          type: "stop",
          title: "This job needs a lumber takeoff",
          hint: "Variable board widths, defects, milling loss and seasonal movement affect yield. Price the boards separately. If you glue them up, return with the finished panel sizes.",
        });
    }
    const name =
      m?.name ??
      ask(
        {
          id: key + "/name",
          label: "Stock name",
          title: "What do you call this panel?",
          hint: "Include the finish, like walnut laminate or clear pine.",
          type: "text",
        },
        "Custom panel",
      );
    const colorId =
      mapped?.colorId ??
      (m && m.colors.length > 1
        ? ask({
            id: key + "/color",
            label: "Finish",
            title: "Which finish for " + name + "?",
            choices: m.colors.map((c) => [c.id, c.name, undefined, c.swatch]),
          })
        : m?.colors[0]?.id);
    const color = m?.colors.find((c) => c.id === colorId) ??
      m?.colors[0] ?? { id: "custom", name: "As supplied", swatch: "#c7a984" };
    const identity = JSON.stringify([key, name, color.id]);
    const thickness = mapped
      ? (m?.thicknessIn ?? 0)
      : inches(
          ask(
            {
              id: identity + "/thickness",
              label: role + " thickness",
              title: "How thick is the " + name + "?",
              hint:
                "Measure the actual panel. Enter inches, a fraction or millimeters, like 23/32 or 18 mm." +
                (generated ? " I’ll recalculate the inside dimensions." : " The cut sizes stay unchanged."),
              type: "measure",
              min: 0.01,
              max: 12,
              suggestion: m ? String(m.thicknessIn) : undefined,
            },
            "1",
          ),
        );
    const options: Choice[] = (m?.sheets ?? []).map((s) => [
      s.id,
      size(s.lengthIn) + " × " + size(s.widthIn),
      s.trimIn ? "Trim " + size(s.trimIn) + " on each side" : undefined,
    ]);
    options.push(["+size", "A different sheet size"]);
    const pick =
      goal === "view" && m?.sheets.length
        ? m.sheets[0].id
        : m?.sheets.length
          ? ask({
              id: identity + "/size",
              label: role + " sheet",
              title: "Which sheet size for " + name + "?",
              choices: options,
              initial: m.sheets.length === 1 ? m.sheets[0].id : undefined,
            })
          : "+size";
    const standard = m?.sheets.find((s) => s.id === pick) ?? (pick !== "+size" ? m?.sheets[0] : undefined);
    const sheet = standard ?? {
      id: "measured",
      lengthIn: measure(
        identity + "/length",
        "Sheet length",
        "How long is the " + name + " sheet?",
        "Enter the first dimension along the grain or pattern.",
      ),
      widthIn: measure(identity + "/width", "Sheet width", "How wide is it?", "Enter the dimension across the sheet."),
      trimIn: measure(
        identity + "/trim",
        "Sheet trim",
        "How much do you trim from each side?",
        "Enter 0 for factory edges.",
        0,
        0,
      ),
    };
    if (sheet && sheet.trimIn * 2 >= Math.min(sheet.lengthIn, sheet.widthIn))
      problem = "Trim removes the whole sheet. Check the sheet dimensions and trim.";
    const grain =
      solid ||
      (goal === "view"
        ? (m?.grain ?? true)
        : ask(
            {
              id: identity + "/grain",
              label: role + " direction",
              title: "Does the grain or pattern run in one direction?",
              hint:
                name +
                ". A direction lock keeps the first dimension along the sheet. Match adjacent veneer patterns by hand. Imported grain locks always apply.",
              choices: [
                ["lock", "Keep the grain aligned", "No quarter turns"],
                ["turn", "Allow rotation", "Plain faces with no directional pattern"],
              ],
              initial: m?.grain ? "lock" : m?.kind === "mdf" ? "turn" : undefined,
            },
            "lock",
          ) === "lock");
    const edge =
      edges && goal !== "view"
        ? ask(
            {
              id: identity + "/edge",
              label: role + " edges",
              title: "How will you finish the exposed edges?",
              hint:
                name +
                ". " +
                (m?.kind === "mdf" ? "Machined MDF edges can absorb more paint. Consider sealing them first. " : "") +
                (generated
                  ? "One front edge on sides and shelves, all four on doors."
                  : imported
                    ? "Only edges marked in the file are counted."
                    : "One edge along the first dimension of each piece."),
              choices: [
                ["none", "Leave exposed", "No added edge cost"],
                ["band", "Apply edge band"],
                ["paint", "Seal and paint", "Allow for edge preparation and coating"],
              ],
            },
            "band",
          )
        : edges
          ? "band"
          : "none";
    const signature = JSON.stringify([identity, thickness, sheet.id, sheet.lengthIn, sheet.widthIn]);
    const knownPrice =
      m && standard && thickness === m.thicknessIn && !sample ? sheetPrice(m, color.id, standard.id) : null;
    const price =
      quote && mode !== "subcontract"
        ? rate(
            signature + "/price",
            role + " sheet price",
            "How much is one sheet of " + name + "?",
            knownPrice,
            color.name +
              " · " +
              size(sheet.lengthIn) +
              " × " +
              size(sheet.widthIn) +
              " · " +
              size(thickness) +
              " thick. Enter your supplier’s price in USD.",
          )
        : knownPrice;
    const knownBand =
      edge === "band" && thickness === m?.thicknessIn && m.band.name !== "None" && !sample ? m?.band.pricePerFt : null;
    const bandName =
      edge === "paint"
        ? "Sealed and painted edges"
        : edge === "band"
          ? m?.band.name && m.band.name !== "None"
            ? m.band.name
            : "Edge band"
          : "None";
    const perFoot =
      edge !== "none" && quote
        ? rate(
            signature + "/" + edge,
            role + " edge rate",
            "What does " + (edge === "paint" ? "sealing and painting" : "banding") + " cost per linear foot?",
            knownBand,
            name + ". Include edge materials and any labor not counted elsewhere. Face finishing is separate.",
          )
        : (knownBand ?? null);
    const stockName =
      m && m.thicknessIn !== thickness ? name.replace(/\s+\d+\/\d+$/, "") + " (" + size(thickness) + ")" : name;
    const material: Material = {
      id: "job-" + snapshots.length,
      name: stockName,
      kind: m?.kind ?? (solid ? "solid_wood" : "other"),
      thicknessIn: thickness,
      grain,
      colors: [color],
      sheets: [sheet],
      prices: { [priceKey(color.id, sheet.id)]: price },
      band: { name: bandName, pricePerFt: perFoot },
    };
    snapshots.push(material);
    return { material, colorId: color.id, edge };
  }

  const mapped = imported?.parts.filter((p) => p.materialId);
  if (mapped?.length) {
    const groups = new Map<string, typeof mapped>();
    for (const p of mapped) {
      const k = JSON.stringify([p.materialId, p.colorId]);
      const group = groups.get(k);
      if (group) group.push(p);
      else groups.set(k, [p]);
    }
    const assignments = new Map<string, ReturnType<typeof stock>>();
    for (const [k, rows] of groups) {
      const { materialId, colorId } = rows[0];
      const m = catalog.find((c) => c.id === materialId);
      if (!m || !colorId || !m.colors.some((c) => c.id === colorId)) {
        problem = "A mapped finish is no longer available. Open Import in Answers to match the file again.";
        continue;
      }
      const result = stock(
        "mapped/" + k,
        m.name,
        { materialId: m.id, colorId },
        rows.some((p) => p.bandLong || p.bandShort),
      );
      for (const row of rows) {
        details.pieces[row.id] = { materialId: result.material.id, colorId, section: row.section || "other" };
        assignments.set(row.id, result);
      }
    }
    if (assignments.size !== parts.length) problem = "Match every imported material before planning.";
    for (const p of parts) if (assignments.get(p.id)?.edge === "none") p.bandLong = p.bandShort = 0;
    details.boxMaterialId = snapshots[0]?.id ?? "";
    details.boxColorId = snapshots[0]?.colors[0].id ?? "";
  } else {
    const box = stock(
      "stock",
      generated ? "Cabinet stock" : "Material",
      undefined,
      !imported || parts.some((p) => p.bandLong || p.bandShort),
    );
    details.boxMaterialId = box.material.id;
    details.boxColorId = box.colorId;
    details.frontsSame =
      !run?.doors ||
      ask(
        {
          id: "same",
          label: "Door stock",
          title: "Use the same stock on the doors?",
          choices: [
            ["yes", "Yes, match the cabinets"],
            ["no", "Choose another material", "The layout requires the same measured thickness."],
          ],
        },
        "yes",
      ) === "yes";
    const front = details.frontsSame ? box : stock("front", "Door material");
    details.frontMaterialId = front.material.id;
    details.frontColorId = front.colorId;
    if (run) {
      run.thickness = box.material.thicknessIn;
      details.run = run;
      details.generated = true;
      problem = checkRun(run);
      if (Math.abs(run.thickness - front.material.thicknessIn) > 1e-8)
        problem =
          "The doors and cabinet need the same measured thickness for this layout. Change the door material or thickness in Answers.";
      if (!problem) {
        front.material.thicknessIn = run.thickness;
        parts = cutParts(run);
        panels(run).forEach((panel, i) => {
          details.pieces[parts[i].id] = { section: panel.section };
        });
      }
    }
    for (const p of parts) {
      const result = details.pieces[p.id]?.section === "doors" ? front : box;
      if (!imported) p.grain = false; // The selected stock supplies the rotation lock.
      if (result.edge === "none" && goal !== "view") p.bandLong = p.bandShort = 0;
    }
  }
  details.projectMaterials = snapshots;
  if (goal !== "view") {
    const kerf = base.fields["stock.kerfIn"];
    const gap = ask({
      id: "stock.kerfIn",
      label: "Kerf",
      title: "How wide is the cut?",
      type: "measure",
      min: 0,
      max: 12,
      hint: "Use the actual blade or tool width, in inches or mm.",
      initial: String(kerf.value),
      locked: kerf.locked,
    });
    if (!kerf.locked && gap && inches(gap) !== kerf.value) layer = writeLayer(layer, "stock.kerfIn", inches(gap));
    if (quote) {
      if (mode === "subcontract")
        setting(
          "buy.perSheet",
          "Price per cut sheet from the supplier?",
          "Include stock and cutting in the price for each sheet. This rate applies to every sheet.",
        );
      else if (!base.fields["buy.perSheet"].locked && base.settings.buy.perSheet != null)
        layer = writeLayer(layer, "buy.perSheet", null);
      for (const h of details.hardware)
        h.unitPrice = rate(
          "hardware/" + JSON.stringify([h.id, h.label]),
          h.label,
          "How much per " + h.label.toLowerCase() + "?",
          h.unitPrice,
          h.qty + " needed. Enter the cost of one in USD.",
        );
      if (camTotal(parts, details.pieces, base.settings.cams))
        setting("cams.price", "How much is one cam?", "Your settings use cams on some of these pieces. Enter the cost of one in USD.");
      if (mode !== "subcontract" && base.settings.pricing.chargeMaterialBy === "area")
        setting(
          "pricing.areaWastePct",
          "What percentage should cover waste?",
          "Your shop charges for used area plus waste.",
        );
      setting("labor.ratePerHour", "What is your shop rate per hour?", "Use your loaded labor cost in USD.");
      if (mode !== "subcontract")
        setting("labor.minutesPerCut", "How many minutes per cut?", "Include setup time allocated to each cut.");
      setting(
        "labor.minutesPerPart",
        "How many minutes per piece?",
        "Include handling and finishing time beyond the edge work.",
      );
      setting(
        "pricing.markup",
        "What markup should go on cost?",
        "Enter a percentage. A 25% markup turns $100 of cost into $125.",
      );
      const install = selectSetting(
        "installation.enabled",
        "Installation",
        "Include installation?",
        [
          ["no", "Supply only"],
          ["yes", "Include installation"],
        ],
        base.settings.installation.enabled ? "yes" : "no",
        true,
      );
      if (install === "yes") {
        const method = selectSetting(
          "installation.method",
          "Install basis",
          "How do you charge for installation?",
          [
            ["flat", "Flat fee"],
            ["per_box", "Per cabinet"],
            ["per_hour", "Per hour"],
            ["per_linear_ft", "Per linear foot"],
          ],
          base.settings.installation.method,
        );
        const unit = method.replaceAll("_", " ");
        const inherited = base.fields["installation.rate"];
        const value = rate(
          "install/" + method,
          "Installation rate",
          "Installation cost (" + unit + ")?",
          inherited.locked || method === base.settings.installation.method ? base.settings.installation.rate : null,
          undefined,
          1e6,
          inherited.locked,
        );
        if (!inherited.locked && value !== inherited.value) layer = writeLayer(layer, "installation.rate", value);
        if (method !== "flat" && !(generated && method === "per_box"))
          details.installationQty = +ask({
            id: "qty/" + method,
            label: "Installation quantity",
            title:
              method === "per_box"
                ? "How many cabinets?"
                : method === "per_hour"
                  ? "How many hours?"
                  : "How many linear feet?",
            type: "number",
            whole: method === "per_box",
            min: 0.01,
          });
      }
      setting("quote.taxPct", "What sales tax applies?", "Enter a percentage, or 0 if no tax applies.", 100);
      setting("quote.discountPct", "What discount applies?", "Enter a percentage, or 0 for no discount.", 100, 0);
    }
  }
  const settings = resolveSettings({ global, client, project: layer }).settings;
  return {
    questions,
    job: { parts, details, layer },
    settings,
    goal,
    problem,
    materials: snapshots,
    rawEdges: imported?.parts.some((p) => p.bandingCode),
  };
}
