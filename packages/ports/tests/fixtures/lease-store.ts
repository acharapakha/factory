import type {
  LeaseClaim,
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
  | "allows_held_for_verification_grant"
  | "allows_release_pending_grant"
  | "allows_resetting_grant"
  | "renews_older_generation"
  | "releases_older_generation"
  | "resets_older_generation"
  | "leaks_sweep"
  | "leaks_transition"
  | "leaks_status"
  | "leaks_slots"
  | "leaks_queue"
  | "accepts_split_generation"
  | "accepts_partial_grant"
  | "renews_one_member"
  | "clears_queue_on_grant"
  | "clears_queue_on_cancel"
  | "clears_queue_on_denial"
  | "ignores_denials"
  | "checks_one_member"
  | "grants_after_denial"
  | "grants_twice"
  | "swallows_decision_error"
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
  | "allows_quarantined_grant"
  | "skips_next_generation_on_bump"
  | "omits_pending_resets"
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

function status(slot: LeaseSlot, resourceIds = slot.claim.resourceIds) {
  const { leaseId, leaseGeneration, state, expiresAt } = slot;
  return { leaseId, resourceIds, leaseGeneration, state, ...(expiresAt === undefined ? {} : { expiresAt }) };
}

export interface StoreChoices {
  readonly repeatGrant?: "conflict" | "invalid_state";
  readonly grouped?: boolean;
  readonly missingLease?: "not_found";
  readonly occupied?: "invalid_state";
  readonly stateMismatch?: "conflict";
  readonly notRenewable?: "invalid_state";
}

/** A synchronous stand-in for both valid connector choices and individual faults. */
export async function openStandInLeaseStore(
  fault?: Fault,
  choices: StoreChoices = {},
): Promise<ConformanceLeaseStore<Values>> {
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
  // A missing project predicate reads the first tenant's rows instead.
  function scoped(ctx: LeaseStoreContext, leak: Fault): Project {
    return fault === leak ? (projects.values().next().value ?? project(ctx)) : project(ctx);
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
      const data = project(ctx).resources.has(input.resourceId) ? project(ctx) : scoped(ctx, "leaks_status");
      const found = data.resources.get(input.resourceId);
      if (found === undefined) return err("not_found");
      if (found.status !== input.expectedStatus) return err(choices.stateMismatch ?? "invalid_state");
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
          slots: scoped(ctx, "leaks_slots").slots.filter(
            (slot) => resourceIds.includes(slot.resourceId) && slot.state !== "available",
          ),
          queue: queueWithFences(scoped(ctx, "leaks_queue")).filter((entry) => resourceIds.includes(entry.resourceId)),
          ...(existing === undefined ? {} : { request: existing }),
          ...(opts.includeWaitGraph === true && fault !== "drops_wait_graph" ? { waitForEdges: data.edges } : {}),
        }),
      );
      if (!decision.ok) return fault === "swallows_decision_error" ? ok(undefined) : decision;
      const plan = decision.value;
      const persisted = plan.requestDisposition;
      if (persisted !== undefined && existing !== undefined && persisted.inputDigest !== existing.inputDigest)
        return err("idempotency_conflict");
      const changed = fault === "partial_plan" ? data : structuredClone(data);
      const grants = plan.grants ?? [];
      for (const [requestId, members] of Map.groupBy(grants, ({ claim }) => claim.requestId)) {
        const first = members[0];
        if (!first) return err("invalid_state");
        const id = requestKey(requestId, first.claim.resourceIds);
        const prior = data.requests.get(id);
        const granted = data.slots.some(({ claim }) => requestKey(claim.requestId, claim.resourceIds) === id);
        if (granted && fault !== "grants_twice") return err(choices.repeatGrant ?? "idempotency_conflict");
        if (
          !granted &&
          prior &&
          !data.queue.some((entry) => entry.requestId === requestId) &&
          fault !== "grants_after_denial"
        )
          return err(choices.repeatGrant ?? "idempotency_conflict");

        // Exactly one grant per requested resource, all for the same lease.
        const ids = new Set(members.map((member) => member.resourceId));
        const complete = (claim: LeaseClaim) =>
          claim.resourceIds.length === members.length && [...ids].every((id) => claim.resourceIds.includes(id));
        if (
          fault !== "accepts_partial_grant" &&
          (ids.size !== members.length ||
            members.some((member) => member.leaseId !== first.leaseId || !complete(member.claim)) ||
            (prior && !complete(prior.claim)) ||
            (persisted?.claim.requestId === requestId && !complete(persisted.claim)))
        )
          return err("invalid_state");
      }
      for (const grant of grants) {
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
          (fault !== "accepts_stale_grant_generation" &&
            grant.leaseGeneration !== bundleGeneration &&
            !(fault === "accepts_split_generation" && grant.leaseGeneration === resource.nextGeneration))
        )
          return err("invalid_state");
        const occupied = changed.slots.find(
          (slot) =>
            slot.resourceId === grant.resourceId && slot.slotIndex === grant.slotIndex && slot.state !== "available",
        );
        if (occupied !== undefined && fault !== "overbooks" && fault !== `allows_${occupied.state}_grant`)
          return err(choices.occupied ?? "conflict");
        changed.slots.push({ ...grant, state: "held_by_run" });
        changed.resources.set(resource.resourceId, {
          ...resource,
          nextGeneration: fault === "loses_generation" ? resource.nextGeneration : grant.leaseGeneration + 1,
        });
        changed.queue =
          fault === "clears_queue_on_grant"
            ? []
            : changed.queue.filter((entry) => entry.requestId !== grant.claim.requestId);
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
      const denials = fault === "ignores_denials" ? [] : (plan.denials ?? []);
      for (const disposition of [...denials, ...(plan.cancellations ?? [])]) {
        if (fault === (denials.includes(disposition) ? "clears_queue_on_denial" : "clears_queue_on_cancel"))
          changed.queue = [];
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
      const members = data.slots.filter((slot) => slot.leaseId === input.leaseId);
      const first = members[0];
      if (first === undefined) return err(choices.missingLease ?? "attempt_superseded");
      if (fault !== "ignores_run_fence" && !fenceMatches(data, input.expectedRunFence))
        return err("attempt_superseded");
      for (const slot of fault === "checks_one_member" ? [first] : members) {
        if (
          fault !== "ignores_renew_generation" &&
          (fault === "renews_older_generation"
            ? input.leaseGeneration > slot.leaseGeneration
            : slot.leaseGeneration !== input.leaseGeneration)
        )
          return err("attempt_superseded");
        if (
          slot.state !== "held_by_run" ||
          slot.expiresAt === undefined ||
          (fault === "renews_at_expiry" ? slot.expiresAt < now : slot.expiresAt <= now)
        )
          return err(choices.notRenewable ?? "attempt_superseded");
      }
      const expiresAt = input.newExpiresAt;
      const result = status({ ...first, expiresAt });
      data.slots = data.slots.map((slot) =>
        (fault === "renews_one_member" ? slot === first : slot.leaseId === input.leaseId)
          ? { ...slot, expiresAt }
          : slot,
      );
      if (fault === "forgets_heartbeat") data.heartbeats.clear();
      data.heartbeats.set(heartbeat, { digest: input.inputDigest, status: result });
      data.writes.receipts++;
      if (fault !== "loses_renew_audit") data.writes.facts++;
      data.writes.outbox++;
      return drop("renew", "after_commit") ? err("io") : ok(result);
    },
    async transitionLease(ctx, input) {
      if (drop("transition", "before_commit")) return err("io");
      const data = scoped(ctx, "leaks_transition");
      const slots = data.slots.filter(
        (slot) =>
          slot.leaseId === input.leaseId && (input.resourceId === undefined || input.resourceId === slot.resourceId),
      );
      if (slots.length === 0) return err(choices.missingLease ?? "attempt_superseded");
      if (
        slots.some(
          (slot) =>
            (fault !== "ignores_expected_state" && slot.state !== input.expectedState) ||
            (fault !== "ignores_generation" &&
              (fault === (input.expectedState === "resetting" ? "resets_older_generation" : "releases_older_generation")
                ? input.expectedGeneration > slot.leaseGeneration
                : slot.leaseGeneration !== input.expectedGeneration)) ||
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
      if (bump && fault !== "skips_next_generation_on_bump") {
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
      const slots = project(ctx).slots;
      if (!choices.grouped) return ok(slots.map((slot) => status(slot, [slot.resourceId])));
      const leases = new Map<string, LeaseSlot>();
      for (const slot of slots) {
        if (!leases.has(slot.leaseId) || slot.state === "release_pending") leases.set(slot.leaseId, slot);
      }
      return ok([...leases.values()].map((slot) => status(slot)));
    },
    async getRequestDisposition(ctx, id) {
      const found = [...project(ctx).requests.values()].find((entry) => entry.claim.requestId === id);
      return found === undefined ? err("not_found") : ok(found.disposition);
    },
    async scanSweepCandidates(ctx, opts) {
      const data = scoped(ctx, "leaks_sweep");
      const holds = data.slots.filter((slot) => slot.state === "held_for_verification");
      return ok({
        expiredRunLeases: data.slots.filter(
          (slot) => slot.state === "held_by_run" && slot.expiresAt !== undefined && slot.expiresAt <= opts.now,
        ),
        fencedRunLeases: data.slots.filter(
          (slot) => slot.state === "held_by_run" && !fenceMatches(data, slot.claim.runFence),
        ),
        pendingResets:
          fault === "omits_pending_resets" ? [] : data.slots.filter((slot) => slot.state === "release_pending"),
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
