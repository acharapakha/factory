// The runtime that offers the installed Antigravity program to a worker.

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
  type ServerUrls,
  sameProgram,
} from "@acharapakha/factory-platform/host-program";
import {
  type ProviderConnector,
  RuntimeFault,
  type RuntimeValues,
  type SessionProfile,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { readModels } from "./models.ts";
import { openSession } from "./process.ts";
import { checkUserPrograms, confirmProgram, type Program, programReader, readVersion, userHome } from "./program.ts";
import { askAgy } from "./question.ts";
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
  /**
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the private
   * folder of that turn. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** Longest one short question to the program may take. Default: 20 seconds. */
  readonly askTimeoutMs?: number;
}

/** The installed program and start settings. */
export type AgyPins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface AgyRuntime extends WorkerRuntime<AgyValues> {
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<AgyPins>;
  /** Reads the installed program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
}

export function agyRuntime(options: AgyRuntimeOptions): AgyRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools));
  const { profile, tools } = settings;
  const { runToken, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs);
  const pinsOf = ({ version, digest, configDigest }: Program): AgyPins => ({
    provider: "agy",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });

  return {
    provider: "agy",
    capabilities: () => ({ runsOn: "host", resume: false }),
    // Whoever has a hook or a tool server gets no session, so the profile isn't offered either.
    pins: (signal) =>
      faults.outward(async () => {
        const program = await readProgram(signal);
        await checkUserPrograms(program, userHome(), askTimeoutMs, signal ?? AbortSignal.timeout(2 * askTimeoutMs));
        return pinsOf(program);
      }),
    health: async () => {
      try {
        await readProgram();
        return { status: "ready", checkId: "agy.ready" };
      } catch {
        return { status: "unavailable", checkId: "agy.program_missing" };
      }
    },
    start: (given) =>
      faults.outward(async () => {
        // The caller keeps its object, so the turn works on a copy.
        const spec = structuredClone(given);
        if (spec.profile.model !== profile.model || spec.profile.effort !== profile.effort)
          throw new HostProblem("fatal", "profile_mismatch");
        if (spec.prompt.trim() === "") throw new HostProblem("fatal", "prompt_missing");
        const own = spec.tools ?? tools;
        if (own.length === 0 || !own.every((tool) => tools.includes(tool)))
          throw new HostProblem("fatal", "tools_mismatch");
        const urls: ServerUrls = { factory: spec.gatewayUrl, sandbox: spec.workspaceToolsUrl };
        checkUrls(urls);
        const first = await readProgram();
        return faults.handle(
          openSession<AgyValues>({
            profile,
            tools: own,
            runDir: spec.runDir,
            program: async (signal) => {
              const program = await readProgram(signal);
              if (!sameProgram(program, first)) throw new HostProblem("fatal", "program_changed");
              return program;
            },
            rules: spec.prompt,
            urls,
            // Only the turn may give up the wait. What the host checks before it releases the token has to finish.
            token: (signal) =>
              faults.inward(async () => {
                const token = await runToken(spec.fence, signal);
                return typeof token === "string" ? token : () => faults.inward(token);
              }),
          }),
        );
      }),
    resume: async () => {
      throw new RuntimeFault("fatal", "resume_unsupported");
    },
    pollQuota: (account) =>
      faults.outward(async () => {
        const signal = AbortSignal.timeout(3 * askTimeoutMs);
        const program = await readProgram(signal);
        await confirmProgram(program, signal);
        return readQuota(account, program, userHome(), askTimeoutMs, signal);
      }),
  };
}

export const agyProvider: ProviderConnector<typeof agyRuntime> = {
  id: "agy",
  title: "Antigravity",
  trace: { providerName: "google.gemini", models: ["gemini-4-hydrogen-low", "gemini-4-neon-high"] },
  install: "Install Antigravity's program agy, on a Mac with brew install --cask antigravity-cli.",
  signIn: "Run agy and sign in.",
  find: (env) => findProgram("agy", env),
  models: readModels,
  ask: askAgy,
  quota: (path, signal) =>
    faults.outward(async () => {
      // Before it may touch the user's login. An old one could delete that.
      if (!(await readVersion(path, QUOTA_TIMEOUT_MS, signal))) throw new HostProblem("transient", "no_answer");
      return readQuota("agy", { path }, userHome(), QUOTA_TIMEOUT_MS, signal);
    }),
  open: agyRuntime,
};
