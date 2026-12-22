import { validateProjectId } from "@acharapakha/factory-contracts";
import type { ProjectId, Result } from "@acharapakha/factory-kernel";

/** Fires an event and returns the accepted step; fails the test with the rejection otherwise. */
export function accept<S, E, F>(
  transition: (state: S, event: E) => Result<{ state: S; effects: readonly F[] }, { rejected: string }>,
  state: S,
  event: E,
): { state: S; effects: readonly F[] } {
  const result = transition(state, event);
  if (!result.ok) throw new Error(`rejected ${JSON.stringify(event)} in ${JSON.stringify(state)}`);
  return result.value;
}

/** The refusal of an event: the state and event come back unchanged, with the one rejection name. */
export function refusal<S, E, F>(
  transition: (
    state: S,
    event: E,
  ) => Result<{ state: S; effects: readonly F[] }, { rejected: string; state: S; event: E }>,
  state: S,
  event: E,
): { rejected: string; state: S; event: E } | undefined {
  const result = transition(state, event);
  return result.ok ? undefined : result.error;
}

export function projectId(value: string): ProjectId {
  if (!validateProjectId(value)) throw new Error("invalid test project ID");
  return value;
}
