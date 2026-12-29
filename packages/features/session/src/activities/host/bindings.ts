import type { Worker } from "node:worker_threads";
import type {
  AssemblyReceipt,
  BindRunTokenRequest,
  ChangeSummary,
  Digest,
  FailureObservations,
  Fence,
  JournalRequest,
  Labels,
  QuotaObservation,
  RequestIdentity,
  SessionProbeRequest,
  SessionProbeResult,
  TurnExecution,
} from "@acharapakha/factory-contracts";
import type { ContainerRuntime } from "@acharapakha/factory-ports/container-runtime";
import type { TestRunner } from "@acharapakha/factory-ports/test-runner";
import type {
  SessionHandle,
  SessionProfile,
  SessionSpec,
  WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import type { Workspace } from "@acharapakha/factory-ports/workspace";
import type { JoinedCopy, TurnUsed } from "../../questions.ts";
import type { OutputHost } from "./output.ts";
import type { PushHost, PushInput } from "./push.ts";

export type Pins = Pick<
  SessionProbeRequest,
  "provider" | "adapterVersion" | "cliVersion" | "cliDigest" | "configDigest" | "expectedTools"
>;
export interface Resume {
  readonly nativeSessionId: string;
  readonly project: AssemblyReceipt["projectId"];
  readonly assignment: AssemblyReceipt["assignmentId"];
  readonly promptDigest: Digest;
  readonly cliVersion: string;
  readonly cliDigest: Digest;
  readonly configDigest: Digest;
}
export interface Values {
  project: AssemblyReceipt["projectId"];
  assignment: AssemblyReceipt["assignmentId"];
  fence: Fence;
  labels: Labels;
  ref: string;
  requestIdentity: RequestIdentity;
  account: string;
  quota: QuotaObservation;
  capabilities: { runsOn: "host"; resume: boolean };
  probeInput: SessionProbeRequest;
  probeResult: SessionProbeResult;
  sessionRef: unknown;
}
export interface HostRuntime extends Omit<WorkerRuntime<Values>, "resume"> {
  resume(ref: Resume, spec: SessionSpec<Values>): Promise<SessionHandle<Values>>;
  pins(signal?: AbortSignal): Promise<Pins>;
  /** Required when the runtime advertises resume support. */
  sessionRef?(id: string): Resume;
}
export type ProgramPins = Pick<Pins, "cliVersion" | "cliDigest" | "adapterVersion" | "configDigest">;
export interface LaunchBinding extends ProgramPins {
  receipt: AssemblyReceipt;
  content: unknown;
  profileId: string;
  factoryTools: readonly string[];
}
export interface TurnFacts {
  stagedRequests: RequestIdentity[];
  failureObservations: FailureObservations;
  waiting?: boolean;
}
export interface SessionHostOptions {
  /** Resident sessions, including preparation and cleanup. Defaults to one. */
  maxSessions?: number;
  /** Private local storage. Never mounted in a sandbox. */
  root: string;
  /** Stable runner ID, unique among hosts using this root. */
  hostId: string;
  projectId: string;
  profiles: Readonly<Record<string, SessionProfile & { provider: string; providerAccountRef: string }>>;
  accountKind: string;
  accountEmails: readonly string[];
  gatewayUrl: string;
  factoryTools: readonly string[];
  /** Whether to join assistant text pieces from this provider before publishing. Defaults to whole messages. */
  fragmentedText?(provider: string): boolean;
  onInvalidated?(profileId: string): void;
  createRuntime(options: {
    provider: string;
    profile: SessionProfile;
    providerAccountRef: string;
    tools: readonly string[];
    checkFolder: string;
    onHostTool(): void;
    /** Wait for the binding, then run the local program check to release the token. */
    runToken(fence: Fence, signal: AbortSignal): Promise<() => Promise<string>>;
  }): HostRuntime;
  containers: Pick<
    ContainerRuntime,
    | "createNetwork"
    | "inspectNetwork"
    | "connectNetwork"
    | "disconnectNetwork"
    | "removeNetwork"
    | "createSandbox"
    | "start"
    | "stop"
    | "remove"
    | "wait"
    | "exec"
    | "listManaged"
    | "inspectImage"
  >;
  image: string;
  workspace: Workspace;
  /** Dedicated to this host. Install observeTurns in the worker before sending it turns. */
  observer?: Worker;
  /** Synchronous handoff only. The runner owns redaction and export outside the turn. */
  tracing?: {
    protect(...values: string[]): () => void;
    start(
      turn: Pick<TurnExecution, "logicalTurn" | "fence">,
      provider: string,
      model: string,
    ): (failed: boolean) => void;
  };
  proxy?: { containerId: string; settingsFile: string };
  repository(id: string): Promise<{ path: string; hosts: readonly string[] }>;
  skill(id: string, digest: string): Promise<readonly { path: string; bytes: Uint8Array; executable: boolean }[]>;
  joins?(receipt: AssemblyReceipt): Promise<JoinedCopy[]>;
  readLaunch(receipt: AssemblyReceipt): Promise<LaunchBinding>;
  readTurn(execution: TurnExecution): Promise<{ execution: TurnExecution; content: unknown }>;
  /**
   * Verify that the request's fence is live and that `originalAttemptId` is the attempt that held the turn, then
   * return what is stored about its presentation. `undefined`: the turn was never presented.
   */
  original(request: JournalRequest): Promise<Pick<TurnExecution, "batchId" | "turnContentDigest"> | undefined>;
  binding(request: BindRunTokenRequest): Promise<"bound" | "unbound" | "attempt_superseded">;
  output(receipt: AssemblyReceipt): Omit<OutputHost, "activeValues" | "projectId" | "contain" | "quarantine"> &
    Pick<PushHost, "scanner"> & {
      rotated(): readonly Uint8Array[];
      contain(reason: Parameters<OutputHost["contain"]>[0] | "secret_detected"): Promise<void>;
    };
  facts(execution: TurnExecution): Promise<TurnFacts>;
  used(usage: TurnUsed): Promise<true>;
  policy(
    execution: TurnExecution,
    head: string,
  ): Promise<
    Omit<PushInput, "baseRevision" | "headRevision" | "repository" | "runPath" | "mirrorPath" | "sourceBranch">
  >;
  stage(
    journalId: string,
    summary: ChangeSummary,
    diff: Uint8Array,
    mirrorPath: string,
    summaryDigest: Digest,
  ): Promise<void>;
  reproduction?: {
    read(digest: Digest): Promise<Uint8Array | undefined>;
    open(repository: string): Promise<TestRunner>;
  };
  /** One short turn of a small model without tools. Nothing comes back if it failed. Without this no such look is taken. */
  ask?(
    question: { readonly rules: string; readonly text: string },
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  /** Keeps a checked review or research result in the project's file store. The journal covers its digest. */
  keepArtifact(bytes: Uint8Array): Promise<void>;
  /** A live notice for the owner, separate from advice about the program. */
  progress(line: string): void;
  /** `next` tells the owner in plain words what happened and what to do. A failed check of the program always has it. */
  report(code: string, next?: string): void;
}
