import type {
  ActorRef,
  Destination,
  Digest,
  EffectProposal,
  FinalCheck,
  Labels,
  ProbeFailure,
  ProbeResult,
  Scope,
  StepDispatchRequest,
  StepDisposition,
  StepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { Clock } from "@acharapakha/factory-contracts/kernel";
import type { OperationPlan } from "@acharapakha/factory-domain/effects";
import type {
  ApprovalEffect,
  ApprovalState,
  AuthorizationState,
  Decision,
  IdentityCheck,
  InvocationRow,
  LiveFacts,
} from "@acharapakha/factory-domain/policy";
import type {
  CheckEntry,
  ChecksSummary,
  CodeHost,
  CodeHostEffectClass,
  CodeHostLiveFacts,
  CodeHostProbeObservation,
  CodeHostRepo,
  CodeHostResult,
  CodeHostUnknownFact,
  LivePrState,
  MergeMethod,
  MergeQueue,
  MergeReceipt,
  PrReceipt,
  PushReceipt,
  RenderedBody,
} from "@acharapakha/factory-ports/code-host";

import type { PublishedChange } from "./published.ts";
import type { PullRequestText } from "./request-text.ts";

export type BrokerHost = Pick<
  CodeHost,
  | "manifest"
  | "liveFacts"
  | "getChecks"
  | "render"
  | "pushBranch"
  | "openPr"
  | "updatePr"
  | "closePr"
  | "mergePr"
  | "probeRef"
  | "probePr"
  | "probeMerge"
> &
  MergeQueue & {
    includesCommit?(repo: CodeHostRepo, branch: string, base: string, head: string): Promise<boolean | null>;
    prStatus?(
      repo: CodeHostRepo,
      number: number,
    ): Promise<
      CodeHostResult<
        | { readonly state: "open" | "closed"; readonly headSha?: string; readonly mergeability?: string }
        | {
            readonly state: "merged";
            readonly headSha: string;
            readonly baseRef: string;
            readonly mergeCommitSha: string;
          }
      >
    >;
    mergeRule(
      repo: CodeHostRepo,
      branch: string,
    ): Promise<CodeHostResult<{ requiresMergeQueue: boolean | CodeHostUnknownFact }>>;
  };

/** Fresh dispatch facts. The advanced base is checked again for each attempt. */
export type DispatchSnapshot = Snapshot & { queuePushBase?: string };

export interface BrokerDependencies {
  store: BrokerStore;
  clock: Clock;
  host: BrokerHost;
  connectorInstanceId: string;
  repositories: readonly CodeHostRepo[];
}

/** Resolved from the checked change and the configured destination for this proposal. */
export interface ShipSource {
  repo: CodeHostRepo;
  /** Project membership is independent of permission to use a connector. */
  destination: LiveFacts["destination"];
  branch: string;
  headRevision: string;
  baseBranch: string;
  baseRevision: string;
  expectedOldRevision: string | null;
  title: string;
  body: string;
  mergeMethod: MergeMethod;
  requiredChecks: readonly string[];
  labels: Labels;
  provenanceDigest: Digest;
  /** Missing only when the mirror isn't on this host, which nothing is proposed without. */
  published?: PublishedChange;
  /** Null means there is no previous open PR on this branch. Fail resolution if unknown. */
  openPr: number | null;
  /** The pull request text proved before a return. A later edit must not become the approved starting point. */
  expectedPreviousRepresentationDigest?: Digest;
  /** The pull request may still show this base until the joined push is visible. */
  previousBaseSha?: string;
  /** The change repairs the target branch, so its own failed check never waits for that branch to be repaired. */
  repairsTarget?: true;
  /** Local to the dispatch host. Only a frozen, checked mirror qualifies. */
  mirror: { path: string; headSha: string } | null;
}

export interface BrokerApproval {
  /** The publication rule pays for the update, leaving the merge decision open. */
  republish?: boolean;
  state: ApprovalState;
  rows: InvocationRow[];
  notifications: ApprovalEffect[];
  /** Copied when the gate reads the broker's proposal for this approval. */
  bindingDigest: Digest;
}

export interface BrokerAccess {
  identity: IdentityCheck;
  access: "allow" | "acl_deny" | "hard_deny";
  policyRevision: string;
  revocationClear: boolean;
  approverEligible: boolean;
}

/** Serialize even creation. Commit changes to the draft and locked approval before returning. */
export interface BrokerStore {
  transaction<T>(operationId: string, work: (tx: BrokerTransaction) => Promise<T>): Promise<T>;
}

export interface BrokerTransaction {
  readonly verifiedOwner?: ActorRef;
  operation: BrokerOperation | null;
  /** Claim in project scope, rejecting a prior command for a different operation. */
  claim(proposal: EffectProposal): Promise<void>;
  /** Resolve the pinned proposal, rechecking current provenance and the mirror on this host.
   * Keep openPr pinned to the original target even after a new PR has been proved.
   * `recorded` is the text of the operation that is being carried out. It is kept, whatever a new proposal would say. */
  resolve(proposal: EffectProposal, recorded?: PullRequestText): Promise<ShipSource>;
  /** Only the approval linked to this operation, under the same lock used for withdrawal. */
  lockApproval(approvalId: string): Promise<BrokerApproval | null>;
  /** Check current identity, fence, ACL, policy, cancellation and approver eligibility under lock. */
  access(request: StepDispatchRequest, decision: Decision): Promise<BrokerAccess>;
  /** Until when the item waits, as stored with it, or null while it doesn't wait. */
  waitsUntil(scope: Scope): Promise<string | null>;
  /** Whether another operation has a write out. Until this transaction ends, no other one gets an answer. */
  otherWrite(): Promise<boolean>;
}

export interface Snapshot {
  facts: StepScopeFacts;
  destination: Destination;
  decision: Decision;
  action: CodeHostEffectClass;
  live: CodeHostLiveFacts | null;
  rendered?: RenderedBody;
}

export type WriteReceipt = PushReceipt | PrReceipt | MergeReceipt;

export interface Attempt {
  request: StepDispatchRequest;
  /** A poll that ended before the target was read. */
  waiting?: Pick<CodeHostLiveFacts, "checkedAtMs" | "checks_on_head">;
  authorization?: AuthorizationState;
  check?: FinalCheck;
  snapshot?: Snapshot;
  /** A second look after a definite refusal. The original check still proves the reservation. */
  refusal?: {
    reason: string;
    snapshot?: Snapshot;
    check?: FinalCheck;
    /** The failed checks of the commit that the merge queue tested. */
    tested?: ChecksSummary;
  };
  reason?: string;
  receipt?: WriteReceipt;
  answer?: StepDisposition;
}

export interface Observation {
  stepId: string;
  ref: string;
  result: ProbeResult | ProbeFailure;
  observation?: CodeHostProbeObservation;
  reconcileAttempt?: number;
}

/** Which check failed, and how many of that name the commit had. Two workflows may name a job alike. */
export interface FailedCheck extends Pick<CheckEntry, "name" | "kind" | "appId"> {
  readonly times: number;
}

export interface FactoryResolution {
  factory: true;
  decisionRef: string;
  evidence: Pick<
    LivePrState,
    "prNumber" | "state" | "merged" | "headRef" | "headSha" | "baseRef" | "representationDigest"
  > & {
    checkedAtMs: number;
    branchSha: string;
    baseSha?: string;
  };
}

export interface BrokerOperation {
  operationId: string;
  proposal: EffectProposal;
  plan: OperationPlan;
  source: Omit<ShipSource, "mirror">;
  bindingDigest: Digest;
  steps: Snapshot[];
  attempts: Attempt[];
  observations: Observation[];
  resolution?: FactoryResolution | { owner: ActorRef; decisionRef: string; evidenceRef?: string };
  /** What the owner said about a push that was found after it had been given up. It is said once. */
  pushAnswer?: {
    answer: "accept" | "by-hand";
    commit: string;
    owner: ActorRef;
    /** An RFC 3339 instant. */
    at: string;
    decisionRef: string;
    evidenceRef: string;
  };
  /** The approval that started this operation. */
  approvalId?: string;
  /** Only a known requirement chooses the queue. Keep that choice across dispatches. */
  viaQueue?: boolean;
  /** It was seen in the queue, so a removal is an answer to this operation and not to an earlier one. */
  queued?: true;
  /** When a check of the merge was first read as failed. It stays, so no later run starts the time again. */
  redSince?: string;
  /** Every check of the merge that was ever read as failed. Each has to be seen as passed before the merge. */
  failedChecks?: FailedCheck[];
  /** From a matching PR probe or the published change of a separate merge. */
  verifiedPrNumber?: number;
}
