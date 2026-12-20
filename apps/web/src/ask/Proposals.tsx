import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  listProposals as listProposals_,
  decideProposal as decideProposal_,
  type Proposal,
} from "../ai/shopApi";
import { ApprovalCard } from "../ui/ApprovalCard";
import { argsInWords, plainCommand } from "./words";

export function Proposals(props: {
  shopId: string;
  onApprove: (proposal: Proposal) => Promise<boolean>;
  api?: Partial<{ listProposals: typeof listProposals_; decideProposal: typeof decideProposal_ }>;
}): JSX.Element | null {
  const { shopId, onApprove, api } = props;
  const list = api?.listProposals ?? listProposals_;
  const decide = api?.decideProposal ?? decideProposal_;

  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [handling, setHandling] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval>>(null);

  const load = useCallback(() => {
    list(shopId).then(
      (data) => {
        setProposals(data);
        setFirstLoaded(true);
        setError("");
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : "Claude's suggestions couldn't be loaded.");
        setFirstLoaded(true);
      },
    );
  }, [shopId, list]);

  useEffect(() => {
    load();
    timerRef.current = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  if (!firstLoaded || proposals.length === 0) return null;

  return (
    <section aria-label="Suggestions from Claude">
      <h2 className="mb-3 text-lg font-semibold">From Claude ({proposals.length})</h2>
      {error && (
        <p role="alert" className="mb-3 text-[15px] text-warn">{error}</p>
      )}
      <div className="flex flex-col gap-3">
        {proposals.map((p) => (
          <ProposalCard
            key={p.id}
            proposal={p}
            handling={handling.has(p.id)}
            onApprove={async () => {
              setHandling((prev) => new Set(prev).add(p.id));
              try {
                const applied = await onApprove(p);
                if (applied) {
                  await decide(p.id, true);
                  setProposals((prev) => prev.filter((x) => x.id !== p.id));
                  setError("");
                } else {
                  setError("That change couldn't be applied. It's still waiting.");
                }
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : "That didn't work.");
              }
              setHandling((prev) => {
                const next = new Set(prev);
                next.delete(p.id);
                return next;
              });
            }}
            onDecline={async () => {
              setHandling((prev) => new Set(prev).add(p.id));
              try {
                await decide(p.id, false);
                setProposals((prev) => prev.filter((x) => x.id !== p.id));
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : "That didn't work.");
              }
              setHandling((prev) => {
                const next = new Set(prev);
                next.delete(p.id);
                return next;
              });
            }}
          />
        ))}
      </div>
    </section>
  );
}

function ProposalCard(props: {
  proposal: Proposal;
  handling: boolean;
  onApprove: () => void;
  onDecline: () => void;
}) {
  const { proposal, handling, onApprove, onDecline } = props;
  return (
    <ApprovalCard
      title={`Approve ${plainCommand(proposal.command)}?`}
      detail={proposal.summary || argsInWords(proposal.args)}
      decision="pending"
      onApprove={handling ? () => {} : onApprove}
      onDecline={handling ? () => {} : onDecline}
    />
  );
}