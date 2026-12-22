import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { ChallengeId, StepUp, StepUpError, StepUpRef, StepUpResult } from "@acharapakha/factory-ports/step-up";

const TTL_MS = 5 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_FAILURES = 5;

interface Pending {
  readonly approvalId: string;
  readonly aggregateDigest: string;
  readonly issuedAt: number;
}

interface OwnerState {
  readonly pending: Map<ChallengeId, Pending>;
  readonly usedSteps: Set<number>;
  readonly usedRecoveryHashes: Set<string>;
  failures: number;
  lockedUntil: number;
}

/** One owner. Serialize calls and commit all changes together before returning the result. */
export interface StepUpStore {
  transact<T>(operation: (state: OwnerState) => T): Promise<T>;
}

/** Test storage. The callback runs synchronously, with no yield between lookup and consumption. */
export function memoryStepUpStore(): StepUpStore {
  const state: OwnerState = {
    pending: new Map(),
    usedSteps: new Set(),
    usedRecoveryHashes: new Set(),
    failures: 0,
    lockedUntil: 0,
  };
  return {
    async transact(operation) {
      return operation(state);
    },
  };
}

export interface LocalStepUpOptions {
  readonly seed: Uint8Array;
  /** Lower-case SHA-256 digests of the owner's high-entropy recovery codes. */
  readonly recoveryHashes: readonly string[];
  readonly store: StepUpStore;
  /** Whole milliseconds since the epoch. */
  readonly now?: () => number;
}

const failure = (error: StepUpError): StepUpResult<never> => ({ ok: false, error });
const isText = (text: string) => typeof text === "string" && text.trim().length > 0;
const isTime = (time: number) => Number.isSafeInteger(time) && time >= 0;

/** RFC 6238, using dynamic truncation and the six-digit SHA-1 profile. Check the entire window. */
function matchedStep(seed: Uint8Array, code: string, now: number): number | undefined {
  const current = Math.floor(now / 30_000);
  const answer = Buffer.from(code);
  const counter = Buffer.alloc(8);
  let match: number | undefined;
  for (let step = Math.max(0, current - 1); step <= current + 1; step++) {
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac("sha1", seed).update(counter).digest();
    const offset = mac.readUInt8(19) & 15;
    const digits = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
    if (timingSafeEqual(answer, Buffer.from(String(digits).padStart(6, "0")))) {
      if (match !== undefined) return undefined;
      match = step;
    }
  }
  return match;
}

export function localStepUp({ seed, recoveryHashes, store, now = Date.now }: LocalStepUpOptions): StepUp {
  if (!(seed instanceof Uint8Array) || seed.length < 16 || !Array.isArray(recoveryHashes))
    throw new RangeError("invalid step-up credentials");
  const key = Buffer.from(seed);
  const hashes = Array.from(recoveryHashes, (hash) => {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new RangeError("invalid step-up credentials");
    return Buffer.from(hash, "hex");
  });

  /** Called inside the transaction, only after the digest matches. */
  function consume(
    state: OwnerState,
    code: string,
    at: number,
  ): { method: "totp"; timeStep: number } | { method: "recovery" } | undefined {
    if (!isText(code)) return undefined;
    if (/^[0-9]{6}$/.test(code)) {
      const timeStep = matchedStep(key, code, at);
      if (timeStep === undefined || state.usedSteps.has(timeStep)) return undefined;
      state.usedSteps.add(timeStep);
      return { method: "totp", timeStep };
    }
    const digest = createHash("sha256").update(code).digest();
    const hex = digest.toString("hex");
    if (!hashes.some((hash) => timingSafeEqual(hash, digest)) || state.usedRecoveryHashes.has(hex)) return undefined;
    state.usedRecoveryHashes.add(hex);
    return { method: "recovery" };
  }

  async function run<T>(operation: (state: OwnerState, at: number) => StepUpResult<T>): Promise<StepUpResult<T>> {
    try {
      return await store.transact((state) => {
        const at = now();
        if (!isTime(at) || !isTime(at + LOCK_MS) || !isTime(state.lockedUntil))
          return failure({ kind: "invalid_input" });
        if (
          !Number.isInteger(state.failures) ||
          state.failures < 0 ||
          state.failures > MAX_FAILURES ||
          (state.failures === MAX_FAILURES) !== state.lockedUntil > 0
        )
          return failure({ kind: "unavailable" });
        if (state.lockedUntil > 0 && at >= state.lockedUntil) {
          state.failures = 0;
          state.lockedUntil = 0;
        }
        return operation(state, at);
      });
    } catch {
      return failure({ kind: "unavailable" });
    }
  }

  return {
    capabilities: () => ({ port: "step-up", connector: "connector-stepup-local" }),
    async health() {
      const result = await run(() => ({ ok: true, value: undefined }));
      return result.ok ? { status: "ok" } : { status: "unavailable", reason: "step-up unavailable" };
    },
    challenge(approvalId, aggregateDigest) {
      return run<ChallengeId>((state, at) => {
        if (!isText(approvalId) || !isText(aggregateDigest)) return failure({ kind: "invalid_input" });
        if (at < state.lockedUntil)
          return failure({ kind: "locked", lockedUntil: state.lockedUntil, notifyOwner: false });
        for (const [id, pending] of state.pending) {
          if (at - pending.issuedAt >= TTL_MS) state.pending.delete(id);
        }
        const id = randomUUID();
        state.pending.set(id, { approvalId, aggregateDigest, issuedAt: at });
        return { ok: true, value: id };
      });
    },
    verify(challengeId, code, expectedDigest) {
      return run<StepUpRef>((state, at) => {
        const pending = state.pending.get(challengeId);
        if (!pending) return failure({ kind: "challenge_closed" });
        if (at < state.lockedUntil)
          return failure({ kind: "locked", lockedUntil: state.lockedUntil, notifyOwner: false });
        const { approvalId, aggregateDigest, issuedAt } = pending;
        if (!isText(approvalId) || !isText(aggregateDigest) || !isTime(issuedAt) || at < issuedAt)
          return failure({ kind: "invalid_input" });
        if (at - issuedAt >= TTL_MS) {
          state.pending.delete(challengeId);
          return failure({ kind: "challenge_expired" });
        }

        const proof = expectedDigest === aggregateDigest ? consume(state, code, at) : undefined;
        if (proof) {
          state.failures = 0;
          state.pending.delete(challengeId);
          return { ok: true, value: { challengeId, approvalId, aggregateDigest, ...proof } };
        }

        state.failures++;
        if (state.failures < MAX_FAILURES)
          return failure({ kind: "invalid_code", attemptsLeft: MAX_FAILURES - state.failures });
        state.pending.clear();
        state.lockedUntil = at + LOCK_MS;
        return failure({ kind: "locked", lockedUntil: state.lockedUntil, notifyOwner: true });
      });
    },
  };
}
