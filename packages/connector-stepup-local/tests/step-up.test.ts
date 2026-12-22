// Through the package entry only. The seed and answers are public RFC 6238 test data.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { inspect } from "node:util";
import { localStepUp, memoryStepUpStore } from "@acharapakha/factory-connector-stepup-local";
import type { StepUp, StepUpResult } from "@acharapakha/factory-ports/step-up";
import { stepUpConformance } from "@acharapakha/factory-ports/step-up/conformance";

const seed = Buffer.from("12345678901234567890");
const digest = "sha256:approval-1";
const recovery = "fixture-recovery-one";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const recoveryHashes = [hash(recovery), hash("fixture-recovery-two")];
const options = () => ({ seed, recoveryHashes, store: memoryStepUpStore(), now: () => 59_000 });

stepUpConformance("connector-stepup-local", async (now) => localStepUp({ ...options(), now }), "081804");

function value<T>(result: StepUpResult<T>): T {
  if (!result.ok) assert.fail("expected success");
  return result.value;
}

const issue = async (port: StepUp) => value(await port.challenge("ap-1", digest));

// Why: published SHA-1 vectors cover truncation, leading zeroes and times past the 32-bit range.
// The local profile uses the last six digits of each eight-digit RFC 6238 answer.
test("verifies all six RFC 6238 SHA-1 vectors", async () => {
  for (const [seconds, answer] of [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ] as const) {
    const port = localStepUp({ ...options(), now: () => seconds * 1000 });
    const proof = value(await port.verify(await issue(port), answer.slice(-6), digest));
    assert.equal(proof.method, "totp");
    assert.equal(proof.timeStep, Math.floor(seconds / 30));
  }
});

// Why: drift is bounded on both sides, including the first step where a negative counter is impossible.
test("accepts exactly the previous, current and next 30-second steps", async () => {
  for (const [now, accepted] of [
    [0, true],
    [29_999, true],
    [60_000, true],
    [89_999, true],
    [90_000, false],
  ] as const) {
    const port = localStepUp({ ...options(), now: () => now });
    assert.equal((await port.verify(await issue(port), "287082", digest)).ok, accepted);
  }
  const port = localStepUp({ ...options(), now: () => 1_111_111_049_999 });
  assert.equal((await port.verify(await issue(port), "081804", digest)).ok, false);
});

// Why: remembering the host's current step instead of the matched step would allow reuse after clock drift.
test("a second connector sharing the store rejects a previously accepted future step", async () => {
  const config = options();
  const first = localStepUp({ ...config, now: () => 29_999 });
  value(await first.verify(await issue(first), "287082", digest));
  const next = localStepUp(config);
  const id = await issue(next);
  assert.equal((await next.verify(id, "287082", digest)).ok, false);
  value(await next.verify(id, "755224", digest));
});

// Why: numeric coercion, trimming or partial parsing would turn malformed answers into valid ones.
test("accepts only six ASCII digits as a TOTP", async () => {
  const port = localStepUp(options());
  const id = await issue(port);
  for (const answer of [" 287082", "287082\n", "94287082", "28708"]) {
    assert.equal((await port.verify(id, answer, digest)).ok, false);
  }
  value(await port.verify(id, "287082", digest));
});

// Why: recovery is bound to the same approval, consumed once across callers and independent of the TOTP window.
test("only a matching recovery hash can be spent and only once", async () => {
  const config = options();
  const port = localStepUp(config);
  const other = localStepUp(config);
  const id = await issue(port);
  assert.equal((await port.verify(id, recovery, "changed")).ok, false);
  assert.equal((await port.verify(id, hash(recovery), digest)).ok, false);
  const second = await issue(other);
  const results = await Promise.all([port.verify(id, recovery, digest), other.verify(second, recovery, digest)]);
  assert.equal(results.filter((result) => result.ok && result.value.method === "recovery").length, 1);
  assert.equal(results.filter((result) => !result.ok && result.error.kind === "invalid_code").length, 1);
  // The replay in the other binding spent the first attempt after success.
  assert.deepEqual(await port.verify(await issue(port), recovery, digest), {
    ok: false,
    error: { kind: "invalid_code", attemptsLeft: 3 },
  });
  value(await port.verify(await issue(port), "fixture-recovery-two", digest));
  value(await port.verify(await issue(port), "287082", digest));
});

// Why: an absent seed or unreadable hashes must never leave a partially working verifier.
test("rejects malformed credentials without disclosing them", () => {
  for (const invalid of [
    { seed: new Uint8Array() },
    { recoveryHashes: [recovery] },
    { recoveryHashes: new Array<string>(1) },
  ]) {
    assert.throws(() => localStepUp({ ...options(), ...invalid }), {
      name: "RangeError",
      message: "invalid step-up credentials",
    });
  }
});

// Why: an unreadable clock or a backwards jump must not extend a challenge or charge an attempt.
test("fails closed on invalid times and a clock before issue", async () => {
  let now = 59_000;
  const port = localStepUp({ ...options(), now: () => now });
  const id = await issue(port);
  for (now of [Number.NaN, -1, 59_000.1, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(await port.challenge("ap-1", digest), { ok: false, error: { kind: "invalid_input" } });
  }
  now = 58_999;
  assert.deepEqual(await port.verify(id, recovery, digest), { ok: false, error: { kind: "invalid_input" } });
  now = 59_000;
  value(await port.verify(id, recovery, digest));
});

// Why: neither a failed commit nor an exception containing a secret may reach callers as proof or diagnostic text.
test("storage failure makes health and both operations unavailable", async () => {
  const port = localStepUp({
    ...options(),
    store: {
      async transact() {
        throw new Error(recovery);
      },
    },
  });
  assert.equal((await port.health()).status, "unavailable");
  const unavailable = { ok: false, error: { kind: "unavailable" } };
  assert.deepEqual(await port.challenge("ap-1", digest), unavailable);
  assert.deepEqual(await port.verify("id", recovery, digest), unavailable);
});

// Why: results and diagnostics may be inspected or serialized across a trust boundary.
test("no seed, answer or recovery hash appears in output or return values", async (t) => {
  const writes = [
    t.mock.method(process.stdout, "write", () => true),
    t.mock.method(process.stderr, "write", () => true),
  ];
  const config = options();
  const port = localStepUp(config);
  const id = await issue(port);
  const results = [
    port,
    config.store,
    port.capabilities(),
    await port.health(),
    id,
    await port.verify(id, recovery, "changed"),
    await port.verify(id, recovery, digest),
    await port.verify(await issue(port), "287082", digest),
  ];
  for (const write of writes) write.mock.restore();
  // Random IDs can contain a six-digit substring by chance.
  const text = (JSON.stringify(results) + inspect(results, { depth: null, showHidden: true })).replace(
    /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g,
    "",
  );
  for (const secret of [seed.toString(), seed.toString("hex"), recovery, hash(recovery), "287082"]) {
    assert.equal(text.includes(secret), false);
  }
  for (const write of writes) assert.equal(write.mock.callCount(), 0);
});
