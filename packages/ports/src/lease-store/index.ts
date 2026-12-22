// The connector owns locking and persistence. The caller owns scheduling and returns a plan.

export type LeaseStoreError = {
  readonly kind:
    | "not_found"
    | "conflict"
    | "attempt_superseded"
    | "idempotency_conflict"
    | "invalid_state"
    | "unavailable"
    | "io";
};

export type LeaseStoreResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: LeaseStoreError };

export interface LeaseStoreCapabilities {
  readonly port: "lease-store";
  readonly connector: string;
  readonly atomicMultiResource: true;
  readonly fenced: true;
}

export type LeaseStoreHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

export type ResourceState = "registering" | "active" | "unhealthy" | "draining" | "retired" | "registration_failed";
export type LeaseState =
  "held_by_run" | "held_for_verification" | "release_pending" | "resetting" | "available" | "quarantined";

/** Values supplied by the contracts and persistence units. The port carries them without defining their encodings. */
export interface LeaseStoreValues {
  readonly hook: unknown;
  readonly disposition: unknown;
  readonly leaseStatus: {
    readonly leaseId: string;
    readonly leaseGeneration: number;
    readonly state: LeaseState;
    readonly expiresAt?: string;
  };
  readonly commandReceipt: unknown;
  readonly ledgerFact: unknown;
  readonly outboxEntry: unknown;
}

export interface LeaseStoreContext {
  readonly projectId: string;
}

export interface RunFence {
  readonly runId: string;
  readonly attemptId: string;
  readonly generation: number;
}

export interface ResourceRegistration<H> {
  readonly resourceId: string;
  readonly name: string;
  readonly kind: string;
  readonly capacity: number;
  readonly attributes: Readonly<Record<string, string>>;
  readonly providerConnector: string;
  readonly hooks: { readonly reset: H; readonly setup?: H; readonly healthCheck?: H; readonly teardown?: H };
  readonly defaultTtlMs?: number;
  readonly maxTtlMs?: number;
  readonly healthCheckIntervalMs?: number;
}

export interface StoredResource<H> extends ResourceRegistration<H> {
  readonly status: ResourceState;
  readonly nextGeneration: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LeaseClaim {
  readonly requestId: string;
  readonly principalScopeId: string;
  readonly workflowId?: string;
  readonly itemId: string;
  readonly assignmentId: string;
  readonly runFence: RunFence;
  readonly resourceIds: readonly string[];
  readonly priority: number;
  readonly ttlMs: number;
  readonly waitMode: "wait" | "no_wait";
}

export interface QueuedClaim extends LeaseClaim {
  readonly resourceId: string;
  readonly queueSeq: number;
  readonly enqueuedAt: string;
  readonly fenceCurrent: boolean;
}

export interface WaitForEdge {
  readonly waiter: string;
  readonly waitsOn: string;
}

export interface StoredLeaseRequest<D> {
  readonly claim: LeaseClaim;
  readonly inputDigest: `sha256:${string}`;
  readonly disposition: D;
}

export interface LeaseGrant {
  readonly resourceId: string;
  readonly slotIndex: number;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly claim: LeaseClaim;
  readonly expiresAt: string;
  readonly accessHandleRef?: string;
}

export interface LeasePatch {
  readonly holderKind?: "run" | "workflow";
  readonly holderFence?: RunFence;
  readonly verificationRef?: string;
  readonly expiresAt?: string;
  readonly holdDeadline?: string;
  readonly releaseReason?:
    | "run_enters_wait"
    | "holder_fenced"
    | "run_ended"
    | "holder_released"
    | "lease_expired"
    | "hold_deadline"
    | "verification_done";
  readonly resetAttemptId?: string;
  readonly resetClaimOwner?: string;
  readonly resetStartedAt?: string;
  readonly resetClaimExpiresAt?: string;
  readonly accessHandleRef?: string;
  readonly failureReason?:
    | "revocation_failed"
    | "reset_failed"
    | "reset_claim_expired_ambiguous"
    | "hook_authorization_denied";
}

export interface LeaseSlot extends Omit<LeaseGrant, "expiresAt" | "accessHandleRef">, LeasePatch {
  readonly state: LeaseState;
}

export interface LockResourcesOptions {
  /** Non-empty, unique resource IDs in strictly ascending order. */
  readonly resourceIds: readonly string[];
  readonly expectedRunFence?: RunFence;
  readonly includeWaitGraph?: boolean;
  readonly requestId?: string;
}

export interface LockedResources<V extends LeaseStoreValues> {
  readonly resources: readonly StoredResource<V["hook"]>[];
  readonly slots: readonly LeaseSlot[];
  readonly queue: readonly QueuedClaim[];
  readonly request?: StoredLeaseRequest<V["disposition"]>;
  /** Present only when the project wait graph is locked. */
  readonly waitForEdges?: readonly WaitForEdge[];
}

export interface LeaseWrites<V extends LeaseStoreValues> {
  readonly commandReceipt?: V["commandReceipt"];
  readonly ledgerFacts: readonly V["ledgerFact"][];
  readonly outboxEntries: readonly V["outboxEntry"][];
}

export interface LeasePlan<V extends LeaseStoreValues> extends LeaseWrites<V> {
  readonly grants?: readonly LeaseGrant[];
  readonly enqueues?: readonly LeaseClaim[];
  readonly denials?: readonly StoredLeaseRequest<V["disposition"]>[];
  readonly cancellations?: readonly StoredLeaseRequest<V["disposition"]>[];
  readonly requestDisposition?: StoredLeaseRequest<V["disposition"]>;
}

export interface RenewLeaseInput<V extends LeaseStoreValues> {
  readonly principalScopeId: string;
  readonly heartbeatId: string;
  readonly inputDigest: `sha256:${string}`;
  readonly leaseId: string;
  readonly leaseGeneration: number;
  readonly newExpiresAt: string;
  readonly expectedRunFence: RunFence;
  readonly auditFact: V["ledgerFact"];
}

export type TransitionLeaseInput<V extends LeaseStoreValues> = Omit<LeaseWrites<V>, "ledgerFacts"> & {
  readonly leaseId: string;
  /** When supplied, restricts the compare-and-set to this member of the bundle. */
  readonly resourceId?: string;
  readonly expectedGeneration: number;
  readonly nextState: LeaseState;
  readonly bumpGeneration?: boolean;
  readonly patch: LeasePatch;
  readonly auditFacts: readonly V["ledgerFact"][];
} & (
    | { readonly expectedState: "resetting"; readonly expectedResetAttemptId: string }
    | { readonly expectedState: Exclude<LeaseState, "resetting">; readonly expectedResetAttemptId?: never }
  );

export interface SweepCandidates<V extends LeaseStoreValues> {
  readonly expiredRunLeases: readonly LeaseSlot[];
  readonly fencedRunLeases: readonly LeaseSlot[];
  readonly dueVerificationRenewals: readonly LeaseSlot[];
  readonly expiredVerificationHolds: readonly LeaseSlot[];
  readonly pendingResets: readonly LeaseSlot[];
  readonly expiredResetClaims: readonly LeaseSlot[];
  readonly staleQueueClaims: readonly QueuedClaim[];
  readonly dueHealthChecks: readonly StoredResource<V["hook"]>[];
}

export interface LeaseStore<V extends LeaseStoreValues = LeaseStoreValues> {
  capabilities(): LeaseStoreCapabilities;
  health(): Promise<LeaseStoreHealth>;
  /** Resource names are unique in the project until retirement. Generations are monotonic. */
  registerResource(
    ctx: LeaseStoreContext,
    input: ResourceRegistration<V["hook"]>,
  ): Promise<LeaseStoreResult<StoredResource<V["hook"]>>>;
  updateResourceStatus(
    ctx: LeaseStoreContext,
    input: { readonly resourceId: string; readonly expectedStatus: ResourceState; readonly status: ResourceState },
  ): Promise<LeaseStoreResult<StoredResource<V["hook"]>>>;
  getResource(ctx: LeaseStoreContext, resourceId: string): Promise<LeaseStoreResult<StoredResource<V["hook"]>>>;
  listResources(ctx: LeaseStoreContext): Promise<LeaseStoreResult<readonly StoredResource<V["hook"]>[]>>;
  /**
   * Locks the asserted run fence, then the optional project wait graph, then resources in ascending order.
   * Rejects unsorted input before calling decide. The snapshot is project scoped and decide is synchronous and pure.
   * The connector checks slot occupancy and the project-wide request digest, and commits the whole plan or none of it.
   * A bundle grant shares max(nextGeneration) and advances every member's nextGeneration past it.
   */
  withLockedResources(
    ctx: LeaseStoreContext,
    options: LockResourcesOptions,
    decide: (snapshot: LockedResources<V>) => LeaseStoreResult<LeasePlan<V>>,
  ): Promise<LeaseStoreResult<void>>;
  /**
   * Replays a matching heartbeat receipt before checking the live run fence, generation, state and expiry.
   * The expiry update, receipt, audit fact and outbox wake are atomic. At expiry, a fresh renewal is refused.
   */
  renewLease(ctx: LeaseStoreContext, input: RenewLeaseInput<V>): Promise<LeaseStoreResult<V["leaseStatus"]>>;
  /** Compares state, generation and, for resetting, the exact reset attempt before writing any effects. */
  transitionLease(ctx: LeaseStoreContext, input: TransitionLeaseInput<V>): Promise<LeaseStoreResult<void>>;
  listLeases(ctx: LeaseStoreContext): Promise<LeaseStoreResult<readonly V["leaseStatus"][]>>;
  getRequestDisposition(ctx: LeaseStoreContext, requestId: string): Promise<LeaseStoreResult<V["disposition"]>>;
  scanSweepCandidates(
    ctx: LeaseStoreContext,
    options: { readonly now: string; readonly renewMarginMs: number },
  ): Promise<LeaseStoreResult<SweepCandidates<V>>>;
}
