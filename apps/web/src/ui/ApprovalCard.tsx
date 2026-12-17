import { btnPrimary, btnQuiet, chip } from "./cls";
import { cn } from "cn";

export type Decision = "pending" | "approved" | "declined";

interface ApprovalCardProps {
  title: string;
  detail: string;
  decision: Decision;
  onApprove: () => void;
  onDecline: () => void;
}

/** Every change an assistant proposes is one of these. Approve runs the same command the buttons run. */
export function ApprovalCard({ title, detail, decision, onApprove, onDecline }: ApprovalCardProps) {
  return (
    <article aria-label={title} className="ss-fade-up rounded-card border border-edge bg-panel p-4 shadow-card">
      <h3 className="text-[17px]">{title}</h3>
      <p className="mt-1 text-[15px] text-mute">{detail}</p>
      {decision === "pending" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={onApprove}>Approve</button>
          <button type="button" className={btnQuiet} onClick={onDecline}>Not now</button>
        </div>
      ) : (
        <p role="status" className={cn(chip, "mt-3", decision === "approved" ? "bg-good-soft text-good" : "bg-ply text-mute")}>
          {decision === "approved" ? "Approved" : "Not now"}
        </p>
      )}
    </article>
  );
}
