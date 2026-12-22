// Claude on the host: the program that is installed and logged in on this machine, started with its own tools off
// so that it acts only through the factory's tool servers.

import { randomUUID } from "node:crypto";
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
  RuntimeFault,
  type RuntimeValues,
  type SessionHandle,
  type SessionProfile,
  type SessionSpec,
  type WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { outcomeOf, runCheck } from "./check.ts";
import { type Program, programReader } from "./program.ts";
import { openSession, sameNames } from "./session.ts";
import {
  ADAPTER_VERSION,
  checkSettings,
  checkUrls,
  isSessionId,
  type NativeSession,
  type ServerUrls,
  settingsDigest,
} from "./settings.ts";

/** Everything a resume must share with the turn that opened the session. */
export interface ClaudeSessionRef {
  readonly nativeSessionId: string;
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  /** The program keeps the first prompt of a session, so another one would be ignored without a word. */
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
  /** The token of the run this fence names. It is asked for at the start of a turn and goes only into the run folder. */
  readonly runToken: (fence: Fence) => Promise<string>;
  /** Longest the whole check may take. Default: 3 minutes. */
  readonly checkTimeoutMs?: number;
}

/** What a check request must name, and what a passed check is bound to. */
export type ClaudePins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;

export interface ClaudeRuntime extends WorkerRuntime<ClaudeValues> {
  /** Reads the installed program afresh. */
  pins(): Promise<ClaudePins>;
  /** The reference that continues the session `nativeSessionId`, which `spec` opened with the program installed now. */
  sessionRef(nativeSessionId: string, spec: SessionSpec<ClaudeValues>): Promise<ClaudeSessionRef>;
}

export function claudeRuntime(options: ClaudeRuntimeOptions): ClaudeRuntime {
  const { profile, tools } = options;
  checkSettings(profile, tools);
  const configDigest = settingsDigest(profile, tools);
  const readProgram = programReader(options.program);
  /** Digests of programs that passed with these settings. In memory: a restarted worker checks again. */
  const passed = new Set<Digest>();

  const checkedProgram = async (expected?: Digest): Promise<Program> => {
    const program = await readProgram();
    if (!passed.has(program.digest) || (expected !== undefined && program.digest !== expected))
      throw new RuntimeFault("fatal", "check_missing");
    return program;
  };

  const pins = async (): Promise<ClaudePins> => {
    const { version, digest } = await readProgram();
    return {
      provider: "claude",
      adapterVersion: ADAPTER_VERSION,
      cliVersion: version,
      cliDigest: digest,
      configDigest,
      expectedTools: [...tools],
    };
  };

  const sessionRef: ClaudeRuntime["sessionRef"] = async (nativeSessionId, spec) => {
    const { version, digest } = await readProgram();
    return {
      nativeSessionId,
      project: spec.project,
      assignment: spec.assignment,
      promptDigest: digestBytes(Buffer.from(spec.prompt)),
      cliVersion: version,
      cliDigest: digest,
      configDigest,
    };
  };

  const prepare = async (
    native: NativeSession,
    spec: SessionSpec<ClaudeValues>,
  ): Promise<SessionHandle<ClaudeValues>> => {
    if (spec.profile.model !== profile.model || spec.profile.effort !== profile.effort)
      throw new RuntimeFault("fatal", "profile_not_checked");
    if (spec.prompt.trim() === "") throw new RuntimeFault("fatal", "prompt_missing");
    const urls: ServerUrls = { factory: spec.gatewayUrl, sandbox: spec.workspaceToolsUrl };
    checkUrls(urls);
    const { digest } = await checkedProgram();
    return openSession<ClaudeValues>({
      native,
      profile,
      tools,
      runDir: spec.runDir,
      program: () => checkedProgram(digest),
      content: async () => ({ rules: spec.prompt, urls, token: await options.runToken(spec.fence) }),
    });
  };

  return {
    provider: "claude",
    capabilities: () => ({ runsOn: "host", resume: true }),
    pins,
    sessionRef,
    health: async () => {
      try {
        const { digest } = await readProgram();
        return passed.has(digest)
          ? { status: "ready", checkId: "claude.checked" }
          : { status: "unavailable", checkId: "claude.check_missing" };
      } catch {
        return { status: "unavailable", checkId: "claude.program_missing" };
      }
    },
    probe: async (request) => {
      const program = await readProgram();
      const own = await pins();
      if (
        request.provider !== own.provider ||
        request.adapterVersion !== own.adapterVersion ||
        request.cliVersion !== own.cliVersion ||
        request.cliDigest !== own.cliDigest ||
        request.configDigest !== own.configDigest ||
        !sameNames(own.expectedTools, request.expectedTools)
      )
        throw new RuntimeFault("fatal", "check_request_mismatch");
      // An earlier pass doesn't outlive a new check that fails.
      passed.delete(program.digest);
      const { requestId, projectId, profileId, probeGeneration } = request;
      const answer = { requestId, projectId, profileId, probeGeneration };
      const signal = AbortSignal.timeout(options.checkTimeoutMs ?? 180_000);
      try {
        const findings = await runCheck({ program, profile, tools, folder: options.checkFolder, signal });
        const outcome = outcomeOf(findings, tools);
        if (outcome === "isolated") passed.add(program.digest);
        const at = new Date().toISOString();
        return { ...answer, outcome, evidence: { ...own, projectId, profileId, probeGeneration, at, ...findings } };
      } catch (error) {
        if (signal.aborted) return { ...answer, outcome: "timeout" };
        if (error instanceof RuntimeFault) throw error;
        return { ...answer, outcome: "inconclusive" };
      }
    },
    start: (spec) => prepare({ mode: "start", id: randomUUID() }, spec),
    resume: async (ref, spec) => {
      if (!isSessionId(ref.nativeSessionId)) throw new RuntimeFault("fatal", "session_id_invalid");
      const now = await sessionRef(ref.nativeSessionId, spec);
      const same = (Object.keys(now) as (keyof ClaudeSessionRef)[]).every((field) => ref[field] === now[field]);
      if (!same) throw new RuntimeFault("fatal", "session_changed");
      return prepare({ mode: "resume", id: ref.nativeSessionId }, spec);
    },
  };
}
