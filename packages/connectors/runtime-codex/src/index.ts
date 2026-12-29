// Codex on the host: the program that is installed and logged in on this machine, started with its own tools off
// so that it acts only through the factory's tool servers.

import { isDeepStrictEqual } from "node:util";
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
  fixSettings,
  HostProblem,
  type launch,
  receiveToken,
  type runBounded,
  type runBriefly,
  type ServerUrls,
} from "@acharapakha/factory-platform/host-program";
import {
  type ProviderConnector,
  RuntimeFault,
  type RuntimeValues,
  type SessionHandle,
  type SessionProfile,
  type SessionSpec,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { readModels } from "./models.ts";
import { codexPriceList } from "./prices.ts";
import { confirmProgram, type Program, programReader, quotaHome, reviewerProgram } from "./program.ts";
import { askCodex } from "./question.ts";
import { readQuota } from "./quota.ts";
import { openSession, type Thread } from "./session.ts";
import { ADAPTER_VERSION, EFFORTS } from "./settings.ts";

const faults = faultsOf(RuntimeFault);

/** The local server alone took up to 18 seconds to start on a busy machine. */
const QUOTA_TIMEOUT_MS = 60_000;

/**
 * With these settings the program prints nothing while the model thinks. In 1,245 runs, nearly all at medium or high
 * effort, the longest stretch without a visible event or an open tool was 544 seconds. The limit lies far above it,
 * because a ticket ends when repeated stops use up its fresh starts.
 */
const QUIET_MS = 30 * 60_000;

/** Everything a resume must share with the turn that opened the thread. */
export interface CodexSessionRef {
  readonly nativeSessionId: string;
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  /** A thread keeps the rules it began with. Other rules need a new one. */
  readonly promptDigest: Digest;
  readonly cliVersion: string;
  readonly cliDigest: Digest;
  readonly configDigest: Digest;
}

export interface CodexValues extends RuntimeValues {
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  readonly fence: Fence;
  readonly labels: Labels;
  readonly ref: Id;
  readonly requestIdentity: RequestIdentity;
  readonly account: Id;
  readonly quota: QuotaObservation;
  readonly capabilities: { readonly runsOn: "host"; readonly resume: true };
  readonly probeInput: SessionProbeRequest;
  readonly probeResult: SessionProbeResult;
  readonly sessionRef: CodexSessionRef;
}

export interface CodexRuntimeOptions {
  /** Absolute path of the installed program or of the link to it. */
  readonly program: string;
  /** The one model and effort this runtime starts. */
  readonly profile: SessionProfile;
  /** Every tool of the two servers: `mcp__factory__…` and `mcp__sandbox__…`. */
  readonly tools: readonly string[];
  /**
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the program's
   * environment. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** Longest one short question to the program may take. Default: 20 seconds. */
  readonly askTimeoutMs?: number;
}

/** The installed program and start settings. */
export type CodexPins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface CodexRuntime extends WorkerRuntime<CodexValues> {
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<CodexPins>;
  /** Reads the installed program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
  /** The reference that continues a thread this runtime saw start. It refuses any other ID. */
  sessionRef(nativeSessionId: string): CodexSessionRef;
}

export interface CodexHost {
  readonly launch?: typeof launch;
  readonly run?: typeof runBriefly;
  readonly answer?: typeof runBounded;
}

export function codexRuntime(options: CodexRuntimeOptions, host: CodexHost = {}): CodexRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools, EFFORTS));
  const { profile, tools } = settings;
  const { runToken, askTimeoutMs = 20_000 } = options;
  const readProgram = programReader(options.program, settings, askTimeoutMs, host.run);
  const pinsOf = ({ version, digest, configDigest }: Program): CodexPins => ({
    provider: "codex",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest,
    expectedTools: [...tools],
  });
  const started = new Map<string, { readonly ref: CodexSessionRef; readonly thread: Thread }>();

  const refOf = (nativeSessionId: string, spec: SessionSpec<CodexValues>, program: Program): CodexSessionRef => ({
    nativeSessionId,
    project: spec.project,
    assignment: spec.assignment,
    promptDigest: digestBytes(Buffer.from(spec.prompt)),
    cliVersion: program.version,
    cliDigest: program.digest,
    configDigest: program.configDigest,
  });

  const knownThread = (nativeSessionId: string) => {
    const known = started.get(nativeSessionId);
    if (known === undefined) throw new HostProblem("fatal", "session_unknown");
    return known;
  };

  const prepare = async (
    thread: Thread,
    given: SessionSpec<CodexValues>,
    expected?: Program,
  ): Promise<SessionHandle<CodexValues>> => {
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
    const program = expected ?? (await readProgram());
    return faults.handle(
      openSession<CodexValues>(
        {
          thread,
          profile,
          tools: own,
          program,
          readProgram,
          runDir: spec.runDir,
          rules: spec.prompt,
          urls,
          token: (signal) => faults.inward(() => receiveToken(runToken(spec.fence, signal), signal)),
          onStarted: (id) => started.set(id, { ref: refOf(id, spec, program), thread }),
          forget: () => {
            if (thread.id !== undefined) started.delete(thread.id);
          },
        },
        host.launch,
      ),
    );
  };

  return {
    provider: "codex",
    quietMs: QUIET_MS,
    capabilities: () => ({ runsOn: "host", resume: true }),
    pins: (signal) => faults.outward(async () => pinsOf(await readProgram(signal))),
    sessionRef: (id) => faults.outward(() => ({ ...knownThread(id).ref })),
    health: async () => {
      try {
        await readProgram();
        return { status: "ready", checkId: "codex.ready" };
      } catch {
        return { status: "unavailable", checkId: "codex.program_missing" };
      }
    },
    start: (spec) => faults.outward(() => prepare({ used: {} }, spec)),
    resume: (ref, spec) =>
      faults.outward(async () => {
        const { ref: known, thread } = knownThread(ref.nativeSessionId);
        const program = await readProgram();
        if (!isDeepStrictEqual(ref, known) || !isDeepStrictEqual(refOf(known.nativeSessionId, spec, program), known))
          throw new HostProblem("fatal", "session_changed");
        return prepare(thread, spec, program);
      }),
    pollQuota: (account) =>
      faults.outward(() =>
        readQuota(
          account,
          askTimeoutMs,
          async (signal) => {
            const program = await readProgram(signal);
            await confirmProgram(program, signal);
            return { path: program.path, home: await quotaHome() };
          },
          undefined,
          host.launch,
        ),
      ),
  };
}

export function createCodexProvider(host: CodexHost = {}): ProviderConnector<typeof codexRuntime> {
  return {
    id: "codex",
    title: "Codex",
    prices: codexPriceList,
    trace: { providerName: "openai", models: ["gpt-6-luna", "gpt-6-sol"] },
    install: "Run npm install -g @openai/codex.",
    signIn: "Run codex login.",
    find: (env) => findProgram("codex", env),
    models: (program, stop) => readModels(program, stop, host),
    ask: (program, question, timeout, stop) => askCodex(program, question, timeout, stop, host),
    quota: (program, stop) =>
      faults.outward(() =>
        readQuota(
          "codex",
          QUOTA_TIMEOUT_MS,
          async (signal) => {
            const { path } = await reviewerProgram(program, QUOTA_TIMEOUT_MS, signal, host.run);
            return { path, home: await quotaHome() };
          },
          stop,
          host.launch,
        ),
      ),
    open: (options, override = host) => codexRuntime(options, override),
  };
}
export const codexProvider = createCodexProvider();
