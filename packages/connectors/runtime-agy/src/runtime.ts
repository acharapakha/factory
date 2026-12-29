import type { AgyHost } from "./host.ts";
// The runtime that offers the installed Antigravity program to a worker.

import type {
  AssignmentId,
  Digest,
  Fence,
  Id,
  Labels,
  ProjectId,
  QuotaObservation,
  RequestIdentity,
  SessionProbeRequest,
  SessionProbeResult,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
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
  type SessionSpec,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { readModels } from "./models.ts";
import { agyPriceList } from "./prices.ts";
import { openSession } from "./process.ts";
import { checkUserPrograms, confirmProgram, type Program, programReader, readVersion, userHome } from "./program.ts";
import { askAgy } from "./question.ts";
import { readQuota } from "./quota.ts";
import { ADAPTER_VERSION, fixSettings, isConversationId } from "./settings.ts";

const faults = faultsOf(RuntimeFault);

const QUOTA_TIMEOUT_MS = 20_000;

interface AgySessionRef {
  readonly nativeSessionId: string;
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  readonly promptDigest: Digest;
  readonly cliVersion: string;
  readonly cliDigest: Digest;
  readonly configDigest: Digest;
}

export interface AgyValues extends RuntimeValues {
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  readonly fence: Fence;
  readonly labels: Labels;
  readonly ref: Id;
  readonly requestIdentity: RequestIdentity;
  readonly account: Id;
  readonly quota: QuotaObservation;
  readonly capabilities: { readonly runsOn: "host"; readonly resume: true };
  readonly sessionRef: AgySessionRef;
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
  /** The reference to a conversation opened by this runtime. */
  sessionRef(nativeSessionId: string): AgySessionRef;
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<AgyPins>;
  /** Reads the installed program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
}

export function agyRuntime(options: AgyRuntimeOptions, host?: AgyHost): AgyRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools));
  const { profile, tools } = settings;
  const { runToken, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs, host);
  const pinsOf = ({ version, digest, configDigest }: Program): AgyPins => ({
    provider: "agy",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });

  const started = new Map<string, AgySessionRef>();
  const sessionRef = (nativeSessionId: unknown): AgySessionRef => {
    if (!isConversationId(nativeSessionId)) throw new HostProblem("fatal", "session_id_invalid");
    const ref = started.get(nativeSessionId);
    if (ref === undefined) throw new HostProblem("fatal", "session_unknown");
    return ref;
  };

  const prepare = async (given: SessionSpec<AgyValues>, ref?: AgySessionRef) => {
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
    const binding = {
      project: spec.project,
      assignment: spec.assignment,
      promptDigest: digestBytes(Buffer.from(spec.prompt)),
      cliVersion: first.version,
      cliDigest: first.digest,
    };
    if (
      ref !== undefined &&
      !(Object.keys(binding) as (keyof typeof binding)[]).every((key) => ref[key] === binding[key])
    )
      throw new HostProblem("fatal", "session_changed");
    return faults.handle(
      openSession<AgyValues>(
        {
          conversation: ref?.nativeSessionId,
          onStarted: (nativeSessionId) => {
            if (ref === undefined)
              started.set(
                nativeSessionId,
                Object.freeze({ nativeSessionId, ...binding, configDigest: first.configDigest }),
              );
          },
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
        },
        host,
      ),
    );
  };

  return {
    provider: "agy",
    capabilities: () => ({ runsOn: "host", resume: true }),
    sessionRef: (id) => faults.outward(() => sessionRef(id)),
    // Whoever has a hook or a tool server gets no session, so the profile isn't offered either.
    pins: (signal) =>
      faults.outward(async () => {
        const program = await readProgram(signal);
        await checkUserPrograms(
          program,
          host?.home ?? userHome(),
          askTimeoutMs,
          signal ?? AbortSignal.timeout(2 * askTimeoutMs),
          undefined,
          host,
        );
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
    start: (spec) => faults.outward(() => prepare(spec)),
    resume: (ref, spec) =>
      faults.outward(() => {
        const known = sessionRef(ref?.nativeSessionId);
        if (!(Object.keys(known) as (keyof AgySessionRef)[]).every((key) => ref[key] === known[key]))
          throw new HostProblem("fatal", "session_changed");
        return prepare(spec, known);
      }),
    pollQuota: (account) =>
      faults.outward(async () => {
        const signal = AbortSignal.timeout(3 * askTimeoutMs);
        const program = await readProgram(signal);
        await confirmProgram(program, signal);
        return readQuota(account, program, host?.home ?? userHome(), askTimeoutMs, signal, host);
      }),
  };
}

export const createAgyProvider = (host?: AgyHost): ProviderConnector<typeof agyRuntime> => ({
  id: "agy",
  title: "Antigravity",
  prices: agyPriceList,
  trace: { providerName: "google.gemini", models: ["gemini-4-hydrogen-low", "gemini-4-neon-high"] },
  install: "Install Antigravity's program agy, on a Mac with brew install --cask antigravity-cli.",
  signIn: "Run agy and sign in.",
  find: (env) => findProgram("agy", env),
  models: readModels(host),
  ask: askAgy(host),
  quota: (path, signal) =>
    faults.outward(async () => {
      // Before it may touch the user's login. An old one could delete that.
      if (!(await readVersion(path, QUOTA_TIMEOUT_MS, signal, host))) throw new HostProblem("transient", "no_answer");
      return readQuota("agy", { path }, host?.home ?? userHome(), QUOTA_TIMEOUT_MS, signal, host);
    }),
  open: host ? (options) => agyRuntime(options, host) : agyRuntime,
});
export const agyProvider = createAgyProvider();
