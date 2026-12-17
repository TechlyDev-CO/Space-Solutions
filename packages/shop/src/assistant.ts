export type AskAction = "import" | "optimize" | "explain-price" | "start-render";

export interface Proposal {
  action: AskAction;
  detail: string;
  status: "pending" | "approved" | "declined";
}

export function propose(action: AskAction, detail: string): Proposal {
  return { action, detail, status: "pending" };
}

export function decide(proposal: Proposal, approved: boolean): Proposal {
  if (proposal.status !== "pending") return proposal;
  return { ...proposal, status: approved ? "approved" : "declined" };
}
