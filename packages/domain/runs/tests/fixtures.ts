// Typed test values, built through the contracts validators so no branded ID comes from an unchecked string.
import { type Digest, validateDigest, validateFence, validateLogicalTurn } from "@acharapakha/factory-contracts";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { Fence, LogicalTurn, RunsEffect } from "../src/index.ts";

export function fence(runId: string, attemptId: string, generation: number): Fence {
  const value: unknown = { runId, attemptId, generation };
  if (!validateFence(value)) throw new Error(`bad test fence ${JSON.stringify(value)}`);
  return value;
}

export function turn(logicalTurnSeq: number): LogicalTurn {
  const value: unknown = { projectId: "p1", assignmentId: "a1", logicalTurnSeq };
  if (!validateLogicalTurn(value)) throw new Error(`bad test turn ${JSON.stringify(value)}`);
  return value;
}

export function digest(hexDigit: string): Digest {
  const value: unknown = `sha256:${hexDigit.repeat(64)}`;
  if (!validateDigest(value)) throw new Error(`bad test digest ${String(value)}`);
  return value;
}

/** The run of every test, and the fence of its first attempt. */
export const F1 = fence("r1", "att1", 1);
export const RUN = F1.runId;
export const T1 = turn(1);

/** Fires `event` and returns the accepted step; fails the test with the rejection otherwise. */
export function accept<S, E, F>(
  transition: (state: S, event: E) => Result<{ state: S; effects: readonly F[] }, { rejected: string }>,
  state: S,
  event: E,
): { state: S; effects: readonly F[] } {
  const result = transition(state, event);
  if (!result.ok) throw new Error(`rejected ${JSON.stringify(event)} in ${JSON.stringify(state)}`);
  return result.value;
}

/** An accepted step of one of this domain's machines. */
export type Accepted<S> = { readonly state: S; readonly effects: readonly RunsEffect[] };
