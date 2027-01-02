// The worker-runtime port: one provider's coding agent run as a session, one turn at a time.
// No imports: ports have no runtime dependencies. The wire values the port carries (fences,
// identifiers, labels, quota readings and the capability and probe projections) are slots in
// `RuntimeValues`; the feature and each connector bind them to the generated contract types.

/** The wire values the port carries and does not define. Each slot is bound by the user of the port. */
export interface RuntimeValues {
  readonly project: unknown;
  readonly assignment: unknown;
  /** The full attempt fence. */
  readonly fence: unknown;
  readonly labels: unknown;
  /** An opaque reference: an assembly, an authority ceiling, a batch, a message, an objective or a schema. */
  readonly ref: unknown;
  /** The identity of one staged request. */
  readonly requestIdentity: unknown;
  /** The account a provider quota belongs to. */
  readonly account: unknown;
  /** A validated quota reading. */
  readonly quota: unknown;
  /** The capability facts a runtime declares. */
  readonly capabilities: unknown;
  readonly probeInput: unknown;
  readonly probeResult: unknown;
  /** An opaque runner lookup of an existing session; the connector compares every field it binds before a resume. */
  readonly sessionRef: unknown;
}

/** The provider a runtime drives, for example `claude`. */
export type ProviderId = string;

/** A code that names a cause and carries no detail: lower-case words joined by `_`, at most 64 characters. */
export const REASON_CODE = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * How a failure is classed. The same four classes close a refusal before streaming ({@link RuntimeFault})
 * and a terminal `error` event.
 * - `transient`: a recoverable loss.
 * - `auth`: the login is unavailable.
 * - `adapter_incompatible`: the protocol is not the pinned one.
 * - `fatal`: a non-retryable invocation.
 */
export type RuntimeErrorClass = "transient" | "auth" | "adapter_incompatible" | "fatal";

/** Every {@link RuntimeErrorClass}, for validators and tests. */
export const RUNTIME_ERROR_CLASSES: readonly RuntimeErrorClass[] = [
  "transient",
  "auth",
  "adapter_incompatible",
  "fatal",
];

/**
 * The one failure a runtime throws before it streams: a class and a fixed reason code. The message is the
 * code; no raw output of the provider's program reaches it.
 */
export class RuntimeFault extends Error {
  readonly errorClass: RuntimeErrorClass;
  readonly reason: string;
  /** A failed close has no process or folder it can retry. The owner must check the host. */
  readonly requiresHostCheck: boolean;

  constructor(errorClass: RuntimeErrorClass, reason: string, requiresHostCheck = false) {
    if (!REASON_CODE.test(reason)) throw new RangeError("a runtime fault reason must be a fixed code");
    super(reason);
    this.name = "RuntimeFault";
    this.errorClass = errorClass;
    this.reason = reason;
    this.requiresHostCheck = requiresHostCheck;
  }
}

/** Local readiness and a safe check ID. It confers no scheduling authority. */
export interface RuntimeHealth {
  readonly status: "ready" | "unavailable";
  readonly checkId: string;
}

/** The workspace a session sees: an isolated clone at a runner-selected container path, or none. */
export type SessionWorkspace = { readonly kind: "clone"; readonly path: string } | { readonly kind: "none" };

/** The model and effort a session runs with. */
export interface SessionProfile {
  readonly model: string;
  readonly effort: string;
}

/**
 * The CLI starts or resumes on the host. Only the workspace path is inside the container.
 * Login material and the run token stay out of this spec.
 */
export interface SessionSpec<V extends RuntimeValues> {
  readonly project: V["project"];
  readonly assignment: V["assignment"];
  readonly fence: V["fence"];
  /** The immutable assembly this session runs. */
  readonly assembly: V["ref"];
  readonly workspace: SessionWorkspace;
  /** Private working directory on the host for this run. */
  readonly runDir: string;
  /** Compiled rules and skill index supplied to the CLI. */
  readonly prompt: string;
  /** The one gateway tool URL. */
  readonly gatewayUrl: string;
  /** Local tool server for operations inside this run's container. */
  readonly workspaceToolsUrl: string;
  readonly profile: SessionProfile;
  /** The original authority ceiling. */
  readonly ceiling: V["ref"];
  /** The configured tools that this session gets, when it is not all of them. A name outside the configured list is refused. */
  readonly tools?: readonly string[];
}

/** One message as presented to the model, in presentation order. */
export interface PresentedMessage<V extends RuntimeValues> {
  readonly id: V["ref"];
  readonly labels: V["labels"];
  readonly body: string;
}

/** What one turn is given. The project and assignment come from the session, never from here. */
export interface TurnInput<V extends RuntimeValues> {
  readonly sequence: number;
  /** The batch marker, carried apart from the message text. */
  readonly batch: V["ref"];
  readonly objective: { readonly ref: V["ref"]; readonly text: string };
  readonly messages: readonly PresentedMessage<V>[];
  /** Whether the input may already have reached the model in an earlier attempt. */
  readonly possiblySeen: boolean;
  /** Staged requests an earlier attempt gave up. */
  readonly abandoned?: readonly V["requestIdentity"][];
  readonly outputSchema?: V["ref"];
}

/** Running totals for one invocation. Each snapshot replaces the preceding one. */
export type TokenCounts = Omit<Extract<RuntimeEvent<RuntimeValues>, { type: "usage" }>, "type" | "quality">;
export type UsageReport = (counts: TokenCounts) => Promise<void>;

/** Why a turn stopped normally. */
export type StopReason = "end" | "waiting" | "max_steps";

/** The events of one turn. Text is untrusted; a tool event is a record, never a request to act. */
export type RuntimeEvent<V extends RuntimeValues> =
  | { readonly type: "session.started"; readonly nativeSessionId: string; readonly cliVersion: string }
  /** Model activity without content. Only resets the silence timer. */
  | { readonly type: "working" }
  /** `dropped`: no part of the answer. The host only searches it for protected values, and shows it to nobody. */
  // `message`: the texts and calls with the same one belong to one message. Without it a text is a whole message.
  // `commentary`: the provider marks the text as said during the work, so it is no final answer.
  | {
      readonly type: "assistant.text";
      readonly text: string;
      readonly dropped?: true;
      readonly message?: string;
      readonly commentary?: true;
    }
  | { readonly type: "tool.requested"; readonly tool: string; readonly callId: string; readonly message?: string }
  | {
      readonly type: "tool.completed";
      readonly tool: string;
      readonly callId: string;
      readonly status: "ok" | "denied" | "error";
    }
  // A measurement the provider did not report is absent, never zero.
  | {
      readonly type: "usage";
      /** Total input, including cache reads and writes. */
      readonly inputTokens?: number;
      readonly outputTokens?: number;
      /** Input read from the cache. */
      readonly cachedTokens?: number;
      /** Input written to the cache. */
      readonly cacheWriteTokens?: number;
      readonly quality: "exact" | "upper_bound" | "estimated";
    }
  | { readonly type: "rate_limit_observed"; readonly observation: V["quota"] }
  | { readonly type: "turn.completed"; readonly stopReason: StopReason }
  | {
      readonly type: "turn.limit";
      readonly kind: "rate" | "quota";
      /** An instant in its one wire spelling, or null when the provider named none. */
      readonly resetsAt: string | null;
      readonly detail: string;
    }
  | { readonly type: "error"; readonly errorClass: RuntimeErrorClass; readonly detail: string };

/** The three events that end a turn: exactly one comes last. */
export const TERMINAL_EVENTS = ["turn.completed", "turn.limit", "error"] as const;

/** Why a handle is interrupted. */
export type InterruptReason = "stop" | "cancel" | "fence" | "deadline";

/**
 * One session. It takes one turn: a second `turn`, or `turn` after `close`, fails closed. Breaking out of the
 * iteration stops the turn and cleans up. `interrupt` and `close` are idempotent, also after the process exits.
 */
export interface SessionHandle<V extends RuntimeValues> {
  /**
   * Yields the turn's events: `session.started` first, exactly one terminal event last, then ends. A refusal
   * before the session opens is one `turn.limit` or `error` event alone.
   */
  turn(input: TurnInput<V>): AsyncIterable<RuntimeEvent<V>>;
  /** Ask for running counts before starting. Returns an opaque checkpoint for rereading the native record. */
  measureUsage?(report: UsageReport): Promise<string | undefined>;
  interrupt(reason: InterruptReason): Promise<void>;
  /** Ask the open invocation to yield for an owner remark and keep reading its output. */
  pauseForRemark?(): boolean;
  close(): Promise<void>;
  /** True only when it is certain that nothing of the input left, so the turn used no tokens. Absent: nobody knows. */
  unsent?(): boolean;
  /** True once part of the program's output was not read or not understood, so nobody could search all of it. */
  unread?(): boolean;
  /** The child handle's identity and exit state. Undefined before launch or when the runtime cannot observe it. */
  processInfo?(): { readonly pid: number; readonly startedAt: number; readonly alive: boolean } | undefined;
}

/**
 * A provider's runtime. Methods reject with a {@link RuntimeFault} only; a failure while streaming is a terminal
 * `error` event. Neither carries raw output of the provider's program.
 */
export interface WorkerRuntime<V extends RuntimeValues> {
  readonly provider: ProviderId;
  /** How long the program can work without any event before it counts as stuck. It can only lengthen the host's own limit. */
  readonly quietMs?: number;
  capabilities(): V["capabilities"];
  health(): Promise<RuntimeHealth>;
  /** Only runtimes that require a preflight check implement this. */
  probe?(input: V["probeInput"]): Promise<V["probeResult"]>;
  /** Prepares a new session identity. Sends nothing to the model. */
  start(spec: SessionSpec<V>): Promise<SessionHandle<V>>;
  /**
   * Validates an existing session identity and prepares it. Sends nothing to the model.
   * A runtime declaring `resume: false` rejects with a fatal `resume_unsupported` fault.
   */
  resume(ref: V["sessionRef"], spec: SessionSpec<V>): Promise<SessionHandle<V>>;
  /** Read more counts for the same invocation, including after its host restarts. */
  readUsage?(checkpoint: string): Promise<TokenCounts | undefined>;
  /** Reads an account's quota; absent when the provider has no such reading. */
  pollQuota?(account: V["account"]): Promise<V["quota"] | null>;
}

/** The installed program and its start settings, read afresh by pins(). */
export interface Pins {
  provider: ProviderId;
  adapterVersion: string;
  cliVersion: string;
  cliDigest: `sha256:${string}`;
  configDigest: `sha256:${string}`;
  expectedTools: string[];
}

/** What must match the turn that opened a native session. */
export interface Resume<Project = string, Assignment = string> {
  readonly nativeSessionId: string;
  readonly project: Project;
  readonly assignment: Assignment;
  readonly promptDigest: `sha256:${string}`;
  readonly cliVersion: Pins["cliVersion"];
  readonly cliDigest: Pins["cliDigest"];
  readonly configDigest: Pins["configDigest"];
  /** Cumulative token counters, if the program measures the whole conversation. */
  readonly usage?: Readonly<Record<string, number>>;
}

export interface HostCapabilities<CanResume extends boolean = boolean> {
  readonly runsOn: "host";
  readonly resume: CanResume;
}

export interface HostRuntimeValues extends RuntimeValues {
  readonly project: string;
  readonly assignment: string;
  readonly fence: { readonly runId: string; readonly attemptId: string; readonly generation: number };
  readonly account: string;
  readonly capabilities: HostCapabilities;
  readonly sessionRef: Resume;
}

export interface HostRuntime<V extends HostRuntimeValues = HostRuntimeValues> extends WorkerRuntime<V> {
  pins(signal?: AbortSignal): Promise<Pins>;
  /** Required when capabilities().resume is true. */
  sessionRef?(id: string): V["sessionRef"];
  /** The trusted runner may authorize an updated prompt after checking the rest of the session binding. */
  restore?(ref: V["sessionRef"], spec: SessionSpec<V>, updatePrompt?: true): Promise<SessionHandle<V>>;
}

/** The runner waits for the binding, then the returned function checks and releases the token. */
export type RunToken<Fence, Token = () => Promise<string>> = (fence: Fence, signal: AbortSignal) => Promise<Token>;

/** The program settings passed both during project setup and by the runner. */
export interface ProviderProgramOptions<Fence = HostRuntimeValues["fence"]> {
  /** Absolute path of the installed program or of the link to it. */
  readonly program: string;
  readonly profile: SessionProfile;
  /** Configured tool names, with their mcp__factory__ or mcp__sandbox__ prefix. */
  readonly tools: readonly string[];
  /** Call only at turn launch, with the session's fence and the turn's cancellation signal. */
  readonly runToken: RunToken<Fence>;
}

/** Additional bindings present when the runner opens a profile. */
export interface ProviderOpenOptions<Fence = HostRuntimeValues["fence"]> extends ProviderProgramOptions<Fence> {
  readonly provider: ProviderId;
  readonly providerAccountRef: string;
  /** Private directory for program checks. */
  readonly checkFolder: string;
  /** Withdraws the profile's program check when the program answers a disallowed host tool. */
  onHostTool(): void;
}

export type ProviderOpen<V extends HostRuntimeValues = HostRuntimeValues> = (
  options: ProviderOpenOptions<V["fence"]>,
) => HostRuntime<V>;

/** One model that the user's installed program offers, at the effort the factory runs it with. */
export interface PoolModel {
  readonly model: string;
  readonly effort: string;
  /** The accepted efforts, when the connector knows more than its default. */
  readonly efforts?: readonly string[];
  /** Models of one tier can stand in for each other, whoever makes them. */
  readonly tier: "deep" | "strong" | "fast";
  readonly strengths: readonly ("coding" | "review" | "research")[];
  readonly description: string;
  /** The program says that this model costs money beyond the user's plan. It is listed, but never chosen for work. */
  readonly beyondPlan: boolean;
}

/** How much of the login's plan is left. `unavailable`: the program gave no answer, for example because nobody is signed in. */
export type PlanReading =
  | { readonly variant: "unavailable" }
  | {
      readonly variant: "observed";
      readonly windows: readonly {
        readonly kind?: string;
        readonly remaining?: number;
        readonly unit?: "percent" | "tokens" | "requests" | "unknown";
        readonly limitReached: boolean;
      }[];
    };

/** USD per million tokens. */
type TokenRates = readonly [
  freshInput: string,
  cacheWrite5m: string,
  cacheWrite1h: string,
  cacheRead: string,
  output: string,
];

export type QuestionFailure =
  | RuntimeErrorClass
  | "timeout"
  | "aborted"
  | "output_limit"
  | "program_exit"
  | "provider_error"
  | "provider_unavailable"
  | "invalid_answer"
  | "no_answer"
  | "cleanup_failed"
  | "unexpected";

interface ProviderQuestion {
  readonly rules: string;
  readonly text: string;
  /** Optional diagnostics carry a fixed kind only, even when the program printed an error. */
  readonly onFailure?: (kind: QuestionFailure) => void;
}

/**
 * What a provider's package gives the factory. The `id` is plain data: no list of names has to know it. `Open` makes the
 * provider's {@link WorkerRuntime}. Project setup supplies only {@link ProviderProgramOptions} to an own connector.
 */
export interface ProviderConnector<
  Open = (options: ProviderProgramOptions & Partial<ProviderOpenOptions>) => HostRuntime,
> {
  readonly id: string;
  /** The name its user knows. */
  readonly title: string;
  /** Published USD rates, with the source and the date they were checked. */
  readonly prices?: {
    readonly source: string;
    readonly checkedOn: string;
    readonly models: readonly {
      readonly provider: string;
      readonly model: string;
      readonly rates: TokenRates;
      readonly longPrompt?: { readonly aboveInputTokens: bigint; readonly rates: TokenRates };
    }[];
  };
  /** Public names permitted in traces. Declare only names that are safe to export. */
  readonly trace?: { readonly providerName: string; readonly models: readonly string[] };
  /** Assistant text arrives in pieces to join until the next non-text event. Defaults to whole messages. */
  readonly fragmentedText?: boolean;
  /** What its user does to install the program and to sign in, each as one sentence. */
  readonly install: string;
  readonly signIn: string;
  /** Where the installed program is, or undefined. It starts nothing. */
  find(env: Readonly<Record<string, string | undefined>>): string | undefined;
  /** The models of the login, without a model turn. A {@link RuntimeFault} says why there is no answer. */
  models(
    program: string,
    signal: AbortSignal,
    /** Receives models the program identifies before its login can be checked. */
    onKnownModels?: (models: readonly PoolModel[]) => void,
  ): Promise<readonly PoolModel[]>;
  /** What is left of the login's plan, without a model turn. */
  quota(program: string, signal: AbortSignal): Promise<PlanReading>;
  /** One short model turn with no tools, run token or saved session. Undefined means it failed. */
  ask?(
    program: string,
    question: ProviderQuestion,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  /** A closed turn, without a model on the one that `ask` takes. Only pass a continuation saved for this ticket. A refusal may still report usage. */
  chat?(
    program: string,
    question: ProviderQuestion & {
      readonly model?: string;
      readonly continuation?: string;
    },
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<{ text?: string; continuation?: string; model: string; usage: TokenCounts } | undefined>;
  readonly open: Open;
}

/** Checks the required fields of a provider's named export. */
export function isProviderConnector(value: unknown): value is ProviderConnector<unknown> {
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const fields = Object.getOwnPropertyDescriptors(value);
  return (
    ["id", "title", "install", "signIn"].every((key) => typeof fields[key]?.value === "string") &&
    ["find", "models", "quota", "open"].every((key) => typeof fields[key]?.value === "function")
  );
}
