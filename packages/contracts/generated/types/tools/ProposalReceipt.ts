import type { Id } from "../common/Id.ts";

/**
 * The receipt for an effect or publication proposal: its identity, where authorization left it and what may follow. A proposal records an intent; trusted activities execute it. approvalRef is present while the proposal waits for an approval, may remain once it decided the proposal, and is absent on a rejected proposal (rule proposal-approval).
 */
export interface ProposalReceipt {
  proposalId: Id;
  operationId?: Id;
  disposition: "rejected" | "denied" | "allowed" | "approval_pending";
  approvalRef?: Id;
  permittedNextSteps: string[];
}
