import { useId, type ReactNode } from "react";
import { InfoIcon } from "../lib/icons";

/** Simple mode hides the explanation behind an info button. Expert mode shows it inline. */
export function Tip({
  expert,
  children,
  label = "More about this",
}: {
  expert: boolean;
  children: ReactNode;
  label?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (expert) return <p className="text-sm text-mute">{children}</p>;
  return (
    <span className="inline-flex">
      <button
        type="button"
        className="inline-grid size-11 place-items-center rounded-full text-mute"
        popoverTarget={id}
        aria-label={label}
      >
        <InfoIcon aria-hidden="true" className="size-4" />
      </button>
      <span id={id} popover="auto" className="tip-pop">
        {children}
      </span>
    </span>
  );
}
