import { useId } from "react";

/** Any number of choices from a short list. Choosing none is a choice too. */
export function SetField({
  label,
  help,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  help?: string;
  options: readonly { value: string | number; label: string }[];
  value: readonly string[];
  disabled?: boolean;
  /** The chosen values, in the order of the list. */
  onChange: (value: string[]) => void;
}) {
  const helpId = useId();
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={disabled} aria-describedby={help ? helpId : undefined}>
      <legend className="mb-2 p-0 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const id = String(option.value);
          const on = value.includes(id);
          return (
            <label
              key={id}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-saw-ink ${on ? "border-saw bg-saw-soft font-medium" : "border-edge bg-panel"}`}
            >
              <input
                type="checkbox"
                className="size-4 accent-saw"
                checked={on}
                onChange={() =>
                  onChange(options.map((item) => String(item.value)).filter((item) => (item === id ? !on : value.includes(item))))
                }
              />
              {option.label}
            </label>
          );
        })}
      </div>
      {help ? (
        <p id={helpId} className="m-0 mt-2 text-[13px] text-mute">
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}
