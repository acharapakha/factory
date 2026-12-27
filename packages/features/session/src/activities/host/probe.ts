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
import type { HostRuntime, ProgramPins, Resume, SessionHostOptions } from "./bindings.ts";
import { type CheckCause, reportCause } from "./check-cause.ts";
import { Refusal, requireHost } from "./private.ts";

function tuple(p: ProgramPins) {
  return { adapter: p.adapterVersion, cliVersion: p.cliVersion, cliDigest: p.cliDigest, config: p.configDigest };
}
function sameTools(a: readonly string[], b: readonly string[]) {
  return isDeepStrictEqual([...a].sort(), [...b].sort());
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
function nativeSessions(runtime: HostRuntime) {
  if (!runtime.capabilities().resume) return;
  if (typeof runtime.sessionRef !== "function") throw new Refusal("runtime_configuration_invalid");
  return { refs: new Map<string, Resume>(), sessionRef: runtime.sessionRef.bind(runtime) };
}

export function checks(options: SessionHostOptions, profileId: string, runtime: HostRuntime, tools: readonly string[]) {
  const configured = options.profiles[profileId];
  requireHost(configured && configured.provider === runtime.provider, "runtime_configuration_invalid");
  const { model, effort, provider, providerAccountRef } = configured;
  const profile = { model, effort };
  let state: CredentialProbeState | undefined;
  function withdraw(next = state?.tuple) {
    if (state?.tag !== "isolated" || !next) return;
    const change = credentialProbeTransition(state, { type: "material_change", tuple: next });
    state = change.ok ? change.value.state : undefined;
    options.onInvalidated?.(profileId);
  }
  async function probe(request: SessionProbeRequest): Promise<SessionProbeResult> {
    let cause: CheckCause = "check_failed";
    let fault: unknown;
    const answer = await judge(request, (seen, error) => {
      cause = seen;
      fault = error;
    });
    if (answer.outcome !== "isolated") reportCause(options.report, provider, cause, fault);
    return answer;
  }
  async function judge(
    request: SessionProbeRequest,
    because: (cause: CheckCause, error?: unknown) => void,
  ): Promise<SessionProbeResult> {
    const { requestId, projectId, probeGeneration } = request;
    const failed: SessionProbeResult = {
      requestId,
      projectId,
      profileId: request.profileId,
      probeGeneration,
      outcome: "inconclusive",
    };
    if (
      projectId !== options.projectId ||
      request.profileId !== profileId ||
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
    if (state?.tag === "isolated") options.onInvalidated?.(profileId);
    state = start.value.state;
    let answer = failed;
    try {
      const actual = await runtime.pins();
      if (
        request.provider === provider &&
        actual.provider === provider &&
        sameProbeTuple(next, tuple(actual)) &&
        sameTools(request.expectedTools, tools) &&
        sameTools(actual.expectedTools, tools) &&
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
  async function passed(approved: ProgramPins, signal?: AbortSignal) {
    requireHost(state?.tag === "isolated", "check_missing");
    const pins = await runtime.pins(signal);
    const changed =
      pins.provider !== provider || !sameProbeTuple(state.tuple, tuple(pins)) || !sameTools(pins.expectedTools, tools);
    if (!changed && sameProbeTuple(tuple(approved), tuple(pins))) return { pins, evidence: state.evidenceRef };
    if (changed) withdraw(tuple(pins));
    options.report(
      "program_changed",
      `The program or settings for ${profileId} differ from the check or release. Start the factory again.`,
    );
    throw new Refusal(changed ? "check_missing" : "program_changed");
  }
  return {
    profileId,
    profile,
    provider,
    providerAccountRef,
    runtime,
    sessions: nativeSessions(runtime),
    probe,
    withdraw,
    passed,
  };
}
