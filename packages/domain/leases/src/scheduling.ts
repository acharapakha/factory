import { type Id, validateId } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export interface LeasePolicy {
  readonly agingIntervalMs: number;
  readonly agingBoost: number;
  readonly headOfLineReserveMs: number;
}

export const DEFAULT_LEASE_POLICY: Readonly<LeasePolicy> = Object.freeze({
  agingIntervalMs: 60_000,
  agingBoost: 10,
  headOfLineReserveMs: 300_000,
});

export interface LeaseWaiter {
  readonly requestId: Id;
  readonly resourceIds: readonly Id[];
  readonly priority: number;
  readonly enqueuedAt: number;
  readonly queueSeq: number;
}

export interface GrantSnapshot {
  readonly waiters: readonly LeaseWaiter[];
  readonly freeSlots: ReadonlyMap<Id, number>;
}

export function acquisitionOrder(resourceIds: readonly Id[]): Result<readonly Id[], "invalid_request"> {
  if (!Array.isArray(resourceIds) || resourceIds.length === 0) return err("invalid_request");
  const ids = new Set<Id>();
  for (const id of resourceIds) {
    if (!validateId(id) || ids.has(id)) return err("invalid_request");
    ids.add(id);
  }
  return ok([...ids].sort());
}

function count(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Select whole bundles from a locked snapshot of eligible waiters. */
export function selectNextGrant(
  snapshot: GrantSnapshot,
  now: number,
  config: LeasePolicy = DEFAULT_LEASE_POLICY,
): Result<readonly LeaseWaiter[], "invalid_request"> {
  if (
    !count(now) ||
    !count(config.agingIntervalMs) ||
    config.agingIntervalMs === 0 ||
    !count(config.agingBoost) ||
    config.agingBoost === 0 ||
    !count(config.headOfLineReserveMs)
  )
    return err("invalid_request");

  const free = new Map(snapshot.freeSlots);
  for (const [resourceId, slots] of free) {
    if (!validateId(resourceId) || !count(slots)) return err("invalid_request");
  }
  const seen = new Set<Id>();
  const ordered = [];
  for (const waiter of snapshot.waiters) {
    const resources = acquisitionOrder(waiter.resourceIds);
    if (
      !resources.ok ||
      !resources.value.every((id) => free.has(id)) ||
      !validateId(waiter.requestId) ||
      seen.has(waiter.requestId) ||
      !count(waiter.priority) ||
      waiter.priority > 1000 ||
      !count(waiter.enqueuedAt) ||
      !count(waiter.queueSeq)
    )
      return err("invalid_request");
    seen.add(waiter.requestId);
    const age = Math.max(0, now - waiter.enqueuedAt);
    const score = Math.min(1000, waiter.priority + Math.floor(age / config.agingIntervalMs) * config.agingBoost);
    ordered.push({ waiter, age, resources: resources.value, score });
  }

  ordered.sort(
    (a, b) => b.score - a.score || a.waiter.enqueuedAt - b.waiter.enqueuedAt || a.waiter.queueSeq - b.waiter.queueSeq,
  );
  const grants: LeaseWaiter[] = [];
  const reserved = new Set<Id>();
  for (const { waiter, resources, age } of ordered) {
    if (resources.every((id) => (free.get(id) ?? 0) > 0 && !reserved.has(id))) {
      grants.push(waiter);
      for (const id of resources) free.set(id, (free.get(id) ?? 0) - 1);
    } else if (age >= config.headOfLineReserveMs) {
      for (const id of resources) reserved.add(id);
    }
  }
  return ok(grants);
}
