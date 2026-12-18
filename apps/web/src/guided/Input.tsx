import { useState } from "react";
import { size, validate, type Question } from "./draft";
export function Input({ q, onAnswer }: { q: Question; onAnswer: (v: string) => void }) {
  const [text, set] = useState(q.value ?? "");
  const [error, warn] = useState("");
  const submit = () => {
    const issue = validate(q, text);
    if (issue) warn(issue);
    else onAnswer(text.trim());
  };
  return (
    <form
      className="gd-input"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {q.type === "pieces" ? (
        <textarea
          rows={4}
          aria-label={q.label}
          value={text}
          onChange={(e) => set(e.target.value)}
          placeholder={"6 shelves 28.5 x 14.5\n2 sides 72 x 15"}
        />
      ) : (
        <input
          aria-label={q.label}
          value={text}
          onChange={(e) => set(e.target.value)}
          inputMode={q.type === "number" ? "decimal" : "text"}
          placeholder={q.type === "measure" ? "Inches, fractions or mm" : "Your answer"}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="gd-line">
        {q.suggestion && (
          <button type="button" className="gd-soft" onClick={() => onAnswer(q.suggestion!)}>
            Use {size(+q.suggestion)}
          </button>
        )}
        <button className="gd-main">Continue →</button>
      </div>
    </form>
  );
}
