import { useState } from "react";
import { priceKey, type Material } from "@cabinet-studio/settings";
import { inches, size, type Question, type Answers } from "./draft";
import { Input } from "./Input";

export function StockWizard({ onAdd, onCancel }: { onAdd: (material: Material) => void; onCancel: () => void }) {
  const [values, set] = useState<Answers>({});
  const [editing, edit] = useState("");
  const directional = values.kind === "solid_wood";
  const questions: Question[] = [
    {
      id: "kind",
      label: "Type",
      title: "Which kind of panel do you buy?",
      choices: [
        ["plywood", "Plywood"],
        ["mdf", "MDF"],
        ["veneer", "Veneer"],
        ["melamine", "Melamine"],
        ["laminate", "Laminate"],
        ["high_gloss", "High gloss"],
        ["solid_wood", "Solid wood panel", "Ready-made panels only. Price individual boards separately."],
        ["other", "Other sheet goods"],
      ],
    },
    {
      id: "name",
      label: "Material",
      title: "What does your shop call it?",
      type: "text",
      hint: "Use the name from your supplier or Cabinet Vision export.",
    },
    {
      id: "finish",
      label: "Finish",
      title: "Which finish do you stock?",
      hint: "For example, clear birch, matte black or raw. You can add other finishes later.",
      type: "text",
    },
    {
      id: "thickness",
      label: "Thickness",
      title: "How thick is the panel?",
      type: "measure",
      min: 0.01,
      max: 12,
      hint: "Enter a measurement in inches, a fraction, or a size like 18 mm.",
    },
    {
      id: "size",
      label: "Sheet",
      title: "What size do you order?",
      choices: [
        ["standard", "96″ × 48″"],
        ["large", "120″ × 60″"],
        ["custom", "Another size"],
      ],
    },
  ];
  if (values.size === "custom")
    questions.push(
      {
        id: "length",
        label: "Length",
        title: "How long is the sheet?",
        hint: "Measure along the grain if the face is directional.",
        type: "measure",
        min: 0.01,
        max: 1200,
      },
      { id: "sheetWidth", label: "Width", title: "How wide is it?", type: "measure", min: 0.01, max: 1200 },
    );
  if (!directional)
    questions.push({
      id: "grain",
      label: "Orientation",
      title: "Does the face have a direction?",
      hint: "Check the grain or printed pattern on the actual sheet.",
      choices: [
        ["yes", "Keep the grain aligned"],
        ["no", "Allow rotation"],
      ],
    });
  const q = questions.find((item) => item.id === editing) ?? questions.find((item) => !values[item.id]);
  const lengthIn = values.size === "standard" ? 96 : values.size === "large" ? 120 : inches(values.length ?? "");
  const widthIn = values.size === "standard" ? 48 : values.size === "large" ? 60 : inches(values.sheetWidth ?? "");
  const [swatch, color] = useState("#c6ae89");
  const [price, setPrice] = useState("");
  function submit(value: string) {
    if (q) set({ ...values, [q.id]: value });
    edit("");
  }
  function save() {
    const material: Material = {
      id: "m-" + crypto.randomUUID(),
      name: values.name,
      kind: values.kind,
      thicknessIn: inches(values.thickness),
      grain: directional || values.grain === "yes",
      colors: [{ id: "finish", name: values.finish, swatch }],
      sheets: [{ id: "sheet", lengthIn, widthIn, trimIn: 0 }],
      band: { name: "Edge band", pricePerFt: null },
      prices: { [priceKey("finish", "sheet")]: price === "" ? null : Number(price) },
    };
    onAdd(material);
  }
  return (
    <section className="guide">
      <div className="gd-line">
        <button className="gd-link" onClick={onCancel}>
          Cancel
        </button>
        {q && questions.indexOf(q) > 0 && (
          <button className="gd-soft" onClick={() => edit(questions[questions.indexOf(q) - 1].id)}>
            ← Back
          </button>
        )}
      </div>
      {q ? (
        <div key={q.id} className="gd-question">
          <h2>{q.title}</h2>
          <p>{q.hint}</p>
          {q.choices ? (
            <div className="gd-options">
              {q.choices.map(([id, text, hint]) => (
                <button key={id} className="gd-option" onClick={() => submit(id)}>
                  <span>
                    <strong>{text}</strong>
                    {hint}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <Input q={{ ...q, value: values[q.id] }} onAnswer={submit} />
          )}
        </div>
      ) : (
        <form
          className="gd-input"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-xl font-semibold">Review your panel</h2>
          <label>
            Preview color{" "}
            <input aria-label="Preview color" type="color" value={swatch} onChange={(e) => color(e.target.value)} />
          </label>
          <label>
            Price per sheet in USD (optional)
            <input
              type="number"
              step="any"
              min={0}
              max={1e6}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Ask when quoting"
            />
          </label>
          <button className="gd-main">Save material</button>
        </form>
      )}
      <details open={!q}>
        <summary>Review or change answers</summary>
        {questions
          .filter((item) => values[item.id])
          .map((item) => (
            <button
              className="gd-row"
              key={item.id}
              onClick={() => {
                edit(item.id);
                setPrice("");
              }}
            >
              <span>{item.label}</span>
              <strong>
                {item.choices?.find((c) => c[0] === values[item.id])?.[1] ??
                  (item.type === "measure" ? size(inches(values[item.id])) : values[item.id])}{" "}
                ↗
              </strong>
            </button>
          ))}
      </details>
    </section>
  );
}
