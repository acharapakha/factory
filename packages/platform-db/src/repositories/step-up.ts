import { isDeepStrictEqual } from "node:util";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject } from "../directory.ts";
import { clock, lockOwner, saveOwner } from "../statements/step-up.ts";
import { principalKey } from "../transaction.ts";
import { repository } from "./activity.ts";

interface Pending {
  readonly approvalId: string;
  readonly aggregateDigest: string;
  readonly issuedAt: number;
  readonly issuedTick: number;
  readonly session?: string;
}
interface OwnerState {
  readonly pending: Map<string, Pending>;
  readonly usedSteps: Set<number>;
  readonly usedRecoveryHashes: Set<string>;
  failures: number;
  unlockTick: number;
  lastWall: number;
  lastTick: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function restore(raw: unknown): OwnerState {
  const pending = new Map<string, Pending>();
  if (raw === null)
    return {
      pending,
      usedSteps: new Set(),
      usedRecoveryHashes: new Set(),
      failures: 0,
      unlockTick: 0,
      lastWall: 0,
      lastTick: 0,
    };
  if (!record(raw)) throw new Error("Invalid owner state");
  const { usedSteps, usedRecoveryHashes, failures, unlockTick, lastWall, lastTick } = raw;
  if (
    !Array.isArray(usedSteps) ||
    !usedSteps.every(count) ||
    !Array.isArray(usedRecoveryHashes) ||
    !usedRecoveryHashes.every((v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v)) ||
    !count(failures) ||
    !count(unlockTick) ||
    !count(lastWall) ||
    !count(lastTick) ||
    !record(raw.pending)
  )
    throw new Error("Invalid owner state");
  for (const [id, p] of Object.entries(raw.pending)) {
    if (
      !record(p) ||
      typeof p.approvalId !== "string" ||
      typeof p.aggregateDigest !== "string" ||
      !count(p.issuedAt) ||
      !count(p.issuedTick) ||
      !(p.session === undefined || typeof p.session === "string")
    )
      throw new Error("Invalid pending challenge");
    pending.set(id, {
      approvalId: p.approvalId,
      aggregateDigest: p.aggregateDigest,
      issuedAt: p.issuedAt,
      issuedTick: p.issuedTick,
      ...(p.session !== undefined && { session: p.session }),
    });
  }
  return {
    pending,
    usedSteps: new Set(usedSteps),
    usedRecoveryHashes: new Set(usedRecoveryHashes),
    failures,
    unlockTick,
    lastWall,
    lastTick,
  };
}

// Bind all three options together. The connector samples both clocks synchronously in transact.
export function stepUpStore(ctx: ProjectContext) {
  const { actor, run } = repository(ctx);
  const owner = principalKey(actor);
  if (!owner || actor.kind !== "human" || ctx.projectId !== instanceProject) throw new Error("Invalid step-up owner");
  let sample: number | undefined;
  function now() {
    if (sample === undefined) throw new Error("Step-up clock outside transaction");
    return sample;
  }
  const store = {
    transact<T>(operation: (state: OwnerState) => T): Promise<T> {
      return run(async (tx) => {
        const [row] = await tx.query(lockOwner, owner);
        const [at] = await tx.query(clock);
        if (!record(row) || !count(row.mark) || !at || at < row.mark) throw new Error("Step-up clock unavailable");
        const state = restore(row.snapshot);
        const before = structuredClone(state);
        let value: T;
        sample = at;
        try {
          value = operation(state);
        } finally {
          sample = undefined;
        }
        const result = await value;
        // A call that changed nothing leaves no trace, so a check at a wrong time cannot lock the owner out.
        if (isDeepStrictEqual(before, state)) return result;
        const snapshot = JSON.stringify({
          ...state,
          pending: Object.fromEntries(state.pending),
          usedSteps: [...state.usedSteps],
          usedRecoveryHashes: [...state.usedRecoveryHashes],
        });
        if (!(await tx.query(saveOwner, owner, at, snapshot))[0]) throw new Error("Step-up state unavailable");
        return result;
      });
    },
  };
  /** The challenge that this login got for exactly this content and hasn't answered, and the time now. It can be expired. */
  async function waiting(approvalId: string, aggregateDigest: string, session: string) {
    return store.transact(({ pending }) => {
      for (const [challengeId, p] of pending)
        if (p.approvalId === approvalId && p.aggregateDigest === aggregateDigest && p.session === session)
          return { challengeId, issuedAt: p.issuedAt, at: now() };
      return undefined;
    });
  }
  return { store, now, monotonicNow: now, waiting };
}
