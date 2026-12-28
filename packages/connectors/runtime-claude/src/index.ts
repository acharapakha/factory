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
  type SessionHandle,
  type SessionProfile,
  type SessionSpec,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { runCheck } from "./check.ts";
import { confirmProgram, type Program, programReader } from "./program.ts";
import { openSession } from "./session.ts";
import { ADAPTER_VERSION, fixSettings, isSessionId, type NativeSession } from "./settings.ts";

export { type ClaudeAccount, readClaudeAccount } from "./account.ts";
export { askClaude } from "./question.ts";

const faults = faultsOf(RuntimeFault);

/** What a new project runs this program with unless somebody chooses otherwise. */
export const CLAUDE_RECOMMENDED = { model: "claude-opus-5-6", effort: "high" } as const;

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
  /** A folder of this user, closed to others, where the check works. */
  readonly checkFolder: string;
  /** Notify the host when a turn loses the pass. */
  onHostTool?(): void;
  /**
   * The token of the run this fence names. It is asked for at the start of a turn and goes only into the run
   * folder. The signal says that the turn no longer needs it.
   * A host that needs a local check returns a function that checks and releases the token.
   */
  readonly runToken: (fence: Fence, signal: AbortSignal) => Promise<string | (() => Promise<string>)>;
  /** The account whose login the installed program uses. Default: `host-login`. */
  readonly providerAccountRef?: Id;
  /** Longest the whole check may take. Default: 3 minutes. */
  readonly checkTimeoutMs?: number;
  /** Longest one reading of the program's version may take. Default: 10 seconds. */
  readonly versionTimeoutMs?: number;
}

/** What a check request must name, and what a passed check is bound to. */
export type ClaudePins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface ClaudeRuntime extends WorkerRuntime<ClaudeValues> {
  /** Reads the installed program afresh. */
  pins(signal?: AbortSignal): Promise<ClaudePins>;
  /** The reference that continues a session this runtime saw start. It refuses any other ID. */
  sessionRef(nativeSessionId: string): ClaudeSessionRef;
}

export function claudeRuntime(options: ClaudeRuntimeOptions): ClaudeRuntime {
  const settings = faults.outward(() => fixSettings(options.profile, options.tools));
  const { profile, tools } = settings;
  const account = String(options.providerAccountRef ?? "host-login");
  if (!validateId(account)) throw new RuntimeFault("fatal", "account_invalid");
  const { checkFolder, runToken, checkTimeoutMs = 180_000, versionTimeoutMs = 10_000 } = options;
  const readProgram = programReader(options.program, versionTimeoutMs);
  /** The program that passed the newest check. In memory: a restarted worker checks again. */
  let pass: Program | undefined;
  /** Counts what makes an older check worthless: a newer one, or a tool of the host that answered. */
  let generation = 0;
  let lastCheck: Promise<unknown> = Promise.resolve();
  /** The sessions that started here, with what they started with. In memory too. */
  const started = new Map<string, ClaudeSessionRef>();

  const withdraw = () => {
    generation += 1;
    pass = undefined;
    return generation;
  };

  const checkedProgram = async (expected?: Program, signal?: AbortSignal): Promise<Program> => {
    const program = await readProgram(signal);
    if (!sameProgram(program, pass) || (expected !== undefined && !sameProgram(program, expected)))
      throw new HostProblem("fatal", "check_missing");
    return program;
  };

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
      throw new HostProblem("fatal", "profile_not_checked");
    if (spec.prompt.trim() === "") throw new HostProblem("fatal", "prompt_missing");
    // Fewer tools than were checked are less power, so the pass still covers the session.
    const own = spec.tools ?? tools;
    if (own.length === 0 || !own.every((tool) => tools.includes(tool)))
      throw new HostProblem("fatal", "tools_not_checked");
    const urls: ServerUrls = { factory: spec.gatewayUrl, sandbox: spec.workspaceToolsUrl };
    checkUrls(urls);
    const checked = await checkedProgram(expected);
    return faults.handle(
      openSession({
        native,
        profile,
        tools: own,
        account,
        runDir: spec.runDir,
        program: (signal) => checkedProgram(checked, signal),
        stillChecked: () => {
          if (!sameProgram(checked, pass)) throw new HostProblem("fatal", "check_missing");
        },
        content: async (signal) => ({
          rules: spec.prompt,
          urls,
          token: await faults.inward(() => receiveToken(runToken(spec.fence, signal), signal)),
        }),
        onStarted: (program) => started.set(native.id, refOf(native.id, spec, program)),
        onHostTool: () => {
          withdraw();
          started.delete(native.id);
          options.onHostTool?.();
        },
      }),
    );
  };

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
      const findings = await runCheck({ program, profile, tools, folder: checkFolder, signal });
      const outcome = outcomeOf(findings, tools);
      // An update during the check: what ran at its start is then not what is installed now.
      if (outcome === "isolated") {
        await confirmProgram(program, signal);
        if (!sameProgram(await readProgram(signal), program)) throw new HostProblem("fatal", "program_changed");
      }
      // A newer request came meanwhile, or a session showed that the check no longer holds.
      if (own !== generation) return { ...answer, outcome: "inconclusive" };
      if (outcome === "isolated") pass = program;
      const at = new Date().toISOString();
      return { ...answer, outcome, evidence: { ...pins, projectId, profileId, probeGeneration, at, ...findings } };
    } catch (error) {
      if (signal.aborted && !isLeftBehind(error)) return { ...answer, outcome: "timeout" };
      if (error instanceof HostProblem) throw error;
      return { ...answer, outcome: "inconclusive" };
    }
  };

  return {
    provider: "claude",
    capabilities: () => ({ runsOn: "host", resume: true }),
    pins: (signal) => faults.outward(async () => pinsOf(await readProgram(signal))),
    sessionRef: (id) => faults.outward(() => sessionRef(id)),
    health: async () => {
      try {
        return sameProgram(await readProgram(), pass)
          ? { status: "ready", checkId: "claude.checked" }
          : { status: "unavailable", checkId: "claude.check_missing" };
      } catch {
        return { status: "unavailable", checkId: "claude.program_missing" };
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
