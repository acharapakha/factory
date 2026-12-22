import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The full record of one ship or deployment gate assessment, stored as the data of a gate_assessed fact. Cross-field rules gate-scope, gate-question-answer and gate-verdict-findings apply (src/rules-ship.ts).
 */
export interface GateAssessment {
  assessmentId: Id;
  gateKind: "ship" | "deploy";
  scope: Scope;
  operationKey: Id;
  baseRevision?: string;
  headRevision?: string;
  policyVersion?: Id;
  inputDigest: Digest;
  questions: {
    question: "reversibility" | "risk" | "toggle";
    answer: "one_way" | "two_way" | "high" | "low" | "toggled" | "not_toggled" | "undetermined";
    basis: "fact" | "judged" | "not_judged";
    findingIds: Id[];
    ballotSetRef?: Id;
  }[];
  findings: {
    findingId: Id;
    rule: string;
    effect: "blocks" | "asks_owner";
    code: string;
    /**
     * First 50 affected subjects (for example paths or steer references).
     *
     * @maxItems 50
     */
    subjects: string[];
    subjectCount: number;
    evidenceRefs: Id[];
  }[];
  ci: "green" | "red" | "running" | "deferred" | "missing";
  verdict: "passed" | "failed" | "owner_required";
  /**
   * Whether the change meets the trivially-revertible exception (one squash commit with no one-way path); required to be true when a passed assessment has toggle answer not_toggled.
   */
  triviallyRevertible?: boolean;
  previousApprovalId?: Id;
  approvalId?: Id;
  scopeDigest?: Digest;
  labels: Labels;
}
