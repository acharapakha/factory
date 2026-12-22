// Dev-only. Each case uses a fresh owner and goes through the port alone.
import assert from "node:assert/strict";
import { describe, test as nodeTest } from "node:test";
import { inspect } from "node:util";
import { credentialEncodings } from "../conformance/credential-encodings.ts";
import type { StepUp, StepUpError, StepUpResult } from "./index.ts";

const DIGEST = "sha256:approval-1";

function value<T>(result: StepUpResult<T>): T {
  if (!result.ok) assert.fail("expected success");
  return result.value;
}

function failure<T>(result: StepUpResult<T>): StepUpError {
  if (result.ok) assert.fail("expected a failure");
  return result.error;
}

/** Supply two distinct usable answers at 1111111109 seconds after the epoch and the fixture seed. */
export function stepUpConformance(
  label: string,
  create: (now: () => number) => Promise<StepUp>,
  credentials: { validCode: string; otherCode: string; seed: Uint8Array },
): void {
  describe(`step-up conformance: ${label}`, () => {
    const { validCode, otherCode, seed } = credentials;
    const secrets = [seed, Buffer.from(validCode), Buffer.from(otherCode)].flatMap(credentialEncodings).filter(Boolean);

    function check<T>(value: T): T {
      const text = [
        JSON.stringify(value),
        inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null }),
      ].join("\n");
      // A random UUID can contain a six-digit substring by chance.
      const rendered = text.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "");
      assert.ok(!secrets.some((secret) => rendered.includes(secret)), "step-up disclosed a credential");
      return value;
    }

    // Why: check every path, including errors and output during construction. Never echo a leaked value.
    function test(name: string, body: () => Promise<void>) {
      nodeTest(name, async (t) => {
        const output: string[] = [];
        const { stdout } = process;
        const report = stdout.write.bind(stdout);
        const record = (chunk: unknown) => {
          // A test file in a process of its own reports over this stream in V8 frames. Without them results get lost.
          if (chunk instanceof Uint8Array && chunk[0] === 0xff && chunk[1] === 0x0f) return report(chunk);
          output.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString() : String(chunk));
          return true;
        };
        t.mock.method(stdout, "write", record);
        t.mock.method(process.stderr, "write", record);
        await body();
        check(output.join(""));
      });
    }

    async function checked<T>(call: () => Promise<T>): Promise<T> {
      let result: T;
      try {
        result = await call();
      } catch (error) {
        check(error);
        assert.fail("step-up threw instead of returning a result");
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
    test("declares its port and connector and reports readiness", async () => {
      const port = await open(start);
      assert.equal(port.capabilities().port, "step-up");
      assert.match(port.capabilities().connector, /^[a-z][a-z0-9-]*$/);
      assert.deepEqual(await port.health(), { status: "ok" });
    });

    // Why: an absent binding must never become proof just because two empty fields match.
    test("refuses missing approval or digest and unknown challenges", async () => {
      const port = await open(start);
      assert.equal(failure(await port.challenge("", DIGEST)).kind, "invalid_input");
      assert.equal(failure(await port.challenge("ap-1", "")).kind, "invalid_input");
      assert.equal(failure(await port.verify("unknown", validCode, DIGEST)).kind, "challenge_closed");
    });

    // Why: the owner confirms the displayed content once. A changed digest spends an attempt but no code.
    test("binds proof to the issued approval and digest and closes the challenge", async () => {
      const port = await open(start);
      const id = await issue(port);
      assert.deepEqual(failure(await port.verify(id, validCode, "other")), { kind: "invalid_code", attemptsLeft: 4 });
      const proof = value(await port.verify(id, validCode, DIGEST));
      assert.equal(proof.challengeId, id);
      assert.equal(proof.approvalId, "ap-1");
      assert.equal(proof.aggregateDigest, DIGEST);
      assert.equal(failure(await port.verify(id, validCode, DIGEST)).kind, "challenge_closed");
    });

    // Why: two simultaneous approvals must not both spend the same answer.
    test("a race across challenges produces one proof and one failed attempt", async () => {
      const port = await open(start);
      const a = await issue(port);
      const b = value(await port.challenge("ap-2", DIGEST));
      assert.notEqual(a, b);
      const results = await Promise.all([a, b].map((id) => port.verify(id, validCode, DIGEST)));
      assert.equal(results.filter((result) => result.ok).length, 1);
      const loser = results.find((result) => !result.ok);
      assert.ok(loser);
      assert.deepEqual(loser.error, { kind: "invalid_code", attemptsLeft: 4 });
    });

    // Why: locking just one challenge lets concurrent guesses read the same remaining count.
    test("parallel guesses on distinct challenges exhaust one owner budget", async () => {
      const port = await open(start);
      const ids = [];
      for (let i = 0; i < 5; i++) ids.push(value(await port.challenge(`ap-${i}`, DIGEST)));
      assert.equal(new Set(ids).size, 5);
      const results = await Promise.all(ids.map((id) => port.verify(id, "", DIGEST)));
      const errors = results.map(failure);
      const lockedUntil = start() + 900_000;
      assert.deepEqual(
        errors.filter((error) => error.kind === "locked"),
        [{ kind: "locked", lockedUntil, notifyOwner: true }],
      );
      assert.deepEqual(
        errors.flatMap((error) => (error.kind === "invalid_code" ? [error.attemptsLeft] : [])).sort(),
        [1, 2, 3, 4],
      );
      assert.deepEqual(failure(await port.challenge("next", DIGEST)), {
        kind: "locked",
        lockedUntil,
        notifyOwner: false,
      });
    });

    // Why: issue may serialize before the lock (then be closed) or after it (then be refused).
    test("no challenge survives issue racing the fifth failure", async () => {
      const port = await open(start);
      const id = await issue(port);
      for (let i = 0; i < 4; i++) failure(await port.verify(id, "", DIGEST));
      const [last, issued] = await Promise.all([port.verify(id, "", DIGEST), port.challenge("next", DIGEST)]);
      const lockedUntil = start() + 900_000;
      assert.deepEqual(failure(last), { kind: "locked", lockedUntil, notifyOwner: true });
      const blocked = { kind: "locked", lockedUntil, notifyOwner: false };
      if (issued.ok)
        assert.deepEqual(failure(await port.verify(issued.value, validCode, DIGEST)), { kind: "challenge_closed" });
      else assert.deepEqual(issued.error, blocked);
      assert.deepEqual(failure(await port.challenge("later", DIGEST)), blocked);
    });

    // Why: a unique constraint on credentials alone allows two different answers to prove one approval.
    test("two valid answers race for one challenge and only the winner is spent", async () => {
      const port = await open(start);
      const id = await issue(port);
      assert.notEqual(validCode, otherCode);
      const [first, second] = await Promise.all([
        port.verify(id, validCode, DIGEST),
        port.verify(id, otherCode, DIGEST),
      ]);
      assert.equal(value(first.ok ? first : second).challengeId, id);
      assert.deepEqual(failure(first.ok ? second : first), { kind: "challenge_closed" });
      value(await port.verify(await issue(port), first.ok ? otherCode : validCode, DIGEST));
    });

    // Why: a readiness probe must not consume a challenge, spend a guess or forgive a failure.
    test("health preserves open challenges and remaining attempts", async () => {
      const port = await open(start);
      const id = await issue(port);
      failure(await port.verify(id, "", DIGEST));
      assert.equal((await port.health()).status, "ok");
      assert.deepEqual(failure(await port.verify(id, "", DIGEST)), { kind: "invalid_code", attemptsLeft: 3 });
    });

    // Why: the expiry must hold even when the timer that closes the challenge has not run.
    test("rejects a valid answer exactly five minutes after issue", async () => {
      let now = start() - 300_000;
      const port = await open(() => now);
      const id = await issue(port);
      now += 300_000;
      assert.equal(failure(await port.verify(id, validCode, DIGEST)).kind, "challenge_expired");
    });

    // Why: replacing a challenge must not buy another four guesses.
    test("locks on a fresh challenge after four wrong answers", async () => {
      const port = await open(start);
      const id = await issue(port);
      for (let i = 0; i < 4; i++) failure(await port.verify(id, "", DIGEST));
      assert.deepEqual(failure(await port.verify(await issue(port), "", DIGEST)), {
        kind: "locked",
        lockedUntil: start() + 900_000,
        notifyOwner: true,
      });
    });

    // Why: simultaneous approvals share the owner's remaining attempts, including digest mismatches.
    test("locks across open challenges for different approvals", async () => {
      const port = await open(start);
      const a = await issue(port);
      const b = value(await port.challenge("ap-2", DIGEST));
      assert.deepEqual(failure(await port.verify(a, validCode, "changed")), { kind: "invalid_code", attemptsLeft: 4 });
      for (const [id, attemptsLeft] of [
        [b, 3],
        [a, 2],
        [b, 1],
      ] as const) {
        assert.deepEqual(failure(await port.verify(id, "", DIGEST)), { kind: "invalid_code", attemptsLeft });
      }
      assert.equal(failure(await port.verify(a, "", DIGEST)).kind, "locked");
    });

    // Why: success breaks the streak even for a challenge that already had failures.
    test("success resets the owner's attempts", async () => {
      const port = await open(start);
      const id = await issue(port);
      failure(await port.verify(id, "", DIGEST));
      value(await port.verify(await issue(port), validCode, DIGEST));
      assert.deepEqual(failure(await port.verify(id, "", DIGEST)), { kind: "invalid_code", attemptsLeft: 4 });
    });

    // Why: opening a challenge retires expired entries even if nobody tried to verify them.
    test("opening a challenge closes expired challenges", async () => {
      let now = start();
      const port = await open(() => now);
      const expired = await issue(port);
      now += 300_000;
      await issue(port);
      assert.equal(failure(await port.verify(expired, "", DIGEST)).kind, "challenge_closed");
    });

    // Why: the fifth failure signals one notice. Neither a fresh request nor a pending one can bypass the lock.
    test("locks for fifteen minutes from the fifth failure and keeps the challenge closed", async () => {
      let now = start();
      const port = await open(() => now);
      const id = await issue(port);
      const pending = await issue(port);
      now += 1000;
      for (let left = 4; left > 0; left--) {
        assert.deepEqual(failure(await port.verify(id, "", DIGEST)), { kind: "invalid_code", attemptsLeft: left });
      }
      const lockedUntil = now + 900_000;
      const race = await Promise.all([port.verify(id, "", DIGEST), port.verify(id, "", DIGEST)]);
      assert.deepEqual(
        race.map(failure).sort((a, b) => a.kind.localeCompare(b.kind)),
        [{ kind: "challenge_closed" }, { kind: "locked", lockedUntil, notifyOwner: true }],
      );
      const blocked = { kind: "locked", lockedUntil, notifyOwner: false };
      assert.deepEqual(failure(await port.verify(pending, validCode, DIGEST)).kind, "challenge_closed");
      // A readiness probe during a transient clock spike must leave the lock intact.
      now = lockedUntil;
      assert.equal((await port.health()).status, "ok");
      now = lockedUntil - 1;
      assert.deepEqual(failure(await port.challenge("ap-2", DIGEST)), blocked);
      now++;
      const fresh = await issue(port);
      assert.deepEqual(failure(await port.verify(fresh, "", DIGEST)), { kind: "invalid_code", attemptsLeft: 4 });
      assert.equal(failure(await port.verify(pending, validCode, DIGEST)).kind, "challenge_closed");
      assert.equal(failure(await port.verify(id, validCode, DIGEST)).kind, "challenge_closed");
    });
  });
}
