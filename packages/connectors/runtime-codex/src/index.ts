// Codex on the host: the program that is installed and logged in on this machine, started with its own tools off
// so that it acts only through the factory's tool servers.

import { randomUUID } from "node:crypto";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  checkUrls,
  faultsOf,
  fixSettings,
  HostProblem,
  isLeftBehind,
  receiveToken,
  type ServerUrls,
  sameProgram,
} from "@acharapakha/factory-platform/host-program";
import { outcomeOf, sameNames } from "@acharapakha/factory-platform/host-program/check";
import {
  RuntimeFault,
  type RuntimeValues,
  type SessionProfile,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { runCheck } from "./check.ts";
import { checkUserRules, confirmProgram, type Program, programReader, quotaHome } from "./program.ts";
import { askReviewer, type CodexReviewer, readQuota } from "./quota.ts";
import { openSession } from "./session.ts";
import { ADAPTER_VERSION, EFFORTS } from "./settings.ts";

export type { CodexReviewer } from "./quota.ts";

/** Check the proposed profile once, independently of the short questions about the account. */
export async function findCodexReviewer(
  options: Parameters<typeof askReviewer>[0] & { tools: readonly string[]; checkTimeoutMs?: number },
): Promise<CodexReviewer> {
  const answer = await askReviewer(options);
  if (answer.state !== "ready") return answer;
  try {
    await using folder = await mkdtempDisposable(join(tmpdir(), "codex-review-check-"));
    const { program, tools, checkTimeoutMs = 180_000, signal } = options;
    const timeout = AbortSignal.timeout(checkTimeoutMs);
    const checkSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const runtime = codexRuntime({
      program,
      tools,
      checkSignal,
      checkTimeoutMs,
      profile: { model: answer.model, effort: answer.effort },
      checkFolder: folder.path,
      runToken: async () => {
        throw new Error("No run during a check");
      },
    });
    const result = await runtime.probe({
      ...(await runtime.pins(checkSignal)),
      requestId: randomUUID(),
      projectId: randomUUID() as ProjectId,
      profileId: "reviewer",
      probeGeneration: 1,
      trigger: "probe_started",
    });
    if (result.outcome === "isolated" && !checkSignal.aborted) return answer;
    const { evidence } = result;
    if (evidence?.failure) return { state: "check_failed", reason: evidence.failure };
    if (
      evidence &&
      (Object.values(evidence.routeResults).includes("exposed") ||
        evidence.reportedTools.some((name) => !tools.includes(name)))
    )
      return { state: "check_failed", reason: "own_tools_on" };
    if (result.outcome === "timeout" || checkSignal.aborted) return { state: "check_failed", reason: "timeout" };
  } catch (error) {
    // Program output can include the account address.
    if (error instanceof RuntimeFault && error.reason === "host_tool_answered")
      return { state: "check_failed", reason: "own_tools_on" };
  }
  return { state: "check_failed", reason: "unknown" };
}

const faults = faultsOf(RuntimeFault);

/**
 * With these settings the program prints nothing while the model thinks. In 1,245 runs, nearly all at medium or high
 * effort, the longest stretch without a visible event or an open tool was 544 seconds. The limit lies far above it,
 * because a ticket ends when repeated stops use up its fresh starts.
 */
const QUIET_MS = 30 * 60_000;

/** What a new project runs this program with unless somebody chooses otherwise. */
export const CODEX_RECOMMENDED = { model: "gpt-6-sol", effort: "high" } as const;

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
  /** Notify the host when a turn loses the pass. */
  onHostTool?(): void;
  /**
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the program's
   * environment. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** Longest the whole check may take. Default: 3 minutes. */
  readonly checkTimeoutMs?: number;
  readonly checkSignal?: AbortSignal;
  /** Longest one short question to the program may take. Default: 20 seconds. */
  readonly askTimeoutMs?: number;
}

/** What a check request must name, and what a passed check is bound to. */
export type CodexPins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface CodexRuntime extends WorkerRuntime<CodexValues> {
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<CodexPins>;
  /** Reads the checked program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
}

interface Pass {
  readonly program: Program;
  readonly refusedNames: readonly string[];
}

export function codexRuntime(options: CodexRuntimeOptions): CodexRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools, EFFORTS));
  const { profile, tools } = settings;
  const { checkFolder, runToken, checkTimeoutMs = 180_000, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs);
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

  const passFor = (program: Program): Pass | undefined => (sameProgram(program, pass?.program) ? pass : undefined);

  const checkedProgram = async (signal?: AbortSignal): Promise<Pass> => {
    const found = passFor(await readProgram(signal));
    if (found === undefined) throw new HostProblem("fatal", "check_missing");
    return found;
  };

  const pinsOf = ({ version, digest, configDigest }: Program): CodexPins => ({
    provider: "codex",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });

  const check = async (request: SessionProbeRequest, own: number): Promise<SessionProbeResult> => {
    const { requestId, projectId, profileId, probeGeneration } = request;
    const answer = { requestId, projectId, profileId, probeGeneration };
    const timeout = AbortSignal.timeout(checkTimeoutMs);
    const signal = options.checkSignal ? AbortSignal.any([options.checkSignal, timeout]) : timeout;
    try {
      // One reading: what is compared, checked and reported is the same file.
      const program = await readProgram(signal);
      const pins = pinsOf(program);
      if (
        request.provider !== pins.provider ||
        request.adapterVersion !== pins.adapterVersion ||
        request.cliVersion !== pins.cliVersion ||
        request.cliDigest !== pins.cliDigest ||
        request.configDigest !== pins.configDigest ||
        !sameNames(pins.expectedTools, request.expectedTools)
      )
        throw new HostProblem("fatal", "check_request_mismatch");
      await checkUserRules();
      const findings = await runCheck({ program, profile, tools, folder: checkFolder, signal });
      const outcome = outcomeOf(findings.evidence, tools);
      // An update during the check: what ran at its start is then not what is installed now.
      if (outcome === "isolated") {
        await confirmProgram(program, signal);
        if (!sameProgram(await readProgram(signal), program)) throw new HostProblem("fatal", "program_changed");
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
      if (signal.aborted && !isLeftBehind(error)) return { ...answer, outcome: "timeout" };
      if (error instanceof HostProblem) throw error;
      return { ...answer, outcome: "inconclusive" };
    }
  };

  return {
    provider: "codex",
    quietMs: QUIET_MS,
    capabilities: () => ({ runsOn: "host", resume: false }),
    pins: (signal) => faults.outward(async () => pinsOf(await readProgram(signal))),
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
      return faults.outward(() => next);
    },
    start: (given) =>
      faults.outward(async () => {
        // The caller keeps its object, so the turn works on a copy.
        const spec = structuredClone(given);
        if (spec.profile.model !== profile.model || spec.profile.effort !== profile.effort)
          throw new HostProblem("fatal", "profile_not_checked");
        if (spec.prompt.trim() === "") throw new HostProblem("fatal", "prompt_missing");
        // Fewer tools than were checked are less power, so the pass still covers the session.
        const own = spec.tools ?? tools;
        if (own.length === 0 || !own.every((tool) => tools.includes(tool)))
          throw new HostProblem("fatal", "tools_not_checked");
        const urls: ServerUrls = { factory: spec.gatewayUrl, sandbox: spec.workspaceToolsUrl };
        checkUrls(urls);
        const checked = await checkedProgram();
        const still = (found: Pass | undefined) => {
          if (found !== checked) throw new HostProblem("fatal", "check_missing");
        };
        return faults.handle(
          openSession<CodexValues>({
            profile,
            tools: own,
            refusedNames: checked.refusedNames,
            runDir: spec.runDir,
            program: async (signal) => {
              still(await checkedProgram(signal));
              return checked.program;
            },
            stillChecked: () => still(pass),
            rules: spec.prompt,
            urls,
            token: (signal) => faults.inward(() => receiveToken(runToken(spec.fence, signal), signal)),
            onHostTool: () => {
              withdraw();
              options.onHostTool?.();
            },
          }),
        );
      }),
    resume: async () => {
      throw new RuntimeFault("fatal", "resume_unsupported");
    },
    pollQuota: (account) =>
      faults.outward(() =>
        readQuota(account, askTimeoutMs, async (signal) => {
          const checked = await checkedProgram(signal);
          await confirmProgram(checked.program, signal);
          const home = await quotaHome();
          if (pass !== checked) throw new HostProblem("fatal", "check_missing");
          return { path: checked.program.path, home };
        }),
      ),
  };
}
