import { isDeepStrictEqual } from "node:util";
import {
  checkSessionProbeResult,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateContract,
} from "@acharapakha/factory-contracts";
import {
  type CredentialProbeState,
  createCredentialProbe,
  credentialProbeTransition,
  probeOutcomeEvent,
  sameProbeTuple,
} from "@acharapakha/factory-domain/runs";
import type { HostRuntime, Pins, SessionHostOptions } from "./bindings.ts";
import { requireHost } from "./private.ts";

function tuple(p: Pins) {
  return { adapter: p.adapterVersion, cliVersion: p.cliVersion, cliDigest: p.cliDigest, config: p.configDigest };
}
function matches(a: Pins, b: Pins) {
  return (
    a.provider === "claude" &&
    b.provider === "claude" &&
    sameProbeTuple(tuple(a), tuple(b)) &&
    isDeepStrictEqual([...a.expectedTools].sort(), [...b.expectedTools].sort())
  );
}
export function checks(options: SessionHostOptions, runtime: HostRuntime, tools: readonly string[]) {
  let state: CredentialProbeState | undefined;
  async function probe(request: SessionProbeRequest): Promise<SessionProbeResult> {
    const { requestId, projectId, profileId, probeGeneration } = request;
    const failed: SessionProbeResult = { requestId, projectId, profileId, probeGeneration, outcome: "inconclusive" };
    if (
      projectId !== options.projectId ||
      profileId !== options.profileId ||
      probeGeneration <= (state?.probeGeneration ?? 0)
    )
      return failed;
    const next = tuple(request);
    const reset = credentialProbeTransition(state ?? createCredentialProbe(next), {
      type: "material_change",
      tuple: next,
    });
    if (!reset.ok) return failed;
    const start = credentialProbeTransition(reset.value.state, { type: "probe_started", tuple: next, probeGeneration });
    if (!start.ok) return failed;
    state = start.value.state;
    let answer = failed;
    try {
      const actual = await runtime.pins();
      if (
        matches(request, actual) &&
        matches(request, { ...request, expectedTools: [...tools] }) &&
        runtime.provider === "claude" &&
        options.accountKind === "cli_login"
      ) {
        const result = await runtime.probe(request);
        if (
          validateContract("urn:factory:session:SessionProbeResult:1", result).ok &&
          !checkSessionProbeResult(request, result).length &&
          (!result.evidence || result.evidence.reportedTools.every((name) => tools.includes(name)))
        )
          answer = result;
      }
    } catch {
      answer = failed;
    }
    const done = credentialProbeTransition(
      state,
      probeOutcomeEvent({
        tuple: next,
        probeGeneration,
        outcome: answer.outcome,
        ...(answer.evidence && { evidenceRef: requestId }),
      }),
    );
    if (!done.ok) return failed;
    state = done.value.state;
    return answer;
  }
  async function passed() {
    const pins = await runtime.pins();
    if (
      state &&
      (!sameProbeTuple(state.tuple, tuple(pins)) || !matches(pins, { ...pins, expectedTools: [...tools] }))
    ) {
      const change = credentialProbeTransition(state, { type: "material_change", tuple: tuple(pins) });
      state = change.ok ? change.value.state : undefined;
    }
    requireHost(state?.tag === "isolated", "check_missing");
    return { pins, evidence: state.evidenceRef };
  }
  return { probe, passed };
}
