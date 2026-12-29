import { describe, expect, it } from "bun:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  approval,
  issueChallenge,
  openApproval,
  STEP_UP_TTL_MS,
  type StepUpEvent,
  type StepUpState,
  stepUpTransition,
} from "../src/index.ts";
import { approvalScope } from "./machine-fixtures.ts";

const at = (ms: number): Instant => JSON.parse(String(ms));
const scope = approvalScope({ riskTier: "T3" });
const binding = { challengeId: "ch-1", approvalId: scope.approvalId, aggregateDigest: scope.scopeDigest };
const issued = issueChallenge({ ...binding, issuedAt: at(1000) });
const proof = { ...binding, method: "recovery" } as const;
const answer = { type: "proof_received", proof, at: at(1000) } as const;

function advance(event: StepUpEvent) {
  const next = stepUpTransition(issued, event);
  if (!next.ok) expect.unreachable();
  expect(next.value.effects).toStrictEqual([]);
  return next.value.state;
}

function refused(event: StepUpEvent, reason: string, state = issued) {
  const next = stepUpTransition(state, event);
  if (next.ok) expect.unreachable();
  if (next.error.rejected !== reason) expect.unreachable();
  if (next.error.state !== state) expect.unreachable();
}

describe("step up", () => {
  // Why: the trusted caller supplies the same verified fact to a T3 approval for every method.
  it("a bound yes, recovery or TOTP proof satisfies the approval's step-up requirement", () => {
    for (const ref of [proof, { ...binding, method: "yes" }, { ...binding, method: "totp", timeStep: 0 }] as const) {
      const verified = advance({ ...answer, proof: ref, scopeKind: "gate" });
      const approved = approval(openApproval(scope), {
        type: "approve",
        expectedDigest: scope.scopeDigest,
        approver: { eligible: true, stepUpVerified: verified.tag === "verified" },
      });
      if (!(approved.ok && approved.value.state.tag === "approved")) expect.unreachable();
    }
  });

  // Why: a yes proves less than a code. It may approve a merge gate only, so a caller that doesn't name one is refused.
  it("a yes counts for a gate only", () => {
    const yes = { ...answer, proof: { ...binding, method: "yes" } } as const;
    if (advance({ ...yes, scopeKind: "gate" }).tag !== "verified") expect.unreachable();
    refused(yes, "invalid_input");
    refused({ ...yes, scopeKind: "action" }, "invalid_input");
  });

  // Why: even a committed proof for another challenge, approval or digest authorizes nothing here.
  it("every binding and the proof method must match before verification", () => {
    for (const patch of [
      { challengeId: "other" },
      { approvalId: "other" },
      { aggregateDigest: "other" },
      { method: "unknown" },
      { method: "totp" },
      { method: "totp", timeStep: 1.5 },
      { method: "totp", timeStep: -1 },
      { method: "recovery", timeStep: 1 },
      { method: "yes", timeStep: 1 },
    ])
      refused(
        { ...answer, scopeKind: "gate", proof: JSON.parse(JSON.stringify({ ...proof, ...patch })) },
        "invalid_input",
      );
    refused({ ...answer, proof: JSON.parse("null") }, "invalid_input");
  });

  // Why: retries, even across many failures, never spend a domain attempt or produce a lock notice.
  it("only terminal connector errors close the challenge", () => {
    expect(issued).toStrictEqual({ tag: "issued", challenge: issued.challenge });
    for (let i = 0; i < 6; i++)
      refused({ type: "verification_failed", error: { kind: "invalid_code", attemptsLeft: 1 } }, "invalid_code");
    for (const kind of ["unavailable", "invalid_input"] as const)
      refused({ type: "verification_failed", error: { kind } }, kind);
    if (advance({ type: "verification_failed", error: { kind: "challenge_expired" } }).tag !== "expired")
      expect.unreachable();
    if (advance({ type: "verification_failed", error: { kind: "challenge_closed" } }).tag !== "cancelled")
      expect.unreachable();
  });

  // Why: a late answer cannot reopen a final challenge, even after an owner unlocks.
  it("final challenges refuse further answers", () => {
    const locked = { kind: "locked", lockedUntil: 10000, notifyOwner: false } as const;
    const closed = [
      advance(answer),
      advance({ type: "ttl_elapsed" }),
      advance({ type: "approval_closed" }),
      advance({ type: "verification_failed", error: locked }),
    ];
    expect(closed.map((s) => s.tag)).toStrictEqual(["verified", "expired", "cancelled", "cancelled"]);
    for (const state of closed) {
      refused({ ...answer, at: at(11000) }, "challenge_closed", state);
      refused({ type: "verification_failed", error: locked }, "challenge_closed", state);
      refused({ type: "ttl_elapsed" }, "invalid_transition", state);
    }
  });

  // Why: unreadable or overlong stored challenges cannot establish a valid proof window.
  it("challenge identity and lifetime are checked on issue and on receipt", () => {
    if (STEP_UP_TTL_MS !== 300_000) expect.unreachable();
    for (const patch of [
      { challengeId: "" },
      { approvalId: "" },
      { aggregateDigest: "" },
      { issuedAt: Number.NaN },
      { issuedAt: Number.MAX_SAFE_INTEGER },
    ]) {
      expect(() => issueChallenge(JSON.parse(JSON.stringify({ ...binding, issuedAt: 1000, ...patch })))).toThrow(
        RangeError,
      );
    }
    for (const patch of [
      { challengeId: "" },
      { approvalId: "" },
      { aggregateDigest: "" },
      { issuedAt: "1000" },
      { expiresAt: null },
      { expiresAt: 301001 },
    ]) {
      const stored: StepUpState = JSON.parse(
        JSON.stringify({ ...issued, challenge: { ...issued.challenge, ...patch } }),
      );
      refused(answer, "invalid_input", stored);
    }
  });

  // Why: read a live clock once so the instant recorded is exactly the one checked.
  it("a proof verifies only from issue up to but excluding expiry", () => {
    for (const t of [999, Number.NaN, Number.POSITIVE_INFINITY, 1000.5, "1000", null])
      refused({ ...answer, at: t as Instant }, "invalid_input");
    refused({ ...answer, at: issued.challenge.expiresAt }, "challenge_expired");
    let reads = 0;
    const state = advance({
      ...answer,
      get at() {
        return ++reads === 1 ? at(300999) : at(301000);
      },
    });
    if (reads !== 1) expect.unreachable();
    if (!(state.tag === "verified")) expect.unreachable();
    expect(state.verifiedAt).toBe(at(300999));
  });
});
