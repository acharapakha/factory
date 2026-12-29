// Dev-only. Each case uses a fresh owner and goes through the port alone.
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { inspect } from "node:util";
import { credentialEncodings } from "../conformance/credential-encodings.ts";
import type { StepUp, StepUpError, StepUpResult } from "./index.ts";

const DIGEST = "sha256:approval-1";

function value<T>(result: StepUpResult<T>): T {
  if (!result.ok) expect.unreachable("expected success");
  return result.value;
}

function failure<T>(result: StepUpResult<T>): StepUpError {
  if (result.ok) expect.unreachable("expected a failure");
  return result.error;
}

/** Supply two distinct usable answers at 1111111109 seconds after the epoch and the fixture seed. */
export function stepUpConformance(
  label: string,
  create: (now: () => number) => Promise<StepUp>,
  credentials: { validCode: string; otherCode: string; seed: Uint8Array },
): void {
  describe(`step-up conformance: ${label}`, () => {
    const { cases, captureOutput } = buildCases(create, credentials);
    let finishCapture: (() => void) | undefined;
    beforeEach(() => {
      finishCapture = captureOutput();
    });
    afterEach(() => {
      finishCapture?.();
      finishCapture = undefined;
    });
    for (const { name, run } of cases) it(name, run);
  });
}

export function stepUpCases(
  create: (now: () => number) => Promise<StepUp>,
  credentials: { validCode: string; otherCode: string; seed: Uint8Array },
) {
  const { cases, captureOutput } = buildCases(create, credentials);
  return cases.map(({ name, run }) => ({
    name,
    async run() {
      const finishCapture = captureOutput();
      try {
        await run();
      } finally {
        finishCapture();
      }
    },
  }));
}

function buildCases(
  create: (now: () => number) => Promise<StepUp>,
  credentials: { validCode: string; otherCode: string; seed: Uint8Array },
) {
  const cases: { name: string; run: () => Promise<void> }[] = [];
  const { validCode, otherCode, seed } = credentials;
  const secrets = [seed, Buffer.from(validCode), Buffer.from(otherCode)].flatMap(credentialEncodings).filter(Boolean);

  function check<T>(value: T): T {
    const text = [
      JSON.stringify(value),
      inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null }),
    ].join("\n");
    // A random UUID can contain a six-digit substring by chance.
    const rendered = text.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "");
    if (secrets.some((secret) => rendered.includes(secret))) expect.unreachable("step-up disclosed a credential");
    return value;
  }

  // Why: check every path, including errors and output during construction. Never echo a leaked value.
  function captureOutput(): () => void {
    const output: string[] = [];
    const record = (chunk: unknown) => {
      output.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString() : String(chunk));
      return true;
    };
    const stdout = spyOn(process.stdout, "write").mockImplementation(record);
    const stderr = spyOn(process.stderr, "write").mockImplementation(record);
    return () => {
      stdout.mockRestore();
      stderr.mockRestore();
      check(output.join(""));
    };
  }

  function add(name: string, run: () => Promise<void>): void {
    cases.push({ name, run });
  }

  async function checked<T>(call: () => Promise<T>): Promise<T> {
    let result: T;
    try {
      result = await call();
    } catch (error) {
      check(error);
      expect.unreachable("step-up threw instead of returning a result");
    }
    return check(result);
  }

  async function open(now: () => number): Promise<StepUp> {
    const port = await checked(() => create(now));
    return {
      capabilities: () => check(port.capabilities()),
      health: () => checked(() => port.health()),
      challenge: (...args) => checked(() => port.challenge(...args)),
      verify: (...args) => checked(() => port.verify(...args)),
    };
  }

  const start = () => 1_111_111_109_000;
  const issue = async (port: StepUp) => value(await port.challenge("ap-1", DIGEST));

  // Why: a registry needs to identify a working connector before offering a challenge.
  add("declares its port and connector and reports readiness", async () => {
    const port = await open(start);
    if (port.capabilities().port !== "step-up") expect.unreachable();
    expect(port.capabilities().connector).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(await port.health()).toStrictEqual({ status: "ok" });
  });

  // Why: an absent binding must never become proof just because two empty fields match.
  add("refuses missing approval or digest and unknown challenges", async () => {
    const port = await open(start);
    if (failure(await port.challenge("", DIGEST)).kind !== "invalid_input") expect.unreachable();
    if (failure(await port.challenge("ap-1", "")).kind !== "invalid_input") expect.unreachable();
    if (failure(await port.verify("unknown", validCode, DIGEST)).kind !== "challenge_closed") expect.unreachable();
  });

  // Why: the owner confirms the displayed content once. A changed digest spends an attempt but no code.
  add("binds proof to the issued approval and digest and closes the challenge", async () => {
    const port = await open(start);
    const id = await issue(port);
    expect(failure(await port.verify(id, validCode, "other"))).toStrictEqual({
      kind: "invalid_code",
      attemptsLeft: 4,
    });
    const proof = value(await port.verify(id, validCode, DIGEST));
    if (proof.challengeId !== id) expect.unreachable();
    if (proof.approvalId !== "ap-1") expect.unreachable();
    if (proof.aggregateDigest !== DIGEST) expect.unreachable();
    if (failure(await port.verify(id, validCode, DIGEST)).kind !== "challenge_closed") expect.unreachable();
  });

  // Why: two simultaneous approvals must not both spend the same answer.
  add("a race across challenges produces one proof and one failed attempt", async () => {
    const port = await open(start);
    const a = await issue(port);
    const b = value(await port.challenge("ap-2", DIGEST));
    expect(a).not.toBe(b);
    const results = await Promise.all([a, b].map((id) => port.verify(id, validCode, DIGEST)));
    if (results.filter((result) => result.ok).length !== 1) expect.unreachable();
    const loser = results.find((result) => !result.ok);
    if (!loser) expect.unreachable();
    expect(loser.error).toStrictEqual({ kind: "invalid_code", attemptsLeft: 4 });
  });

  // Why: locking just one challenge lets concurrent guesses read the same remaining count.
  add("parallel guesses on distinct challenges exhaust one owner budget", async () => {
    const port = await open(start);
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(value(await port.challenge(`ap-${i}`, DIGEST)));
    if (new Set(ids).size !== 5) expect.unreachable();
    const results = await Promise.all(ids.map((id) => port.verify(id, "", DIGEST)));
    const errors = results.map(failure);
    const lockedUntil = start() + 900_000;
    expect(errors.filter((error) => error.kind === "locked")).toStrictEqual([
      { kind: "locked", lockedUntil, notifyOwner: true },
    ]);
    expect(errors.flatMap((error) => (error.kind === "invalid_code" ? [error.attemptsLeft] : [])).sort()).toStrictEqual(
      [1, 2, 3, 4],
    );
    expect(failure(await port.challenge("next", DIGEST))).toStrictEqual({
      kind: "locked",
      lockedUntil,
      notifyOwner: false,
    });
  });

  // Why: issue may serialize before the lock (then be closed) or after it (then be refused).
  add("no challenge survives issue racing the fifth failure", async () => {
    const port = await open(start);
    const id = await issue(port);
    for (let i = 0; i < 4; i++) failure(await port.verify(id, "", DIGEST));
    const [last, issued] = await Promise.all([port.verify(id, "", DIGEST), port.challenge("next", DIGEST)]);
    const lockedUntil = start() + 900_000;
    expect(failure(last)).toStrictEqual({ kind: "locked", lockedUntil, notifyOwner: true });
    const blocked = { kind: "locked", lockedUntil, notifyOwner: false };
    if (issued.ok)
      expect(failure(await port.verify(issued.value, validCode, DIGEST))).toStrictEqual({ kind: "challenge_closed" });
    else expect<unknown>(issued.error).toStrictEqual(blocked);
    expect<unknown>(failure(await port.challenge("later", DIGEST))).toStrictEqual(blocked);
  });

  // Why: a unique constraint on credentials alone allows two different answers to prove one approval.
  add("two valid answers race for one challenge and only the winner is spent", async () => {
    const port = await open(start);
    const id = await issue(port);
    expect(validCode).not.toBe(otherCode);
    const [first, second] = await Promise.all([port.verify(id, validCode, DIGEST), port.verify(id, otherCode, DIGEST)]);
    if (value(first.ok ? first : second).challengeId !== id) expect.unreachable();
    expect(failure(first.ok ? second : first)).toStrictEqual({ kind: "challenge_closed" });
    value(await port.verify(await issue(port), first.ok ? otherCode : validCode, DIGEST));
  });

  // Why: a readiness probe must not consume a challenge, spend a guess or forgive a failure.
  add("health preserves open challenges and remaining attempts", async () => {
    const port = await open(start);
    const id = await issue(port);
    failure(await port.verify(id, "", DIGEST));
    if ((await port.health()).status !== "ok") expect.unreachable();
    expect(failure(await port.verify(id, "", DIGEST))).toStrictEqual({ kind: "invalid_code", attemptsLeft: 3 });
  });

  // Why: the expiry must hold even when the timer that closes the challenge has not run.
  add("rejects a valid answer exactly five minutes after issue", async () => {
    let now = start() - 300_000;
    const port = await open(() => now);
    const id = await issue(port);
    now += 300_000;
    if (failure(await port.verify(id, validCode, DIGEST)).kind !== "challenge_expired") expect.unreachable();
  });

  // Why: replacing a challenge must not buy another four guesses.
  add("locks on a fresh challenge after four wrong answers", async () => {
    const port = await open(start);
    const id = await issue(port);
    for (let i = 0; i < 4; i++) failure(await port.verify(id, "", DIGEST));
    expect(failure(await port.verify(await issue(port), "", DIGEST))).toStrictEqual({
      kind: "locked",
      lockedUntil: start() + 900_000,
      notifyOwner: true,
    });
  });

  // Why: simultaneous approvals share the owner's remaining attempts, including digest mismatches.
  add("locks across open challenges for different approvals", async () => {
    const port = await open(start);
    const a = await issue(port);
    const b = value(await port.challenge("ap-2", DIGEST));
    expect(failure(await port.verify(a, validCode, "changed"))).toStrictEqual({
      kind: "invalid_code",
      attemptsLeft: 4,
    });
    for (const [id, attemptsLeft] of [
      [b, 3],
      [a, 2],
      [b, 1],
    ] as const) {
      expect(failure(await port.verify(id, "", DIGEST))).toStrictEqual({ kind: "invalid_code", attemptsLeft });
    }
    if (failure(await port.verify(a, "", DIGEST)).kind !== "locked") expect.unreachable();
  });

  // Why: success breaks the streak even for a challenge that already had failures.
  add("success resets the owner's attempts", async () => {
    const port = await open(start);
    const id = await issue(port);
    failure(await port.verify(id, "", DIGEST));
    value(await port.verify(await issue(port), validCode, DIGEST));
    expect(failure(await port.verify(id, "", DIGEST))).toStrictEqual({ kind: "invalid_code", attemptsLeft: 4 });
  });

  // Why: opening a challenge retires expired entries even if nobody tried to verify them.
  add("opening a challenge closes expired challenges", async () => {
    let now = start();
    const port = await open(() => now);
    const expired = await issue(port);
    now += 300_000;
    await issue(port);
    if (failure(await port.verify(expired, "", DIGEST)).kind !== "challenge_closed") expect.unreachable();
  });

  // Why: the fifth failure signals one notice. Neither a fresh request nor a pending one can bypass the lock.
  add("locks for fifteen minutes from the fifth failure and keeps the challenge closed", async () => {
    let now = start();
    const port = await open(() => now);
    const id = await issue(port);
    const pending = await issue(port);
    now += 1000;
    for (let left = 4; left > 0; left--) {
      expect(failure(await port.verify(id, "", DIGEST))).toStrictEqual({ kind: "invalid_code", attemptsLeft: left });
    }
    const lockedUntil = now + 900_000;
    const race = await Promise.all([port.verify(id, "", DIGEST), port.verify(id, "", DIGEST)]);
    expect(race.map(failure).sort((a, b) => a.kind.localeCompare(b.kind))).toStrictEqual([
      { kind: "challenge_closed" },
      { kind: "locked", lockedUntil, notifyOwner: true },
    ]);
    const blocked = { kind: "locked", lockedUntil, notifyOwner: false };
    expect(failure(await port.verify(pending, validCode, DIGEST)).kind).toStrictEqual("challenge_closed");
    // A readiness probe during a transient clock spike must leave the lock intact.
    now = lockedUntil;
    if ((await port.health()).status !== "ok") expect.unreachable();
    now = lockedUntil - 1;
    expect<unknown>(failure(await port.challenge("ap-2", DIGEST))).toStrictEqual(blocked);
    now++;
    const fresh = await issue(port);
    expect(failure(await port.verify(fresh, "", DIGEST))).toStrictEqual({ kind: "invalid_code", attemptsLeft: 4 });
    if (failure(await port.verify(pending, validCode, DIGEST)).kind !== "challenge_closed") expect.unreachable();
    if (failure(await port.verify(id, validCode, DIGEST)).kind !== "challenge_closed") expect.unreachable();
  });
  return { cases, captureOutput };
}
