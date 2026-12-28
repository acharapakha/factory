import type {
  AcceptedRevision,
  ActorRef,
  ApprovalEvidenceBundle,
  ApprovalScope,
  BaseJoin,
  BaseJoinRequest,
  ChangeSummary,
  CriticalMark,
  Destination,
  Digest,
  EffectProposal,
  GateAssessment,
  GateAssessmentInput,
  Labels,
  OperationState,
  PrObservation,
  PrObservationRequest,
  PublicationAnswer,
  RecordAcceptedInput,
  ShipPlan,
  StageRequest,
  StepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { GateFacts } from "@acharapakha/factory-domain/decisions";
import type { ApprovalState, ChangedFile, CriticalGateFacts } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { ChecksSummary, CodeHostRepo, MergeMethod } from "@acharapakha/factory-ports/code-host";
import type { MainStore } from "./verify-main.ts";

/** Immutable inputs behind the proposal's target references. Null denotes a confirmed absence. */
export interface ShipSource {
  repository: string;
  repo: CodeHostRepo;
  branch: string;
  baseBranch: string;
  baseRevision: string;
  headRevision: string;
  expectedOldRevision: string | null;
  openPr: number | null;
  mergeMethod: MergeMethod;
  /** The checks the project requires. Without them a skipped one can't be named as the cause of a denied merge. */
  requiredChecks?: readonly string[];
  /** Classification of the branch and of the pull request's title and body. */
  textVisibility: Record<"branch" | "title" | "body", "public" | "private">;
  /** Pins what the title and body are made from. The broker binds the words, and shows them to the owner. */
  prDigest: Digest;
  destinations: Record<"push" | "pr" | "merge", Omit<Destination, "effectClass">>;
}

/** One read of the current route and the broker's operation, in the requested project. */
export interface ShipSnapshot {
  source: ShipSource;
  mirrorPath?: string;
  operation: {
    proposal: EffectProposal;
    state: OperationState;
    bindingDigest: Digest;
    /** A denied merge after a verified push and PR may be diagnosed, never approved again. */
    mergeDenied: boolean;
  } | null;
  steps: StepScopeFacts[];
  summary: ChangeSummary | null;
  changeSet: { headRevision: string; labels: Labels | null } | null;
  policy: { version: string; protectedPaths: string[]; oneWayPaths: string[] } | null;
  settings: { snapshotId: string; policy: GateFacts["policy"]; mergePolicy: GateFacts["mergePolicy"] } | null;
  validation: GateFacts["validation"];
  /** Null only on a route without a review stage. */
  reviewer: { traversalId: string; run: Awaited<ReturnType<Reads["review"]>> } | null;
  declaredScope: { globs: string[]; contractTests: string[]; evidenceRefs: string[] } | null;
  /** All owner citations on the item, including those received in earlier passes. */
  ownerInput: (
    | { kind: "remark"; id: string; digest: Digest }
    | { kind: "answer"; id: string; digest: Digest; askId: string; optionId: string }
  )[];
  amendments: GateFacts["amendments"];
  justifications: GateFacts["justifications"];
  actor: ActorRef;
  /** What the rules for critical changes look at. The files are those between the base and the head of the source. */
  critical: {
    files: readonly ChangedFile[];
    /** All paths that differ from the first head sent back after a failed check. */
    afterRed?: { readonly headRevision: string; readonly paths: readonly string[] };
    /** Paths that the project itself calls critical. */
    paths: readonly string[];
    /** The ticket of the item and its comments. */
    ownSources: readonly string[];
    ticketNamed: readonly string[];
    takenBack: boolean | "unknown";
    sentBack: boolean;
    unanswered?: readonly string[];
    /** The commands that the ticket names. For a joined change, as they ended before the join. */
    commands: CriticalGateFacts["commands"];
  } | null;
  /** Whether the item's kind of work goes back to its agent when the owner sends this change back. */
  mayReturn: boolean;
  /** Includes the diff and the labeled references for all other committed evidence. */
  evidence: ApprovalEvidenceBundle["items"];
}

export type AssessmentFacts = GateFacts &
  Pick<ShipSnapshot, "ownerInput"> & {
    /** Every file of the change that the project's own paths name. The mark shows only the first. */
    projectPaths: string[];
    reviewedChange?: { traversalId: string; runId: string | null; headRevision: string; diffDigest: Digest };
  };

export interface AssessmentRecord {
  assessment: GateAssessment;
  /** Exact review bytes are the canonical JSON of this assessment before the approval link. */
  review?: GateAssessment;
  facts?: AssessmentFacts;
  bindingDigest?: Digest;
  bundle?: ApprovalEvidenceBundle;
  approvalScope?: ApprovalScope;
  /** Whether the change is critical. The evidence names its digest, so the approval covers it. */
  mark?: CriticalMark;
  /** Set when the owner can send the change back instead of an answer. The desk offers it only then. */
  mayReturn?: true;
}

export interface MergeSnapshot {
  proposal: EffectProposal;
  source: ShipSource;
  state: OperationState;
  approval: ApprovalState;
  approver: ActorRef;
  assessment: GateAssessment;
  bundle: ApprovalEvidenceBundle;
  completion: {
    evidenceRef: string;
    stepId: string;
    approvalId: string;
    headRevision: string;
    baseBranch: string;
    mergedRevision: string;
    firstParent: string;
  };
  parent?: AcceptedRevision;
}

export type GateInputs = Omit<ShipSnapshot, "operation" | "steps">;

export type Publication = Pick<ShipSource, "repo" | "branch" | "baseBranch" | "headRevision" | "requiredChecks"> & {
  prNumber: number;
  operationId: string;
  itemId: string;
};

/** Which runs failed at that look. The host can show other ones later. */
export interface FailedChecks {
  readonly checks: ChecksSummary;
  readonly publicVisibility: boolean;
}

export interface ShipStore extends MainStore {
  /** Joins the finished change with the target branch as it is now, and stores the first result by request ID. */
  join(input: BaseJoinRequest): Promise<BaseJoin>;
  /** Verify the stage and pin the source and result by project and request ID on first use. */
  plan(input: StageRequest, build: (source: ShipSource | null) => ShipPlan): Promise<ShipPlan>;
  publication(
    input: StageRequest,
    decide: (
      source: ShipSource | null,
      facts: (proposal: EffectProposal) => Promise<GateInputs | null>,
    ) => Promise<PublicationAnswer>,
  ): Promise<PublicationAnswer>;
  readObservation(input: PrObservationRequest): Promise<{ body: unknown } | { publication: Publication | null }>;
  recordObservation(
    input: PrObservationRequest,
    result: Extract<PrObservation, { variant: "observed" }>,
    evidence?: FailedChecks,
  ): Promise<unknown>;
  readGate(input: GateAssessmentInput): Promise<ShipSnapshot | null>;
  /** Resolve only on commit or identical replay. */
  recordAssessment(record: AssessmentRecord): Promise<void>;
  readMerge(input: RecordAcceptedInput): Promise<MergeSnapshot | null>;
  /** Insert if absent and return the persisted value, including on conflict. */
  recordAccepted(input: RecordAcceptedInput, revision: AcceptedRevision): Promise<AcceptedRevision>;
}
