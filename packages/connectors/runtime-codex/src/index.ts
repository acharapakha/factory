// Codex on the host: the program that is installed and logged in on this machine, started with its own tools off
// so that it acts only through the factory's tool servers.

import type {
  AssignmentId,
  Fence,
  Id,
  Labels,
  ProjectId,
  QuotaObservation,
  RequestIdentity,
  SessionProbeRequest,
  SessionProbeResult,
} from "@acharapakha/factory-contracts";
import {
  RuntimeFault,
  type RuntimeValues,
  type SessionProfile,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { outcomeOf, runCheck, sameNames } from "./check.ts";
import { checkUser, confirmProgram, type Program, programReader } from "./program.ts";
import { ADAPTER_VERSION, fixSettings } from "./settings.ts";

export interface CodexValues extends RuntimeValues {
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  readonly fence: Fence;
  readonly labels: Labels;
  readonly ref: Id;
  readonly requestIdentity: RequestIdentity;
  readonly account: Id;
  readonly quota: QuotaObservation;
  readonly capabilities: { readonly runsOn: "host"; readonly resume: false };
  readonly probeInput: SessionProbeRequest;
  readonly probeResult: SessionProbeResult;
}

export interface CodexRuntimeOptions {
  /** Absolute path of the installed program or of the link to it. */
  readonly program: string;
  /** The one model and effort this runtime starts. */
  readonly profile: SessionProfile;
  /** Every tool of the two servers: `mcp__factory__…` and `mcp__sandbox__…`. */
  readonly tools: readonly string[];
  /** A folder of this user, closed to others, where the check works. */
  readonly checkFolder: string;
  /** Longest the whole check may take. Default: 3 minutes. */
  readonly checkTimeoutMs?: number;
  /** Longest one short question to the program may take. Default: 20 seconds. */
  readonly askTimeoutMs?: number;
}

/** What a check request must name, and what a passed check is bound to. */
export type CodexPins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface CodexRuntime
  extends Pick<WorkerRuntime<CodexValues>, "provider" | "capabilities" | "health" | "probe"> {
  /** Reads the installed program afresh. */
  pins(): Promise<CodexPins>;
}

interface Pass {
  readonly program: Program;
  readonly refusedNames: readonly string[];
}

export function codexRuntime(options: CodexRuntimeOptions): CodexRuntime {
  const settings = fixSettings(options.profile, options.tools);
  const { profile, tools } = settings;
  const { checkFolder, checkTimeoutMs = 180_000, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs);
  const user = (program: Program) => checkUser(program, askTimeoutMs);
  /** What the newest check proved. In memory: a restarted worker checks again. */
  let pass: Pass | undefined;
  /** Counts what makes an older check worthless: a newer one, or a tool of the host that answered. */
  let generation = 0;
  let lastCheck: Promise<unknown> = Promise.resolve();

  const withdraw = () => {
    generation += 1;
    pass = undefined;
    return generation;
  };

  const passFor = (program: Program): Pass | undefined =>
    pass?.program.digest === program.digest && pass.program.configDigest === program.configDigest ? pass : undefined;

  const pinsOf = ({ version, digest, configDigest }: Program): CodexPins => ({
    provider: "codex",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });

  const check = async (request: SessionProbeRequest, own: number): Promise<SessionProbeResult> => {
    // One reading: what is compared, checked and reported is the same file.
    const program = await readProgram();
    const pins = pinsOf(program);
    if (
      request.provider !== pins.provider ||
      request.adapterVersion !== pins.adapterVersion ||
      request.cliVersion !== pins.cliVersion ||
      request.cliDigest !== pins.cliDigest ||
      request.configDigest !== pins.configDigest ||
      !sameNames(pins.expectedTools, request.expectedTools)
    )
      throw new RuntimeFault("fatal", "check_request_mismatch");
    await user(program);
    const { requestId, projectId, profileId, probeGeneration } = request;
    const answer = { requestId, projectId, profileId, probeGeneration };
    const signal = AbortSignal.timeout(checkTimeoutMs);
    try {
      const findings = await runCheck({ program, profile, tools, folder: checkFolder, signal, user });
      const outcome = outcomeOf(findings, tools);
      // An update during the check: what ran at its start is then not what is installed now.
      if (outcome === "isolated") {
        await confirmProgram(program, signal);
        if ((await readProgram()).digest !== program.digest) throw new RuntimeFault("fatal", "program_changed");
      }
      // A newer request came meanwhile, or a session showed that the check no longer holds.
      if (own !== generation) return { ...answer, outcome: "inconclusive" };
      if (outcome === "isolated") pass = { program, refusedNames: findings.refusedNames };
      const at = new Date().toISOString();
      return {
        ...answer,
        outcome,
        evidence: { ...pins, projectId, profileId, probeGeneration, at, ...findings.evidence },
      };
    } catch (error) {
      if (signal.aborted) return { ...answer, outcome: "timeout" };
      if (error instanceof RuntimeFault) throw error;
      return { ...answer, outcome: "inconclusive" };
    }
  };

  return {
    provider: "codex",
    capabilities: () => ({ runsOn: "host", resume: false }),
    pins: async () => pinsOf(await readProgram()),
    health: async () => {
      try {
        return passFor(await readProgram())
          ? { status: "ready", checkId: "codex.checked" }
          : { status: "unavailable", checkId: "codex.check_missing" };
      } catch {
        return { status: "unavailable", checkId: "codex.program_missing" };
      }
    },
    // One after the other. A new request takes the earlier pass away at once.
    probe: (request) => {
      const own = withdraw();
      const given = structuredClone(request);
      const next = lastCheck.then(() => check(given, own));
      lastCheck = next.catch(() => {});
      return next;
    },
  };
}
