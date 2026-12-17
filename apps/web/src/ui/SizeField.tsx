import { useEffect, useId, useRef, useState } from "react";
import { commitMeasure, formatMeasure, parseMeasure } from "@cabinet-studio/shop";
import type { Settings } from "@cabinet-studio/settings";

interface SizeFieldProps {
  label: string;
  name?: string;
  units: Settings["units"];
  /** Set with onInches to control the stored inches. Omit both for a form field. */
  valueInches?: number | null;
  onInches?: (inches: number | null) => void;
  required?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  className?: string;
}

/** A size box. 2.24 becomes 2 1/4 in inches, or millimeters when that system is selected. */
export function SizeField({
  label,
  name,
  units,
  valueInches,
  onInches,
  required,
  disabled,
  hideLabel,
  placeholder,
  className,
}: SizeFieldProps) {
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const controlled = onInches !== undefined;
  const [local, setLocal] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form || controlled) return;
    function onReset() {
      setLocal("");
    }
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [controlled]);
  const previousDisplay = useRef(units.display);
  useEffect(() => {
    if (controlled) return;
    const from = previousDisplay.current;
    previousDisplay.current = units.display;
    setLocal((current) => {
      if (!current.trim()) return current;
      const parsed = parseMeasure(current, from);
      if (parsed == null) return current;
      const inches = from === "in" ? commitMeasure(parsed, "in", units.fraction) : parsed;
      return formatMeasure(inches, units.display, units.fraction);
    });
  }, [controlled, units.display, units.fraction]);
  const formatted =
    valueInches == null || Number.isNaN(valueInches) ? "" : formatMeasure(valueInches, units.display, units.fraction);
  const visible = controlled ? (draft ?? formatted) : local;
  const parsed = parseMeasure(visible, units.display);
  const committed = parsed == null ? null : commitMeasure(parsed, units.display, units.fraction);
  const invalid = visible.trim() !== "" && parsed == null;
  const hint = invalid
    ? "Try 2 1/4 or 57 mm."
    : committed == null
      ? ""
      : units.display === "mm"
        ? `${formatMeasure(committed, "in", units.fraction)} in`
        : formatMeasure(committed, "mm", units.fraction);

  function commit(raw: string) {
    const next = parseMeasure(raw, units.display);
    if (controlled) {
      if (raw.trim() === "") onInches?.(null);
      else if (next != null) onInches?.(commitMeasure(next, units.display, units.fraction));
      setDraft(null);
      return;
    }
    setLocal(next == null ? raw : formatMeasure(commitMeasure(next, units.display, units.fraction), units.display, units.fraction));
  }

  return (
    <label className={`flex flex-col gap-1 text-sm font-medium ${className ?? ""}`}>
      {hideLabel ? null : label}
      {name ? <input type="hidden" name={name} value={committed == null ? "" : String(committed)} /> : null}
      <input
        ref={inputRef}
        className="min-h-11 rounded-card border border-edge bg-panel px-3 font-normal"
        inputMode="decimal"
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={hideLabel ? label : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? hintId : undefined}
        value={visible}
        onFocus={() => {
          if (controlled) setDraft(formatted);
        }}
        onChange={(event) => {
          const raw = event.target.value;
          if (controlled) {
            setDraft(raw);
            const next = parseMeasure(raw, units.display);
            if (raw.trim() === "") onInches?.(null);
            else if (next != null && !raw.trim().endsWith(".")) onInches(commitMeasure(next, units.display, units.fraction));
          } else setLocal(raw);
        }}
        onBlur={(event) => commit(event.target.value)}
      />
      {hint ? (
        <span id={hintId} className="text-sm font-normal text-mute">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
