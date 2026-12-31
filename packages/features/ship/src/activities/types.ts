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
  PublicationAnswer,
  RecordAcceptedInput,
  ShipPlan,
  StageRequest,
  StepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { GateFacts } from "@acharapakha/factory-domain/decisions";
import type { ApprovalState, ChangedFile, CriticalGateFacts } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { CodeHostRepo, MergeMethod } from "@acharapakha/factory-ports/code-host";
import type { JoinProof } from "./join.ts";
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
    unchanged?: Digest;
    previous?: { scope: ApprovalScope; proofs: JoinProof[]; unchanged: Digest; prDigest: Digest };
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
  reviewer: {
    original?: { headRevision: string; diffDigest: Digest; proofs: JoinProof[] };
    traversalId: string;
    run: Awaited<ReturnType<Reads["review"]>>;
  } | null;
  declaredScope: { globs: string[]; contractTests: string[]; evidenceRefs: string[] } | null;
  /** All owner citations on the item, including those received in earlier passes. */
  ownerInput: (
    | { kind: "remark"; id: string; digest: Digest }
    | { kind: "answer"; id: string; digest: Digest; askId: string; optionId: string }
  )[];
  amendments: GateFacts["amendments"];
  justifications: GateFacts["justifications"];
  actor: ActorRef;
  /** Files between the base and head, including protected paths the joined summary names from earlier commits. */
  critical: {
    files: readonly ChangedFile[];
    /** All paths that differ from the first head sent back after a failed check. */
    afterRed?: { readonly headRevision: string; readonly paths: readonly string[] };
    /** Paths that the project itself calls critical. */
    paths: readonly string[];
    /** The ticket of the item and its comments. */
    ownSources: readonly string[];
    ticketNamed: readonly string[];
    privatePaths: CriticalGateFacts["privatePaths"];
    takenBack: boolean | "unknown";
    sentBack: CriticalGateFacts["sentBack"];
    unanswered?: readonly string[];
    /** The commands that the ticket names. For a joined change, as they ended before the join. */
    commands: CriticalGateFacts["commands"];
  } | null;
  /** Whether the item's kind of work goes back to its agent when the owner sends this change back. */
  mayReturn: boolean;
  canReviewAgain?: boolean;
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
  unchanged?: Digest;
  reviewProof?: NonNullable<ShipSnapshot["reviewer"]>["original"];
  carried?: { scopeDigest: Digest; proofs: JoinProof[]; republish: boolean };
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
  /** The pull request that the operation verified. */
  prNumber?: number | undefined;
  /** The factory began at some time to send the merge itself. */
  mergeTried: boolean;
  /** Null until the broker has proved a merge of the factory's own. */
  completion: {
    evidenceRef: string;
    stepId: string;
    approvalId: string;
    headRevision: string;
    baseBranch: string;
    mergedRevision: string;
    firstParent: string;
    queued?: true;
    /** Set for a merge that only the code host states. The broker never sets it. */
    outside?: true;
  } | null;
  parent?: AcceptedRevision;
}

export type GateInputs = Omit<ShipSnapshot, "operation" | "steps">;

export interface ShipStore extends MainStore {
  closeConflictedMerge(input: RecordAcceptedInput): Promise<boolean>;
  /** Reads the pinned source of an unsent merge on the current stage. */
  readPlannedMerge(input: RecordAcceptedInput): Promise<{ source: ShipSource; proposal: EffectProposal } | null>;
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
  readGate(input: GateAssessmentInput): Promise<ShipSnapshot | null>;
  /** Resolve only on commit or identical replay. */
  recordAssessment(record: AssessmentRecord): Promise<void>;
  /** `firstParent` is that of a merge without the broker's proof. It names the parent to look up. */
  readMerge(input: RecordAcceptedInput, firstParent?: string): Promise<MergeSnapshot | null>;
  /**
   * Insert if absent and return the persisted value, including on conflict. `check` gets what the storing transaction
   * sees and throws to store nothing.
   */
  recordAccepted(
    input: RecordAcceptedInput,
    revision: AcceptedRevision,
    check?: (now: MergeSnapshot | null) => void,
  ): Promise<AcceptedRevision>;
}
