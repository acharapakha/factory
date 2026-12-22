import type {
  LeaseSlot,
  LeaseStore,
  LeaseStoreContext,
  LeaseStoreError,
  LeaseStoreResult,
  LeaseStoreValues,
  QueuedClaim,
  RunFence,
  StoredLeaseRequest,
  StoredResource,
  WaitForEdge,
} from "@acharapakha/factory-ports/lease-store";
import type {
  ConformanceLeaseStore,
  LeaseStoreOperation,
  LeaseStoreReplyTiming,
} from "@acharapakha/factory-ports/lease-store/conformance";

export type Fault =
  | "drops_capability"
  | "unavailable"
  | "reuses_live_name"
  | "loses_generation"
  | "accepts_stale_grant_generation"
  | "overbooks"
  | "partial_plan"
  | "accepts_reverse_order"
  | "scopes_request_by_resource"
  | "rewrites_promotion"
  | "drops_wait_graph"
  | "stale_queue_as_current"
  | "renews_at_expiry"
  | "renews_at_hold_deadline"
  | "ignores_run_fence"
  | "forgets_heartbeat"
  | "ignores_heartbeat_digest"
  | "ignores_heartbeat_principal"
  | "ignores_renew_generation"
  | "ignores_generation"
  | "ignores_reset_attempt"
  | "ignores_expected_state"
  | "allows_quarantine_grant"
  | "does_not_bump_on_transition"
  | "leaks_projects"
  | "loses_renew_audit"
  | "drops_transition_outbox";

interface Values extends LeaseStoreValues {
  readonly hook: string;
  readonly disposition: string;
  readonly commandReceipt: string;
  readonly ledgerFact: string;
  readonly outboxEntry: string;
}

interface Project {
  resources: Map<string, StoredResource<string>>;
  slots: LeaseSlot[];
  requests: Map<string, StoredLeaseRequest<string>>;
  queue: QueuedClaim[];
  edges: readonly WaitForEdge[];
  fence?: RunFence;
  heartbeats: Map<string, { digest: string; status: Values["leaseStatus"] }>;
  writes: { receipts: number; facts: number; outbox: number };
}

const emptyProject = (): Project => ({
  resources: new Map(),
  requests: new Map(),
  queue: [],
  edges: [],
  slots: [],
  heartbeats: new Map(),
  writes: { receipts: 0, facts: 0, outbox: 0 },
});

const ok = <T>(value: T): LeaseStoreResult<T> => ({ ok: true, value });
const err = (kind: LeaseStoreError["kind"]): LeaseStoreResult<never> => ({ ok: false, error: { kind } });

function status(slot: LeaseSlot): Values["leaseStatus"] {
  const { leaseId, leaseGeneration, state, expiresAt } = slot;
  return { leaseId, leaseGeneration, state, ...(expiresAt === undefined ? {} : { expiresAt }) };
}

/** A synchronous stand-in used only to prove the conformance cases refuse specific faults. */
export async function openStandInLeaseStore(fault?: Fault): Promise<ConformanceLeaseStore<Values>> {
  const projects = new Map<string, Project>();
  let now = "";
  let lost: { operation: LeaseStoreOperation; timing: LeaseStoreReplyTiming } | undefined;
  const key = ({ projectId }: LeaseStoreContext) => (fault === "leaks_projects" ? "shared" : projectId);
  function project(ctx: LeaseStoreContext): Project {
    const id = key(ctx);
    const found = projects.get(id) ?? emptyProject();
    projects.set(id, found);
    return found;
  }
  function fenceMatches(data: Project, wanted: RunFence): boolean {
    const fence = data.fence;
    return (
      fence?.runId === wanted.runId && fence.attemptId === wanted.attemptId && fence.generation === wanted.generation
    );
  }
  function queueWithFences(data: Project): QueuedClaim[] {
    return data.queue.map((entry) => ({
      ...entry,
      fenceCurrent: fault === "stale_queue_as_current" || fenceMatches(data, entry.runFence),
    }));
  }
  function drop(operation: LeaseStoreOperation, timing: LeaseStoreReplyTiming): boolean {
    if (lost?.operation !== operation || lost.timing !== timing) return false;
    lost = undefined;
    return true;
  }
  function requestKey(id: string, ids: readonly string[]): string {
    return fault === "scopes_request_by_resource" ? `${id}:${ids.join(",")}` : id;
  }
  const store: LeaseStore<Values> = {
    capabilities: () => ({
      port: "lease-store",
      connector: fault === "drops_capability" ? "" : "stand-in",
      atomicMultiResource: true,
      fenced: true,
    }),
    health: async () => (fault === "unavailable" ? { status: "unavailable", reason: "offline" } : { status: "ok" }),
    async registerResource(ctx, input) {
      const data = project(ctx);
      if (
        data.resources.has(input.resourceId) ||
        (fault !== "reuses_live_name" &&
          [...data.resources.values()].some((row) => row.name === input.name && row.status !== "retired"))
      )
        return err("conflict");
      if (!Number.isSafeInteger(input.capacity) || input.capacity < 1) return err("invalid_state");
      const resource = {
        ...input,
        status: "registering",
        nextGeneration: 1,
        createdAt: now,
        updatedAt: now,
      } satisfies StoredResource<string>;
      data.resources.set(input.resourceId, resource);
      return ok(resource);
    },
    async updateResourceStatus(ctx, input) {
      const data = project(ctx);
      const found = data.resources.get(input.resourceId);
      if (found === undefined) return err("not_found");
      if (found.status !== input.expectedStatus) return err("invalid_state");
      const resource = { ...found, status: input.status, updatedAt: now };
      data.resources.set(input.resourceId, resource);
      return ok(resource);
    },
    async getResource(ctx, id) {
      const found = project(ctx).resources.get(id);
      return found === undefined ? err("not_found") : ok(found);
    },
    async listResources(ctx) {
      return ok([...project(ctx).resources.values()]);
    },
    async withLockedResources(ctx, opts, decide) {
      if (drop("plan", "before_commit")) return err("io");
      const data = project(ctx);
      const { resourceIds, expectedRunFence, requestId } = opts;
      if (
        resourceIds.length === 0 ||
        (fault !== "accepts_reverse_order" && resourceIds.some((id, i) => i > 0 && id <= (resourceIds[i - 1] ?? "")))
      )
        return err("invalid_state");
      if (expectedRunFence !== undefined && fault !== "ignores_run_fence" && !fenceMatches(data, expectedRunFence))
        return err("attempt_superseded");
      const resources: StoredResource<string>[] = [];
      for (const id of resourceIds) {
        const resource = data.resources.get(id);
        if (resource === undefined) return err("not_found");
        resources.push(resource);
      }
      const existing = requestId === undefined ? undefined : data.requests.get(requestKey(requestId, resourceIds));
      const decision = decide(
        structuredClone({
          resources,
          slots: data.slots.filter((slot) => resourceIds.includes(slot.resourceId) && slot.state !== "available"),
          queue: queueWithFences(data).filter((entry) => resourceIds.includes(entry.resourceId)),
          ...(existing === undefined ? {} : { request: existing }),
          ...(opts.includeWaitGraph === true && fault !== "drops_wait_graph" ? { waitForEdges: data.edges } : {}),
        }),
      );
      if (!decision.ok) return decision;
      const plan = decision.value;
      const persisted = plan.requestDisposition;
      if (persisted !== undefined && existing !== undefined && persisted.inputDigest !== existing.inputDigest)
        return err("idempotency_conflict");
      const changed = fault === "partial_plan" ? data : structuredClone(data);
      for (const grant of plan.grants ?? []) {
        const resource = changed.resources.get(grant.resourceId);
        const bundleGeneration = Math.max(
          ...resources
            .filter(({ resourceId }) => grant.claim.resourceIds.includes(resourceId))
            .map(({ nextGeneration }) => nextGeneration),
        );
        if (
          !resourceIds.includes(grant.resourceId) ||
          resource?.status !== "active" ||
          grant.slotIndex < 0 ||
          grant.slotIndex >= resource.capacity ||
          (fault !== "accepts_stale_grant_generation" && grant.leaseGeneration !== bundleGeneration)
        )
          return err("invalid_state");
        const occupied = changed.slots.find(
          (slot) =>
            slot.resourceId === grant.resourceId && slot.slotIndex === grant.slotIndex && slot.state !== "available",
        );
        if (
          occupied !== undefined &&
          fault !== "overbooks" &&
          !(occupied.state === "quarantined" && fault === "allows_quarantine_grant")
        )
          return err("conflict");
        changed.slots.push({ ...grant, state: "held_by_run" });
        changed.resources.set(resource.resourceId, {
          ...resource,
          nextGeneration: fault === "loses_generation" ? resource.nextGeneration : grant.leaseGeneration + 1,
        });
        changed.queue = changed.queue.filter((entry) => entry.requestId !== grant.claim.requestId);
      }
      for (const claim of plan.enqueues ?? []) {
        for (const id of claim.resourceIds) {
          changed.queue.push({
            ...claim,
            resourceId: id,
            queueSeq: changed.queue.length + 1,
            enqueuedAt: now,
            fenceCurrent: true,
          });
        }
      }
      for (const disposition of [...(plan.denials ?? []), ...(plan.cancellations ?? [])]) {
        changed.requests.set(requestKey(disposition.claim.requestId, disposition.claim.resourceIds), disposition);
        changed.queue = changed.queue.filter((entry) => entry.requestId !== disposition.claim.requestId);
      }
      if (
        persisted !== undefined &&
        (existing === undefined || (plan.grants !== undefined && fault !== "rewrites_promotion"))
      ) {
        changed.requests.set(requestKey(persisted.claim.requestId, persisted.claim.resourceIds), persisted);
      }
      changed.writes.receipts += Number(plan.commandReceipt !== undefined);
      changed.writes.facts += plan.ledgerFacts.length;
      changed.writes.outbox += plan.outboxEntries.length;
      projects.set(key(ctx), changed);
      return drop("plan", "after_commit") ? err("io") : ok(undefined);
    },
    async renewLease(ctx, input) {
      if (drop("renew", "before_commit")) return err("io");
      const data = project(ctx);
      const heartbeat =
        fault === "ignores_heartbeat_principal" ? input.heartbeatId : `${input.principalScopeId}/${input.heartbeatId}`;
      const receipt = data.heartbeats.get(heartbeat);
      if (receipt !== undefined) {
        return receipt.digest === input.inputDigest || fault === "ignores_heartbeat_digest"
          ? ok(receipt.status)
          : err("idempotency_conflict");
      }
      const index = data.slots.findIndex((slot) => slot.leaseId === input.leaseId);
      const slot = data.slots[index];
      if (
        (fault !== "ignores_run_fence" && !fenceMatches(data, input.expectedRunFence)) ||
        slot?.state !== "held_by_run" ||
        (fault !== "ignores_renew_generation" && slot.leaseGeneration !== input.leaseGeneration) ||
        slot.expiresAt === undefined ||
        (fault === "renews_at_expiry" ? slot.expiresAt < now : slot.expiresAt <= now)
      )
        return err("attempt_superseded");
      const renewed = { ...slot, expiresAt: input.newExpiresAt };
      const result = status(renewed);
      data.slots[index] = renewed;
      if (fault === "forgets_heartbeat") data.heartbeats.clear();
      data.heartbeats.set(heartbeat, { digest: input.inputDigest, status: result });
      data.writes.receipts++;
      if (fault !== "loses_renew_audit") data.writes.facts++;
      data.writes.outbox++;
      return drop("renew", "after_commit") ? err("io") : ok(result);
    },
    async transitionLease(ctx, input) {
      if (drop("transition", "before_commit")) return err("io");
      const data = project(ctx);
      const slots = data.slots.filter(
        (slot) =>
          slot.leaseId === input.leaseId && (input.resourceId === undefined || input.resourceId === slot.resourceId),
      );
      if (
        slots.length === 0 ||
        slots.some(
          (slot) =>
            (fault !== "ignores_expected_state" && slot.state !== input.expectedState) ||
            (fault !== "ignores_generation" && slot.leaseGeneration !== input.expectedGeneration) ||
            (fault !== "ignores_reset_attempt" &&
              input.expectedState === "resetting" &&
              slot.resetAttemptId !== input.expectedResetAttemptId),
        )
      )
        return err("attempt_superseded");
      const bump = input.bumpGeneration === true && fault !== "does_not_bump_on_transition";
      const generation = Math.max(
        input.expectedGeneration + 1,
        ...slots.map((slot) => data.resources.get(slot.resourceId)?.nextGeneration ?? 0),
      );
      data.slots = data.slots.map((slot) =>
        slots.includes(slot)
          ? {
              ...slot,
              ...input.patch,
              state: input.nextState,
              leaseGeneration: bump ? generation : slot.leaseGeneration,
            }
          : slot,
      );
      if (bump) {
        for (const { resourceId } of slots) {
          const resource = data.resources.get(resourceId);
          if (resource !== undefined) data.resources.set(resourceId, { ...resource, nextGeneration: generation + 1 });
        }
      }
      data.writes.receipts += Number(input.commandReceipt !== undefined);
      data.writes.facts += input.auditFacts.length;
      if (fault !== "drops_transition_outbox") data.writes.outbox += input.outboxEntries.length;
      return drop("transition", "after_commit") ? err("io") : ok(undefined);
    },
    async listLeases(ctx) {
      return ok(project(ctx).slots.map(status));
    },
    async getRequestDisposition(ctx, id) {
      const found = [...project(ctx).requests.values()].find((entry) => entry.claim.requestId === id);
      return found === undefined ? err("not_found") : ok(found.disposition);
    },
    async scanSweepCandidates(ctx, opts) {
      const data = project(ctx);
      const holds = data.slots.filter((slot) => slot.state === "held_for_verification");
      return ok({
        expiredRunLeases: data.slots.filter(
          (slot) => slot.state === "held_by_run" && slot.expiresAt !== undefined && slot.expiresAt <= opts.now,
        ),
        fencedRunLeases: data.slots.filter(
          (slot) => slot.state === "held_by_run" && !fenceMatches(data, slot.claim.runFence),
        ),
        pendingResets: data.slots.filter((slot) => slot.state === "release_pending"),
        expiredResetClaims: data.slots.filter(
          (slot) =>
            slot.state === "resetting" &&
            slot.resetClaimExpiresAt !== undefined &&
            slot.resetClaimExpiresAt <= opts.now,
        ),
        dueVerificationRenewals: holds.filter(
          ({ holdDeadline, expiresAt }) =>
            holdDeadline !== undefined &&
            (fault === "renews_at_hold_deadline" ? opts.now <= holdDeadline : opts.now < holdDeadline) &&
            expiresAt !== undefined &&
            Date.parse(expiresAt) <= Date.parse(opts.now) + opts.renewMarginMs,
        ),
        expiredVerificationHolds: holds.filter(
          ({ holdDeadline }) => holdDeadline !== undefined && holdDeadline <= opts.now,
        ),
        staleQueueClaims: queueWithFences(data).filter(({ fenceCurrent }) => !fenceCurrent),
        dueHealthChecks: [],
      });
    },
  };
  return {
    store,
    resetHook: "reset",
    disposition: (id, variant) => `${variant}:${id}`,
    receipt: (id) => id,
    fact: (id) => id,
    outbox: (id) => id,
    async setFence(ctx, fence) {
      project(ctx).fence = fence;
    },
    async setWaitForEdges(ctx, edges) {
      project(ctx).edges = edges;
    },
    setNow(instant) {
      now = instant;
    },
    loseReply(operation, timing) {
      lost = { operation, timing };
    },
    async writes(ctx) {
      return { ...project(ctx).writes };
    },
  };
}
