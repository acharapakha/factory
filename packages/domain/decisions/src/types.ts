import type {
  GateAssessment,
  GateAssessmentInput,
  GateOwnerReason,
  GateReasonCode,
  Id,
  Labels,
  SettingsValues,
  SteerResolution,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";

/** Why a state machine rejected an event: the state does not accept it, or its payload failed closed. */
export type InvalidTransition = "invalid_transition";

export type BlockingRuleId = "B1" | "B2" | "B7" | "B3" | "B4" | "B5" | "B6";
export type OwnerRuleId = "O1" | "O2" | "O3" | "O4" | "O5" | "O6" | "O7" | "O8" | "O9";
export type GateRuleId = BlockingRuleId | OwnerRuleId;

export type GateQuestionResult = GateAssessment["questions"][number];
export type GateRuleFinding = GateAssessment["findings"][number];

/** Named evidence inputs that O7 reports when missing or still running. */
export type MissingEvidence =
  "validation_report" | "declared_scope" | "steer_list" | "branch_state" | "ci_result" | "ci_running";

/** Where the planned ship operation expects the task branch on the code host before dispatch. */
export type BranchExpectation =
  | { readonly kind: "at_head" }
  /** Published at the head. Whoever merges waits for the checks, so their result may still be deferred. */
  | { readonly kind: "before_merge" }
  | { readonly kind: "before_push"; readonly expectedOldRevision: string | null };

export type GateBranchFacts =
  | { readonly status: "missing"; readonly evidenceRefs?: readonly Id[] }
  | {
      readonly status: "observed";
      /** Current head of the task branch on the code host, or `null` when absent. */
      readonly branchHead: string | null;
      readonly expectation: BranchExpectation;
      /** Whether the proposed head includes the live base branch; `false` fires B7 unless the queue covers the advance. Absent fires O7 (`branch_state`). */
      readonly headIncludesBase?: boolean;
      /** A required queue will test this head together with the advanced target. */
      readonly queueTestsAdvancedBase?: true;
      readonly evidenceRefs?: readonly Id[];
    };

export interface GateCiFacts {
  readonly status: GateAssessment["ci"];
  readonly evidenceRefs?: readonly Id[];
}

export type GateValidationFacts =
  | { readonly status: "missing"; readonly evidenceRefs?: readonly Id[] }
  | {
      readonly status: "present";
      readonly passed: boolean;
      readonly headRevision: string;
      readonly evidenceRefs?: readonly Id[];
    };

export type GateScopeFacts =
  | { readonly status: "missing"; readonly evidenceRefs?: readonly Id[] }
  | {
      readonly status: "present";
      /** Changed paths not covered by the declared scope globs (from `domain-policy` `outsideScope`). */
      readonly outOfScopePaths: readonly string[];
      /** Changed paths protected as contract tests by the accepted validation contract. */
      readonly contractTests: readonly string[];
      readonly evidenceRefs?: readonly Id[];
    };

export type GateSteerState = "open" | SteerResolution;

export interface GateSteer {
  readonly steerId: Id;
  readonly citationRef?: Id;
  readonly state: GateSteerState;
}

export type GateSteerFacts =
  | { readonly status: "missing"; readonly evidenceRefs?: readonly Id[] }
  | {
      readonly status: "present";
      readonly steers: readonly GateSteer[];
      readonly evidenceRefs?: readonly Id[];
    };

export type AmendmentApproverRole = "owner" | "validator" | "author" | "other";

export interface GateContractAmendment {
  readonly paths: readonly string[];
  readonly authorActorId: Id;
  readonly approverActorId?: Id;
  readonly approverRole?: AmendmentApproverRole;
  readonly evidenceRef?: Id;
}

export interface GatePathJustification {
  readonly path: string;
  readonly reason: string;
  readonly headRevision: string;
  readonly evidenceRef?: Id;
}

/** Already-classified facts evaluated by `assessGate`. */
export interface GateFacts {
  readonly gateKind: GateAssessmentInput["gateKind"];
  readonly headRevision: string;
  readonly policy: SettingsValues["project.ship_gate.policy"];
  readonly mergePolicy: WorkTypePackEntry["mergePolicy"];
  readonly labels: Labels;
  /** Changed paths from the change summary (with rename detection off, so renames appear as both paths). */
  readonly changedPaths: readonly string[];
  /** Changed paths matched against protected-path rules (`domain-policy` `matchProtected`). */
  readonly protectedPaths: readonly string[];
  /** Changed paths matched against the one-way door list (`domain-policy` `matchProtected`). */
  readonly oneWayPaths: readonly string[];
  /** Changed paths marked unreadable by the policy classifier; they can never be justified or amended. */
  readonly unreadablePaths: readonly string[];
  readonly branch: GateBranchFacts;
  readonly ci: GateCiFacts;
  readonly validation: GateValidationFacts;
  /** A reviewer can require the owner. Its answer never grants approval. */
  readonly review?: "approve" | "ask_owner" | "unanswered" | "joined" | "not_started" | "spend_limit" | "spend_unknown";
  /** The codes of an objection, so that whoever approves sees what it is about. */
  readonly reviewReasons?: readonly string[];
  /** Which reviews ended without a valid answer: the focus of each on a big change, or `change` for the only one. */
  readonly reviewsUnanswered?: readonly string[];
  readonly scope: GateScopeFacts;
  readonly steers: GateSteerFacts;
  readonly amendments: readonly GateContractAmendment[];
  readonly justifications: readonly GatePathJustification[];
  /** Evidence references shared across change-summary and policy findings (for example diff or snapshot refs). */
  readonly evidenceRefs?: readonly Id[];
}

/** Independent frozen snapshot produced once at binding and read directly by the rules. */
export interface BoundGateFacts {
  readonly gateKind: GateFacts["gateKind"];
  readonly headRevision: string;
  readonly policy: GateFacts["policy"];
  readonly mergePolicy: GateFacts["mergePolicy"];
  readonly labels: {
    readonly untrusted: boolean;
    readonly sensitive: boolean;
    readonly uSources: readonly Id[];
    readonly sSources: readonly Id[];
  };
  readonly protectedPaths: readonly string[];
  readonly oneWayPaths: readonly string[];
  readonly unreadablePaths: readonly string[];
  readonly outOfScopePaths: readonly string[];
  readonly contractTests: readonly string[];
  readonly scope: { readonly status: "missing" | "present"; readonly evidenceRefs: readonly Id[] };
  readonly branch:
    | { readonly status: "missing"; readonly evidenceRefs: readonly Id[] }
    | {
        readonly status: "observed";
        readonly branchHead: string | null;
        readonly expectation: BranchExpectation;
        readonly headIncludesBase: boolean | undefined;
        readonly queueTestsAdvancedBase?: true;
        readonly evidenceRefs: readonly Id[];
      };
  readonly ci: { readonly status: GateAssessment["ci"]; readonly evidenceRefs: readonly Id[] };
  readonly review: NonNullable<GateFacts["review"]> | null;
  readonly reviewReasons: readonly string[];
  readonly reviewsUnanswered: readonly string[];
  readonly validation:
    | { readonly status: "missing"; readonly evidenceRefs: readonly Id[] }
    | {
        readonly status: "present";
        readonly passed: boolean;
        readonly headRevision: string;
        readonly evidenceRefs: readonly Id[];
      };
  readonly steers:
    | { readonly status: "missing"; readonly evidenceRefs: readonly Id[] }
    | { readonly status: "present"; readonly steers: readonly GateSteer[]; readonly evidenceRefs: readonly Id[] };
  readonly amendments: readonly GateContractAmendment[];
  readonly justifications: readonly GatePathJustification[];
  readonly evidenceRefs: readonly Id[];
}

interface GateFindingCommon {
  readonly questions: [GateQuestionResult, GateQuestionResult, GateQuestionResult];
  readonly findings: GateRuleFinding[];
  readonly ci: GateAssessment["ci"];
}

export type GateFinding =
  | (GateFindingCommon & {
      readonly verdict: "failed";
      readonly reasonCode: GateReasonCode;
    })
  | (GateFindingCommon & {
      readonly verdict: "owner_required";
      readonly reasons: [GateOwnerReason, ...GateOwnerReason[]];
    });

export type GateInputBinding =
  | { readonly bound: true; readonly facts: GateFacts }
  | { readonly bound: false; readonly unboundInputs: readonly string[] };

export type GateAssessmentState =
  | { readonly tag: "loading" }
  | { readonly tag: "ruling"; readonly facts: BoundGateFacts }
  | {
      readonly tag: "failed";
      readonly reasonCode: GateReasonCode;
      readonly unboundInputs?: readonly string[];
      readonly finding?: Extract<GateFinding, { readonly verdict: "failed" }>;
    }
  | {
      readonly tag: "owner_required";
      readonly finding: Extract<GateFinding, { readonly verdict: "owner_required" }>;
    };

export type GateAssessmentEvent =
  { readonly type: "inputs_loaded"; readonly binding: GateInputBinding } | { readonly type: "rules_applied" };

export type GateAssessmentEffect =
  | { readonly kind: "apply_rules"; readonly facts: BoundGateFacts }
  | {
      readonly kind: "record_unbound";
      readonly reasonCode: "inputs_unbound";
      readonly unboundInputs: readonly [string, ...string[]];
    }
  | {
      readonly kind: "record_failed";
      readonly reasonCode: GateReasonCode;
      readonly finding: Extract<GateFinding, { readonly verdict: "failed" }>;
    }
  | {
      readonly kind: "record_owner_required";
      readonly reasons: readonly [GateOwnerReason, ...GateOwnerReason[]];
      readonly finding: Extract<GateFinding, { readonly verdict: "owner_required" }>;
    };
