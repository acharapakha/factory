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
  ShortQuestionOutcome,
  TurnExecution,
} from "@acharapakha/factory-contracts";
import type { ContainerRuntime } from "@acharapakha/factory-ports/container-runtime";
import type { TestRunner } from "@acharapakha/factory-ports/test-runner";
import type {
  HostCapabilities,
  Pins,
  HostRuntime as PortHostRuntime,
  Resume as PortResume,
  ProviderOpenOptions,
  QuestionFailure,
  SessionProfile,
} from "@acharapakha/factory-ports/worker-runtime";
import type { Workspace } from "@acharapakha/factory-ports/workspace";
import type { HostQuestions, TurnUsed } from "../../questions.ts";
import type { OutputHost } from "./output.ts";
import type { PushHost, PushInput } from "./push.ts";
import type { Sandbox } from "./workspace-tools/container.ts";

export interface ShortQuestion {
  readonly rules: string;
  readonly text: string;
  readonly name?: ShortQuestionOutcome["name"];
  /** Validate before accepting an attempt. Return the verdict without including any model text. */
  readonly accept?: (answer: string) => Promise<"yes" | "no" | "answered">;
  readonly onFailure?: (kind: QuestionFailure) => void;
  /** The commit that the question is about. */
  readonly revision?: string | undefined;
  /** Takes `goOn` once the question is answered, if its agent can be told more in the same conversation. */
  readonly conversation?: {
    goOn?: (text: string, timeoutMs: number, signal: AbortSignal) => Promise<string | undefined>;
  };
}

export type { Pins };
export type Resume = PortResume<AssemblyReceipt["projectId"], AssemblyReceipt["assignmentId"]>;
export interface Values {
  project: AssemblyReceipt["projectId"];
  assignment: AssemblyReceipt["assignmentId"];
  fence: Fence;
  labels: Labels;
  ref: string;
  requestIdentity: RequestIdentity;
  account: string;
  quota: QuotaObservation;
  capabilities: HostCapabilities;
  probeInput: SessionProbeRequest;
  probeResult: SessionProbeResult;
  sessionRef: Resume;
}
export type HostRuntime = PortHostRuntime<Values>;
export type ProgramPins = Pick<Pins, "cliVersion" | "cliDigest" | "adapterVersion" | "configDigest">;
export interface LaunchBinding extends ProgramPins {
  /** A host-private pin looked up with the item in the authenticated assembly. */
  environment?: Pick<SessionHostOptions, "image" | "containers"> & { brief: string };
  /** Where the item works, if that isn't what the project file says. It replaces the host's own proxy and machine. */
  place?: Pick<SessionHostOptions, "proxy" | "machine">;
  /** The project's commands for work that runs in no image, and so has no `environment`. */
  brief?: string;
  /** The build and test commands of the project's settings, which the host runs on a finished commit. */
  checkCommands?: readonly string[];
  itemId?: string;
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
export type SandboxHosts = readonly string[] | "any";
export type NpmRegistry = { readonly url: string; readonly credential: string; readonly privateNetwork: boolean };
export interface SessionHostOptions {
  /** Check profiles without recovering previous attempts or their usage. */
  readonly held?: boolean;
  pause?: (ms: number) => Promise<void>;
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
  createRuntime(options: Omit<ProviderOpenOptions<Fence>, "program">): HostRuntime;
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
  /**
   * Enforce workspace limits even when paths change, keep scratch private and give each sandbox a private TMPDIR.
   * Commands in both the writer and the reader may read the skills folder but never change it.
   */
  machine?: {
    open(options: {
      workspace: string;
      skills: string;
      scratch: string;
      /** Opens a reader with read-only access to workspace and kept, writes only in its own TMPDIR and no network. */
      kept?: string;
      env: Readonly<Record<string, string>>;
      proxyPort?: number;
    }): Promise<{ runtime: Required<Sandbox["runtime"]>; containerId: string }>;
    /**
     * Find and end the writer's and any reader's processes by scratch path alone, even after restart.
     * Return true only when none remain, including when none ever started.
     */
    end(scratch: string): Promise<boolean>;
  };
  /** Both places, so that recovery can end what a run left in the one that isn't the host's own. */
  places?: Readonly<Record<"sandbox" | "machine", Pick<SessionHostOptions, "proxy" | "machine">>>;
  workspace: Workspace;
  /** Dedicated to this host. Install observeTurns in the worker before sending it turns. */
  observer?: Parameters<typeof import("./observer.ts").observations>[0];
  /** Synchronous handoff only. The runner owns redaction and export outside the turn. */
  tracing?: {
    protect(...values: string[]): () => void;
    start(
      turn: Pick<TurnExecution, "logicalTurn" | "fence">,
      provider: string,
      model: string,
    ): (failed: boolean) => void;
  };
  proxy?: { settingsFile: string } & ({ containerId: string } | { port: number });
  repository(id: string): Promise<{ path: string; hosts: SandboxHosts; npmRegistry?: NpmRegistry }>;
  skill(id: string, digest: string): Promise<readonly { path: string; bytes: Uint8Array; executable: boolean }[]>;
  readLaunch(receipt: AssemblyReceipt): Promise<LaunchBinding>;
  readTurn(execution: TurnExecution): Promise<{ execution: TurnExecution; content: unknown }>;
  /**
   * Verify that the request's fence is live and that `originalAttemptId` is the attempt that held the turn, then
   * return what is stored about its presentation. `undefined`: the turn was never presented.
   */
  original(request: JournalRequest): Promise<Pick<TurnExecution, "batchId" | "turnContentDigest"> | undefined>;
  binding(request: BindRunTokenRequest): Promise<"bound" | "unbound" | "attempt_superseded">;
  output(receipt: AssemblyReceipt): Omit<OutputHost, "activeValues" | "projectId" | "contain" | "quarantine"> &
    Pick<PushHost, "scanner" | "runGit"> & {
      rotated(): readonly Uint8Array[];
      contain(reason: Parameters<OutputHost["contain"]>[0] | "secret_detected"): Promise<void>;
    };
  facts(execution: TurnExecution): Promise<TurnFacts>;
  committedRound?: NonNullable<HostQuestions["committedRound"]>;
  recordConversation?: NonNullable<HostQuestions["recordConversation"]>;
  /** Whether another direct remark is waiting. Confirm the remarks in this invocation after model activity. */
  checkRemarks?(execution: TurnExecution, reached?: true): Promise<boolean>;
  /** The handoffs among these that can still be shown. */
  handoffs: NonNullable<HostQuestions["handoffs"]>;
  /** Stores what a short question left at once, since its turn can still be lost. */
  keepQuestion: NonNullable<HostQuestions["keepQuestion"]>;
  used(usage: TurnUsed): Promise<true>;
  /** Asked before a review is repeated in its turn. */
  allowance: NonNullable<HostQuestions["allowance"]>;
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
    open(repository: string, itemId: string): Promise<TestRunner>;
  };
  /** One short turn of a small model without tools. Nothing comes back if it failed. Without this no such look is taken. */
  ask?(question: ShortQuestion, timeoutMs: number, signal: AbortSignal): Promise<string | undefined>;
  split?: HostQuestions["split"];
  pendingSplit?: HostQuestions["pendingSplit"];
  roundScope?: HostQuestions["roundScope"];
  /** Keeps a checked review or research result in the project's file store. The journal covers its digest. */
  keepArtifact(bytes: Uint8Array): Promise<void>;
  /** A live notice for the owner, separate from advice about the program. */
  progress(line: string): void;
  /** Logs the tools supplied to a program invocation. */
  logToolInventory?(line: string): void;
  /** `next` tells the owner in plain words what happened and what to do. A failed check of the program always has it. */
  report(code: string, next?: string): void;
}
