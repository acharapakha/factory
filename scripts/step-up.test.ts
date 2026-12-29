// The workspace fixture can exercise both package entries without a domain-to-connector import.
import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { localStepUp, memoryStepUpStore } from "../packages/connectors/stepup-local/src/index.ts";
import { issueChallenge, stepUpTransition } from "../packages/domain/policy/src/index.ts";
import { isInstant } from "../packages/domain/policy/src/input.ts";

const clock = 59_000;
if (!isInstant(clock)) expect.unreachable();
const at = clock;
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
    if (!id.ok) expect.unreachable();
    return issueChallenge({ challengeId: id.value, approvalId, aggregateDigest, issuedAt: at });
  }
  return { port, issue };
}

describe("step up", () => {
  // Why: verification spends the credential before returning, and recovery has no time step.
  for (const [method, code] of [
    ["recovery", recovery],
    ["totp", "287082"],
  ] as const) {
    it(`accepts a committed ${method} proof without a second spend`, async () => {
      const { port, issue } = owner();
      const state = await issue("a");
      const result = await port.verify(state.challenge.challengeId, code, aggregateDigest);
      if (!result.ok) expect.unreachable();
      if (result.value.method !== method) expect.unreachable();
      const next = stepUpTransition(state, { type: "proof_received", proof: result.value, at });
      if (!next.ok) expect.unreachable();
      expect(next.value).toStrictEqual({
        state: { tag: "verified", challenge: state.challenge, proof: result.value, verifiedAt: at },
        effects: [],
      });
    });
  }

  // Why: the locking attempt may be the first answer on a different approval.
  it("one connector lock cancels the owner's open challenges without another notice", async () => {
    const { port, issue } = owner();
    const a = await issue("a");
    const b = await issue("b");
    for (let i = 0; i < 4; i++) await port.verify(a.challenge.challengeId, "wrong", aggregateDigest);
    const result = await port.verify(b.challenge.challengeId, "wrong", aggregateDigest);
    if (!(!result.ok && result.error.kind === "locked" && result.error.notifyOwner)) expect.unreachable();
    for (const state of [a, b]) {
      const next = stepUpTransition(state, { type: "verification_failed", error: result.error });
      if (!next.ok) expect.unreachable();
      expect(next.value).toStrictEqual({ state: { tag: "cancelled", challenge: state.challenge }, effects: [] });
    }
  });
});
