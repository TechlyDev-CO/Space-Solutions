import { chip } from "./cls";
import { cn } from "cn";

interface SourceChipProps {
  /** Where the value comes from, e.g. "Client: Demo Builders". */
  source: string;
  /** The shop locked it: lower levels cannot change it. */
  locked?: boolean;
}

/** "From: Client: Demo Builders". Every value shows where it comes from. */
export function SourceChip({ source, locked }: SourceChipProps) {
  return (
    <span className={cn(chip, "border border-edge bg-ply text-mute")}>
      {locked && (
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="7" width="10" height="7" rx="1.5" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
      )}
      <span>From: {source}</span>
      {locked && <span className="sr-only">(locked)</span>}
    </span>
  );
}
