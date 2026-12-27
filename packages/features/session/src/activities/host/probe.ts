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
import { type CheckCause, reportCause } from "./check-cause.ts";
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
/** What an answer shows by itself. An open route or a tool that isn't ours means that the program can act alone. */
function causeOf({ outcome, evidence }: SessionProbeResult, tools: readonly string[]): CheckCause {
  if (outcome === "timeout") return "no_answer";
  const open =
    evidence &&
    (Object.values(evidence.routeResults).includes("exposed") ||
      evidence.reportedTools.some((name) => !tools.includes(name)));
  return open ? "own_tools_on" : "check_failed";
}
export function checks(options: SessionHostOptions, runtime: HostRuntime, tools: readonly string[]) {
  let state: CredentialProbeState | undefined;
  async function probe(request: SessionProbeRequest): Promise<SessionProbeResult> {
    let cause: CheckCause = "check_failed";
    let fault: unknown;
    const answer = await judge(request, (seen, error) => {
      cause = seen;
      fault = error;
    });
    if (answer.outcome !== "isolated") reportCause(options.report, cause, fault);
    return answer;
  }
  async function judge(
    request: SessionProbeRequest,
    because: (cause: CheckCause, error?: unknown) => void,
  ): Promise<SessionProbeResult> {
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
        const valid =
          validateContract("urn:factory:session:SessionProbeResult:1", result).ok &&
          !checkSessionProbeResult(request, result).length;
        if (valid) because(causeOf(result, tools));
        if (valid && (!result.evidence || result.evidence.reportedTools.every((name) => tools.includes(name))))
          answer = result;
      }
    } catch (error) {
      because("check_failed", error);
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
  async function passed(signal?: AbortSignal) {
    const pins = await runtime.pins(signal);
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
