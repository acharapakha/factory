// Claude on the host: the program that is installed and logged in on this machine, started with its own tools off
// so that it acts only through the factory's tool servers.

import { randomUUID } from "node:crypto";
import {
  type AssignmentId,
  type Digest,
  type Fence,
  type Id,
  type Labels,
  type ProjectId,
  type QuotaObservation,
  type RequestIdentity,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateId,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  checkUrls,
  faultsOf,
  findProgram,
  HostProblem,
  type launch,
  receiveToken,
  type runBounded,
  type runBriefly,
  type ServerUrls,
  sameProgram,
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
import { claudePriceList } from "./prices.ts";
import { type Program, programReader } from "./program.ts";
import { askClaude } from "./question.ts";
import { readQuota } from "./quota.ts";
import { openSession } from "./session.ts";
import { ADAPTER_VERSION, fixSettings, isSessionId, type NativeSession } from "./settings.ts";

export { type ClaudeAccount, readClaudeAccount } from "./account.ts";
export { askClaude };

const faults = faultsOf(RuntimeFault);

/** It took up to five seconds. */
const QUOTA_TIMEOUT_MS = 20_000;

/** Everything a resume must share with the turn that opened the session. */
export interface ClaudeSessionRef {
  readonly nativeSessionId: string;
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  /** A session keeps the rules it began with. Other rules need a new session. */
  readonly promptDigest: Digest;
  readonly cliVersion: string;
  readonly cliDigest: Digest;
  readonly configDigest: Digest;
}

export interface ClaudeValues extends RuntimeValues {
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
  readonly sessionRef: ClaudeSessionRef;
}

export interface ClaudeRuntimeOptions {
  /** Absolute path of the installed program or of the link to it. */
  readonly program: string;
  /** The one model and effort this runtime starts. */
  readonly profile: SessionProfile;
  /** Every tool of the two servers, as the program names them: `mcp__factory__…` and `mcp__sandbox__…`. */
  readonly tools: readonly string[];
  /**
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the run
   * folder. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** The account whose login the installed program uses. Default: `host-login`. */
  readonly providerAccountRef?: Id;
  /** Longest one reading of the program's version may take. Default: 10 seconds. */
  readonly versionTimeoutMs?: number;
}

/** The installed program and start settings. */
export type ClaudePins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface ClaudeRuntime extends WorkerRuntime<ClaudeValues> {
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<ClaudePins>;
  /** Reads what is left of the installed program's plan. The host supplies the opaque reference for its login. */
  pollQuota(account: Id): Promise<QuotaObservation>;
  /** The reference that continues a session this runtime saw start. It refuses any other ID. */
  sessionRef(nativeSessionId: string): ClaudeSessionRef;
}

export interface ClaudeHost {
  readonly launch: typeof launch;
  readonly runBounded: typeof runBounded;
  readonly runBriefly: typeof runBriefly;
}

export function claudeRuntime(options: ClaudeRuntimeOptions, host?: ClaudeHost): ClaudeRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools));
  const { profile, tools } = settings;
  const account = String(options.providerAccountRef ?? "host-login");
  if (!validateId(account)) throw new RuntimeFault("fatal", "account_invalid");
  const { runToken, versionTimeoutMs = 10_000 } = options;
  const readProgram = programReader(options.program, versionTimeoutMs, host?.runBriefly);
  const started = new Map<string, ClaudeSessionRef>();

  const pinsOf = ({ version, digest }: Program): ClaudePins => ({
    provider: "claude",
    adapterVersion: ADAPTER_VERSION,
    cliVersion: version,
    cliDigest: digest,
    configDigest: settings.digest,
    expectedTools: [...tools],
  });

  const refOf = (nativeSessionId: string, spec: SessionSpec<ClaudeValues>, program: Program): ClaudeSessionRef =>
    Object.freeze({
      nativeSessionId,
      project: spec.project,
      assignment: spec.assignment,
      promptDigest: digestBytes(Buffer.from(spec.prompt)),
      cliVersion: program.version,
      cliDigest: program.digest,
      configDigest: settings.digest,
    });

  const sessionRef: ClaudeRuntime["sessionRef"] = (nativeSessionId) => {
    const ref = started.get(nativeSessionId);
    if (ref === undefined) throw new HostProblem("fatal", "session_unknown");
    return ref;
  };

  const prepare = async (
    native: NativeSession,
    given: SessionSpec<ClaudeValues>,
    expected?: Program,
  ): Promise<SessionHandle<ClaudeValues>> => {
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
      openSession(
        {
          native,
          profile,
          tools: own,
          account,
          runDir: spec.runDir,
          program,
          readProgram,
          content: async (signal) => ({
            rules: spec.prompt,
            urls,
            token: await faults.inward(() => receiveToken(runToken(spec.fence, signal), signal)),
          }),
          onStarted: (program) => started.set(native.id, refOf(native.id, spec, program)),
          forget: () => started.delete(native.id),
        },
        host?.launch,
      ),
    );
  };

  return {
    provider: "claude",
    capabilities: () => ({ runsOn: "host", resume: true }),
    pins: (signal) => faults.outward(async () => pinsOf(await readProgram(signal))),
    sessionRef: (id) => faults.outward(() => sessionRef(id)),
    health: async () => {
      try {
        await readProgram();
        return { status: "ready", checkId: "claude.ready" };
      } catch {
        return { status: "unavailable", checkId: "claude.program_missing" };
      }
    },
    pollQuota: (account) =>
      faults.outward(async () =>
        readQuota((await readProgram()).path, account, QUOTA_TIMEOUT_MS, undefined, host?.runBriefly),
      ),
    start: (spec) => faults.outward(() => prepare({ mode: "start", id: randomUUID() }, spec)),
    resume: (ref, spec) =>
      faults.outward(async () => {
        if (!isSessionId(ref.nativeSessionId)) throw new HostProblem("fatal", "session_id_invalid");
        const known = sessionRef(ref.nativeSessionId);
        const wanted = refOf(known.nativeSessionId, spec, {
          path: "",
          version: known.cliVersion,
          digest: known.cliDigest,
        });
        const same = (Object.keys(known) as (keyof ClaudeSessionRef)[]).every(
          (field) => ref[field] === known[field] && wanted[field] === known[field],
        );
        const program = await readProgram();
        if (!same || !sameProgram(program, { version: known.cliVersion, digest: known.cliDigest }))
          throw new HostProblem("fatal", "session_changed");
        return prepare({ mode: "resume", id: known.nativeSessionId }, spec, program);
      }),
  };
}

export function createClaudeProvider(
  host?: ClaudeHost,
): ProviderConnector<typeof claudeRuntime> & { readonly prices: typeof claudePriceList } {
  return {
    id: "claude",
    title: "Claude",
    prices: claudePriceList,
    trace: {
      providerName: "anthropic",
      models: ["haiku", "sonnet", "opus", "claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"],
    },
    fragmentedText: true,
    install: "Run npm install -g @anthropic-ai/claude-code.",
    signIn: "Run claude and enter /login.",
    find: (env) => findProgram("claude", env),
    models: (path, signal) => readModels(path, signal, host),
    ask: (path, question, timeout, signal) => askClaude(path, question, timeout, signal, host?.runBounded),
    quota: (path, signal) =>
      faults.outward(() => readQuota(path, "claude", QUOTA_TIMEOUT_MS, signal, host?.runBriefly)),
    open: (options) => claudeRuntime(options, host),
  };
}
export const claudeProvider = createClaudeProvider();
