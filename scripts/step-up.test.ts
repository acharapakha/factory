// The workspace fixture can exercise both package entries without a domain-to-connector import.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { localStepUp, memoryStepUpStore } from "../packages/connectors/stepup-local/src/index.ts";
import { issueChallenge, stepUpTransition } from "../packages/domain/policy/src/index.ts";

const at = 59_000 as Parameters<typeof issueChallenge>[0]["issuedAt"];
const aggregateDigest = "sha256:approval";
const recovery = "fixture-recovery";
function owner() {
  const port = localStepUp({
    seed: Buffer.from("12345678901234567890"),
    recoveryHashes: [createHash("sha256").update(recovery).digest("hex")],
    store: memoryStepUpStore(),
    now: () => at,
    monotonicNow: () => at,
  });
  async function issue(approvalId: string) {
    const id = await port.challenge(approvalId, aggregateDigest);
    assert.ok(id.ok);
    return issueChallenge({ challengeId: id.value, approvalId, aggregateDigest, issuedAt: at });
  }
  return { port, issue };
}

// Why: verification spends the credential before returning, and recovery has no time step.
for (const [method, code] of [
  ["recovery", recovery],
  ["totp", "287082"],
] as const) {
  test(`accepts a committed ${method} proof without a second spend`, async () => {
    const { port, issue } = owner();
    const state = await issue("a");
    const result = await port.verify(state.challenge.challengeId, code, aggregateDigest);
    assert.ok(result.ok);
    assert.equal(result.value.method, method);
    const next = stepUpTransition(state, { type: "proof_received", proof: result.value, at });
    assert.ok(next.ok);
    assert.deepEqual(next.value, {
      state: { tag: "verified", challenge: state.challenge, proof: result.value, verifiedAt: at },
      effects: [],
    });
  });
}

// Why: the locking attempt may be the first answer on a different approval.
test("one connector lock cancels the owner's open challenges without another notice", async () => {
  const { port, issue } = owner();
  const a = await issue("a");
  const b = await issue("b");
  for (let i = 0; i < 4; i++) await port.verify(a.challenge.challengeId, "wrong", aggregateDigest);
  const result = await port.verify(b.challenge.challengeId, "wrong", aggregateDigest);
  assert.ok(!result.ok && result.error.kind === "locked" && result.error.notifyOwner);
  for (const state of [a, b]) {
    const next = stepUpTransition(state, { type: "verification_failed", error: result.error });
    assert.ok(next.ok);
    assert.deepEqual(next.value, { state: { tag: "cancelled", challenge: state.challenge }, effects: [] });
  }
});
