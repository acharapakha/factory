import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ContractLifecycleState } from "../inventory/ContractLifecycleState.ts";

/**
 * One live consumer of a contract family and major in the release preflight's inventory, identified by (consumerKind, consumerRef, projectScopeRef). lifecycleState is the state of the consumed major. Content-free: identifiers, instants and closed enums only.
 */
export interface ContractConsumer {
  family: string;
  major: number;
  representationVersion?: string;
  consumerKind:
    | "interactive_client"
    | "event_subscription"
    | "workflow"
    | "child_workflow"
    | "accepted_command"
    | "outbox_record"
    | "delayed_signal_or_update"
    | "pending_approval"
    | "staged_message"
    | "connector_retry"
    | "mcp_session"
    | "retained_record";
  consumerRef: Id;
  projectScopeRef?: Id;
  lifecycleState: ContractLifecycleState;
  requiredUntil?: Instant;
  adapterRef?: Id;
  migrationRef?: Id;
  lastVerifiedAt: Instant;
}
