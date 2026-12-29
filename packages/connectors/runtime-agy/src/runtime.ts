// The runtime that offers the installed Antigravity program to a worker. It starts nothing without a pass of the check
// for exactly this program and these settings.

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
  findProgram,
  HostProblem,
  isLeftBehind,
  type ServerUrls,
  sameProgram,
} from "@acharapakha/factory-platform/host-program";
import { outcomeOf, sameNames } from "@acharapakha/factory-platform/host-program/check";
import {
  type ProviderConnector,
  RuntimeFault,
  type RuntimeValues,
  type SessionProfile,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { runCheck } from "./check.ts";
import { readModels } from "./models.ts";
import { openSession } from "./process.ts";
import { checkUserPrograms, confirmProgram, type Program, programReader, readVersion, userHome } from "./program.ts";
import { readQuota } from "./quota.ts";
import { ADAPTER_VERSION, fixSettings } from "./settings.ts";

const faults = faultsOf(RuntimeFault);

const QUOTA_TIMEOUT_MS = 20_000;

export interface AgyValues extends RuntimeValues {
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

export interface AgyRuntimeOptions {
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
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the private
   * folder of that turn. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** Longest the whole check may take. Default: 3 minutes. */
  readonly checkTimeoutMs?: number;
  /** Longest one short question to the program may take. Default: 20 seconds. */
  readonly askTimeoutMs?: number;
}

/** What a check request must name, and what a passed check is bound to. */
export type AgyPins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface AgyRuntime extends WorkerRuntime<AgyValues> {
  probe(request: SessionProbeRequest): Promise<SessionProbeResult>;
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<AgyPins>;
  /** Reads the checked program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
}

export function agyRuntime(options: AgyRuntimeOptions): AgyRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools));
  const { profile, tools } = settings;
  const { checkFolder, runToken, checkTimeoutMs = 180_000, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs);
  /** What the newest check proved. In memory: a restarted worker checks again. */
  let pass: Program | undefined;
  /** Counts what makes an older check worthless: a newer one, or a tool of the host that answered. */
  let generation = 0;
  let lastCheck: Promise<unknown> = Promise.resolve();

  const withdraw = () => {
    generation += 1;
    pass = undefined;
    return generation;
  };

  const passFor = (program: Program): Program | undefined => (sameProgram(program, pass) ? pass : undefined);

  const checkedProgram = async (signal?: AbortSignal): Promise<Program> => {
    const found = passFor(await readProgram(signal));
    if (found === undefined) throw new HostProblem("fatal", "check_missing");
    return found;
  };

  const pinsOf = ({ version, digest, configDigest }: Program): AgyPins => ({
    provider: "agy",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });

  const check = async (request: SessionProbeRequest, own: number): Promise<SessionProbeResult> => {
    const { requestId, projectId, profileId, probeGeneration } = request;
    const answer = { requestId, projectId, profileId, probeGeneration };
    const signal = AbortSignal.timeout(checkTimeoutMs);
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
      // The user can change this at once, so it comes before the minute that the rest takes.
      await checkUserPrograms(program, userHome(), askTimeoutMs, signal);
      const evidence = await runCheck({ program, profile, tools, folder: checkFolder, signal });
      const outcome = outcomeOf(evidence, tools);
      // An update during the check: what ran at its start is then not what is installed now.
      if (outcome === "isolated") {
        await confirmProgram(program, signal);
        if (!sameProgram(await readProgram(signal), program)) throw new HostProblem("fatal", "program_changed");
        // The last look at the files doesn't stop at the time limit.
        signal.throwIfAborted();
      }
      // A newer request came meanwhile, or a session showed that the check no longer holds.
      if (own !== generation) return { ...answer, outcome: "inconclusive" };
      if (outcome === "isolated") pass = program;
      const at = new Date().toISOString();
      return {
        ...answer,
        outcome,
        evidence: { ...pins, projectId, profileId, probeGeneration, at, ...evidence },
      };
    } catch (error) {
      if (signal.aborted && !isLeftBehind(error)) return { ...answer, outcome: "timeout" };
      if (error instanceof HostProblem) throw error;
      return { ...answer, outcome: "inconclusive" };
    }
  };

  return {
    provider: "agy",
    capabilities: () => ({ runsOn: "host", resume: false }),
    pins: (signal) => faults.outward(async () => pinsOf(await readProgram(signal))),
    health: async () => {
      try {
        return passFor(await readProgram())
          ? { status: "ready", checkId: "agy.checked" }
          : { status: "unavailable", checkId: "agy.check_missing" };
      } catch {
        return { status: "unavailable", checkId: "agy.program_missing" };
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
        const still = (found: Program | undefined) => {
          if (found !== checked) throw new HostProblem("fatal", "check_missing");
        };
        return faults.handle(
          openSession<AgyValues>({
            profile,
            tools: own,
            runDir: spec.runDir,
            program: async (signal) => {
              still(await checkedProgram(signal));
              return checked;
            },
            stillChecked: () => still(pass),
            rules: spec.prompt,
            urls,
            // Only the turn may give up the wait. What the host checks before it releases the token has to finish.
            token: (signal) =>
              faults.inward(async () => {
                const token = await runToken(spec.fence, signal);
                return typeof token === "string" ? token : () => faults.inward(token);
              }),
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
      faults.outward(async () => {
        const signal = AbortSignal.timeout(3 * askTimeoutMs);
        const checked = await checkedProgram(signal);
        await confirmProgram(checked, signal);
        return readQuota(account, checked, userHome(), askTimeoutMs, signal);
      }),
  };
}

export const agyProvider: ProviderConnector<typeof agyRuntime> = {
  id: "agy",
  title: "Antigravity",
  install: "Install Antigravity's program agy, on a Mac with brew install --cask antigravity-cli.",
  signIn: "Run agy and sign in.",
  find: (env) => findProgram("agy", env),
  models: readModels,
  quota: (path, signal) =>
    faults.outward(async () => {
      // Before it may touch the user's login. An old one could delete that.
      if (!(await readVersion(path, QUOTA_TIMEOUT_MS, signal))) throw new HostProblem("transient", "no_answer");
      return readQuota("agy", { path }, userHome(), QUOTA_TIMEOUT_MS, signal);
    }),
  open: agyRuntime,
};
