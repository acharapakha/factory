import { isDeepStrictEqual } from "node:util";
import {
  checkSessionProbeResult,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateContract,
  type WorkerStatus,
} from "@acharapakha/factory-contracts";
import {
  type CredentialProbeState,
  createCredentialProbe,
  credentialProbeTransition,
  probeOutcomeEvent,
  sameProbeTuple,
} from "@acharapakha/factory-domain/runs";
import type { HostRuntime, Pins, ProgramPins, Resume, SessionHostOptions } from "./bindings.ts";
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
  /** What a profile without a check was last reported with. */
  let offered: ReturnType<typeof tuple> | undefined;
  function withdraw(next = state?.tuple) {
    if (offered) {
      offered = undefined;
      options.onInvalidated?.(profileId);
    }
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
      !runtime.probe ||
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
        matches(actual) &&
        sameProbeTuple(next, tuple(actual)) &&
        sameTools(request.expectedTools, tools)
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
  function matches(actual: Pins) {
    return (
      actual.provider === provider && sameTools(actual.expectedTools, tools) && options.accountKind === "cli_login"
    );
  }
  async function pins(signal?: AbortSignal) {
    const actual = await runtime.pins(signal);
    requireHost(matches(actual), "program_changed");
    if (!runtime.probe) offered = tuple(actual);
    return actual;
  }
  async function current(approved: ProgramPins | undefined, signal?: AbortSignal, launch = false) {
    const checked = state;
    if (runtime.probe) requireHost(checked?.tag === "isolated", "check_missing");
    const actual = await runtime.pins(signal).catch((error: unknown) => {
      if (!signal?.aborted) reportCause(options.report, provider, undefined, error);
      throw error;
    });
    requireHost(state === checked, "check_missing");
    const changed = !matches(actual) || !sameProbeTuple(checked?.tuple ?? offered ?? tuple(actual), tuple(actual));
    const matchesRelease =
      !approved ||
      sameProbeTuple(tuple(approved), tuple(actual)) ||
      (launch &&
        approved.adapterVersion !== actual.adapterVersion &&
        approved.cliVersion === actual.cliVersion &&
        approved.cliDigest === actual.cliDigest);
    if (!changed && matchesRelease)
      return {
        pins: actual,
        evidence: checked?.tag === "isolated" ? checked.evidenceRef : `${provider}-${actual.adapterVersion}`,
      };
    if (changed) withdraw(tuple(actual));
    options.report(
      "program_changed",
      `The program or settings for ${profileId} differ from the configured release. Start the factory again.`,
    );
    throw new Refusal(checked && changed && approved ? "check_missing" : "program_changed");
  }
  async function status(signal: AbortSignal): Promise<WorkerStatus["profiles"][number]> {
    try {
      const { pins } = await current(undefined, signal);
      const { adapterVersion, cliVersion, cliDigest, configDigest } = pins;
      return {
        variant: "ready",
        profileId,
        provider,
        providerAccountRef,
        pollQuota: typeof runtime.pollQuota === "function",
        adapterVersion,
        cliVersion,
        cliDigest,
        configDigest,
      };
    } catch (error) {
      const reason = error instanceof Refusal ? error.message : undefined;
      return {
        variant: "refused",
        profileId,
        reason: reason === "check_missing" || reason === "program_changed" ? reason : "program_unavailable",
      };
    }
  }
  return {
    profileId,
    profile,
    provider,
    providerAccountRef,
    runtime,
    sessions: nativeSessions(runtime),
    pins,
    probe: runtime.probe ? probe : undefined,
    withdraw,
    status,
    launch: (approved: ProgramPins) => current(approved, undefined, true),
    passed: (approved: ProgramPins, signal?: AbortSignal) => current(approved, signal),
  };
}
