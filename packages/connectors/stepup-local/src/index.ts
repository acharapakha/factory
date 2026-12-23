import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { ChallengeId, StepUp, StepUpError, StepUpRef, StepUpResult } from "@acharapakha/factory-ports/step-up";

const TTL_MS = 5 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_FAILURES = 5;

interface Pending {
  readonly approvalId: string;
  readonly aggregateDigest: string;
  readonly issuedAt: number;
  readonly issuedTick: number;
  readonly session?: string;
}

interface OwnerState {
  readonly pending: Map<ChallengeId, Pending>;
  readonly usedSteps: Set<number>;
  readonly usedRecoveryHashes: Set<string>;
  failures: number;
  unlockTick: number;
  lastWall: number;
  lastTick: number;
}

/** Serialize every call for one owner. Commit even error results (a guess spent an attempt).
 * On exception or commit failure discard the snapshot. Retries start from fresh committed state. */
export interface StepUpStore {
  transact<T>(operation: (state: OwnerState) => T): Promise<T>;
}

/** Storage of one process, for tests and the check during setup. Queue the whole transaction, including the yield before commit. */
export function memoryStepUpStore(): StepUpStore {
  let state: OwnerState = {
    pending: new Map(),
    usedSteps: new Set(),
    usedRecoveryHashes: new Set(),
    failures: 0,
    unlockTick: 0,
    lastWall: 0,
    lastTick: 0,
  };
  let tail = Promise.resolve();
  return {
    transact(operation) {
      const result = tail.then(async () => {
        const draft = structuredClone(state);
        const value = await operation(draft);
        state = draft;
        return value;
      });
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
}

export interface LocalConfirmationOptions {
  readonly store: StepUpStore;
  /** Whole milliseconds since the epoch. */
  readonly now?: () => number;
  /** Monotonic milliseconds on a common time base for the lifetime of the owner store. */
  readonly monotonicNow?: () => number;
}

export interface LocalStepUpOptions extends LocalConfirmationOptions {
  readonly seed: Uint8Array;
  /** Lower-case SHA-256 digests of the owner's high-entropy recovery codes. */
  readonly recoveryHashes: readonly string[];
}

type Method = { method: "totp"; timeStep: number } | { method: "recovery" } | { method: "yes" };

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

function expired(pending: Pending, wall: number, tick: number) {
  return tick - pending.issuedTick >= TTL_MS || wall - pending.issuedAt >= TTL_MS;
}

export function localStepUp({ seed, recoveryHashes, ...rest }: LocalStepUpOptions): StepUp {
  if (!(seed instanceof Uint8Array) || seed.length < 16 || !Array.isArray(recoveryHashes))
    throw new RangeError("invalid step-up credentials");
  const key = Buffer.from(seed);
  const hashes = Array.from(recoveryHashes, (hash) => {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new RangeError("invalid step-up credentials");
    return Buffer.from(hash, "hex");
  });

  /** Called inside the transaction, only after the digest matches. */
  function consume(state: OwnerState, code: string, at: number): Method | undefined {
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
  return answering(rest, consume, true);
}

/**
 * The same challenges for an owner who wants no code: the answer is the word yes. There is nothing to guess, so a wrong
 * answer isn't counted, and a lock from wrong codes neither stops a yes nor ends with one.
 */
export function localConfirmation(options: LocalConfirmationOptions): StepUp {
  return answering(options, (_, answer) => (answer === "yes" ? { method: "yes" } : undefined), false);
}

function answering(
  {
    store,
    now = Date.now,
    monotonicNow = () => Number(process.hrtime.bigint() / 1_000_000n),
  }: LocalConfirmationOptions,
  consume: (state: OwnerState, answer: string, at: number) => Method | undefined,
  guessable: boolean,
): StepUp {
  async function run<T>(
    operation: (state: OwnerState, at: number, tick: number) => StepUpResult<T>,
  ): Promise<StepUpResult<T>> {
    try {
      return await store.transact((state) => {
        const at = now();
        const tick = monotonicNow();
        if (!isTime(at) || !isTime(at + LOCK_MS) || !isTime(tick) || !isTime(tick + LOCK_MS))
          return failure({ kind: "invalid_input" });
        if (
          !isTime(state.lastWall) ||
          !isTime(state.lastTick) ||
          tick < state.lastTick ||
          !isTime(state.unlockTick) ||
          state.unlockTick > tick + LOCK_MS ||
          !Number.isInteger(state.failures) ||
          state.failures < 0 ||
          state.failures > MAX_FAILURES ||
          (state.failures === MAX_FAILURES) !== state.unlockTick > 0
        )
          return failure({ kind: "unavailable" });
        return operation(state, at, tick);
      });
    } catch {
      return failure({ kind: "unavailable" });
    }
  }

  function update<T>(operation: (state: OwnerState, at: number, tick: number) => StepUpResult<T>) {
    return run<T>((state, at, tick) => {
      // Rebase immediately after invalidation. A single future reading must not block new challenges.
      if (at < state.lastWall) state.pending.clear();
      state.lastWall = at;
      state.lastTick = tick;
      if (state.unlockTick > 0 && tick >= state.unlockTick) {
        state.failures = 0;
        state.unlockTick = 0;
      }
      return operation(state, at, tick);
    });
  }

  return {
    capabilities: () => ({ port: "step-up", connector: "connector-stepup-local" }),
    async health() {
      const result = await run(() => ({ ok: true, value: undefined }));
      return result.ok ? { status: "ok" } : { status: "unavailable", reason: "step-up unavailable" };
    },
    challenge(approvalId, aggregateDigest, session) {
      return update<ChallengeId>((state, at, tick) => {
        if (!isText(approvalId) || !isText(aggregateDigest)) return failure({ kind: "invalid_input" });
        if (guessable && tick < state.unlockTick)
          return failure({ kind: "locked", lockedUntil: at + (state.unlockTick - tick), notifyOwner: false });
        for (const [id, pending] of state.pending) {
          const replaced = session !== undefined && pending.session === session && pending.approvalId === approvalId;
          if (replaced || expired(pending, at, tick)) state.pending.delete(id);
        }
        const id = randomUUID();
        state.pending.set(id, {
          approvalId,
          aggregateDigest,
          issuedAt: at,
          issuedTick: tick,
          ...(session !== undefined && { session }),
        });
        return { ok: true, value: id };
      });
    },
    verify(challengeId, code, expectedDigest) {
      return update<StepUpRef>((state, at, tick) => {
        const pending = state.pending.get(challengeId);
        if (!pending) return failure({ kind: "challenge_closed" });
        if (guessable && tick < state.unlockTick)
          return failure({ kind: "locked", lockedUntil: at + (state.unlockTick - tick), notifyOwner: false });
        const { approvalId, aggregateDigest, issuedAt } = pending;
        if (
          !isText(approvalId) ||
          !isText(aggregateDigest) ||
          !isTime(issuedAt) ||
          at < issuedAt ||
          !isTime(pending.issuedTick) ||
          tick < pending.issuedTick
        )
          return failure({ kind: "invalid_input" });
        if (expired(pending, at, tick)) {
          state.pending.delete(challengeId);
          return failure({ kind: "challenge_expired" });
        }

        const proof = expectedDigest === aggregateDigest ? consume(state, code, at) : undefined;
        if (proof) {
          if (guessable) state.failures = 0;
          state.pending.delete(challengeId);
          return { ok: true, value: { challengeId, approvalId, aggregateDigest, ...proof } };
        }

        if (!guessable) return failure({ kind: "invalid_input" });
        state.failures++;
        if (state.failures < MAX_FAILURES)
          return failure({ kind: "invalid_code", attemptsLeft: MAX_FAILURES - state.failures });
        state.pending.clear();
        state.unlockTick = tick + LOCK_MS;
        return failure({ kind: "locked", lockedUntil: at + LOCK_MS, notifyOwner: true });
      });
    },
  };
}
