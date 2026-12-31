import type { Id } from "../common/Id.ts";

/**
 * Fixed host fault details for a lost turn. Classify them with the submission phase before choosing recovery. Never include a provider message or transcript.
 */
export interface TurnLoss {
  kind: "runtime_error" | "process_killed" | "heartbeat_lost" | "timeout" | "protocol_mismatch";
  errorClass: "transient" | "auth" | "adapter_incompatible" | "fatal";
  submissionPhase: "before_input" | "submitted" | "unknown";
  reason: string;
  journalId?: Id;
  scanDetail?: string;
}
