// The container-runtime port: isolated agent sandboxes, project-scoped resource containers,
// isolated networks, streaming exec with exact output scanning, and authoritative orphan cleanup.
// No imports: ports have no runtime dependencies. The only runtime exports are the identifier
// grammar and the pure network and container lifecycle transition functions.

export type ContainerId = string;
export type NetworkId = string;
export type ExecId = string;

/**
 * A safe identifier segment used in scopes, labels, container/network names and host mount paths:
 * starts with an ASCII letter or digit and continues with letters, digits, `.`, `_` or `-`, at most
 * 128 characters. Never empty, `.`, `..`, hidden or path-separating.
 */
export type SafeId = string;

/** The grammar of {@link SafeId}, checked before constructing names, labels or host paths. */
export const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

/** Fixed diagnostic text used in `scan_unavailable.reason` so a scanner's raw unavailable reason never reaches an answer or error. */
export const SCAN_UNAVAILABLE_REASON = "output scanner unavailable";

export type SandboxProfileClass = "sandbox-base" | "sandbox-agy" | "sandbox-claude" | "sandbox-codex";
export type SandboxAuthMode = "native_isolated" | "token_in_sandbox_exception";
export type ProviderKind = "claude" | "codex" | "agy";

/** One skill folder the host staged for the run, and the digest its content must have. */
export interface SkillMount {
  /** Also the name of its folder. */
  readonly skillId: SafeId;
  /**
   * `sha256:` and the SHA-256, in hex, of one line per file, sorted by path in UTF-8 byte order:
   * the content's SHA-256 in hex, a space, `x` if the owner may execute it or else `-`, a space, the path
   * inside the skill with `/` separators, and a line feed.
   */
  readonly digest: string;
}

export type ContainerScope =
  | { readonly kind: "sandbox"; readonly projectId: SafeId; readonly runId: SafeId; readonly assignmentId: SafeId }
  | { readonly kind: "resource"; readonly projectId: SafeId; readonly resourceId: SafeId };

export type NetworkScope =
  | { readonly kind: "sandbox-network"; readonly projectId: SafeId; readonly runId: SafeId }
  | { readonly kind: "resource-network"; readonly projectId: SafeId };

/** Full ownership scope verified on every container or network operation. */
export type OwnershipScope = ContainerScope | NetworkScope;

export type NetworkAttachmentTarget =
  | { readonly role: "managed"; readonly containerId: ContainerId; readonly scope: ContainerScope }
  | { readonly role: "proxy"; readonly containerId: ContainerId };

export type OutputScanResult =
  | { readonly kind: "clean" }
  | { readonly kind: "blocked"; readonly matchIndexes: readonly number[]; readonly encoding: string }
  | { readonly kind: "unavailable"; readonly reason: string };

/**
 * Sliding-window output scanner attached to streaming `exec` output. Mandatory when a sandbox runs
 * with `token_in_sandbox_exception`, so credential bytes never leave stdout or stderr.
 */
export interface OutputScanner {
  /** Sliding overlap retained across chunk boundaries (for example 16384 bytes). */
  readonly overlapBytes: number;
  scan(window: Uint8Array): OutputScanResult;
  onMatch?(event: {
    readonly containerId: ContainerId;
    readonly stream: "stdout" | "stderr";
    readonly encoding: string;
  }): void;
}

/**
 * Trusted policy mapping each sandbox profile class to approved immutable digest references
 * (`manifest` mode, default in production) or explicitly opted-in local development tags (`local_dev`).
 */
export type ImageClassPolicy =
  | {
      readonly mode: "manifest";
      readonly approvedDigests: Readonly<Record<SandboxProfileClass, readonly string[]>>;
    }
  | {
      readonly mode: "local_dev";
      readonly localTrustedImages: Readonly<
        Record<SandboxProfileClass, { readonly tag: string; readonly expectedImageId?: string }>
      >;
    };

export interface ContainerRuntimeCapabilities {
  readonly port: "container-runtime";
  readonly connector: string;
  readonly isolation: "oci_container" | "microvm";
  readonly isolatedGateway: boolean;
  readonly selectivePathUnmask: boolean;
  readonly seccomp: boolean;
  readonly appArmor: boolean;
  readonly exec: boolean;
  readonly resourceContainers: boolean;
}

export type ContainerRuntimeHealth =
  | {
      readonly status: "ok";
      readonly engineVersion: string;
      readonly apiVersion: string;
      readonly security: {
        readonly seccomp: boolean;
        readonly appArmor: boolean;
        readonly appArmorProfilesLoaded: readonly string[];
        readonly appArmorSource: "absent" | "policy_folder" | "probe_container";
        readonly isolatedGateway: boolean;
        readonly cgroupVersion: "1" | "2" | "unknown";
      };
    }
  | { readonly status: "unavailable"; readonly reason: string };

export interface NetworkSpec {
  readonly operationId: SafeId;
  readonly scope: NetworkScope;
}

export interface NetworkHandle {
  readonly id: NetworkId;
  readonly name: string;
  readonly scope: NetworkScope;
}

export interface NetworkInfo {
  readonly id: NetworkId;
  readonly name: string;
  readonly internal: boolean;
  readonly isolatedGateway: boolean;
  /** Running container attachments reported by network inspect; stopped attachments come from container listing. */
  readonly endpoints: readonly { readonly containerId: ContainerId; readonly ipv4: string | null }[];
  readonly labels: Readonly<Record<string, string>>;
}

export interface ResourceLimits {
  readonly pids: number;
  readonly memoryBytes: number;
  readonly cpus: number;
  readonly shmBytes: number;
}

interface SandboxCreateSpecBase {
  readonly operationId: SafeId;
  readonly scope: Extract<ContainerScope, { readonly kind: "sandbox" }>;
  readonly provider: ProviderKind;
  readonly profileClass: SandboxProfileClass;
  /** Pinned `@sha256:` image reference in production, or a tag matching an explicit `local_dev` trust policy. */
  readonly image: string;
  /** Workspace mount policy; exact host paths are derived from the connector's data root and scope. */
  readonly workspace: "isolated_clone" | "read_only_clone" | "none";
  /** Mounted read-only at one path. The connector refuses a missing, extra, changed or writable one. */
  readonly skills?: readonly SkillMount[];
  readonly networkId: NetworkId;
  /** Allowlisted environment variables only; parent process environment is never inherited. */
  readonly env: Readonly<Record<string, string>>;
  /** Optional tighter resource limits, never exceeding the sandbox profile ceilings. */
  readonly limits?: Partial<ResourceLimits>;
  /** Optional one-shot command for structural probes; defaults to the persistent PID 1 keeper. */
  readonly oneshotCommand?: readonly string[];
}

/**
 * Closed specification for creating an isolated agent sandbox.
 * `outputScanner` is required in `token_in_sandbox_exception` mode.
 */
export type SandboxCreateSpec =
  | (SandboxCreateSpecBase & {
      readonly authMode: "native_isolated";
      readonly outputScanner?: OutputScanner;
    })
  | (SandboxCreateSpecBase & {
      readonly authMode: "token_in_sandbox_exception";
      readonly outputScanner: OutputScanner;
    });

export interface ResourceContainerSpec {
  readonly operationId: SafeId;
  readonly scope: Extract<ContainerScope, { readonly kind: "resource" }>;
  readonly image: string;
  readonly networkId: NetworkId;
  readonly command?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly mounts?: readonly {
    readonly relativeSubpath: string;
    readonly target: string;
    readonly readOnly: boolean;
  }[];
  readonly loopbackPorts?: readonly { readonly containerPort: number; readonly hostPort?: number }[];
  readonly limits: ResourceLimits;
}

export interface ContainerHandle {
  readonly id: ContainerId;
  readonly name: string;
  readonly scope: ContainerScope;
  readonly imageId: string;
}

export interface ContainerExit {
  /** Process exit code, or null before exit; container engines report SIGKILL as 137 without a signal field. */
  readonly exitCode: number | null;
  /** Sticky flag indicating some process in the container was killed for memory since start. */
  readonly oomKillSeen: boolean;
  /** Redacted engine state error, if any. */
  readonly error: string | null;
}

/** Confirmed process exit carrying a numeric exit code (never null). */
export interface ConfirmedContainerExit extends ContainerExit {
  readonly exitCode: number;
}

export interface ContainerInfo {
  readonly id: ContainerId;
  readonly name: string;
  readonly state: "created" | "running" | "exited" | "dead";
  readonly exit: ContainerExit;
  readonly imageId: string;
  /** IPv4 addresses keyed by network ID. */
  readonly networkIps: Readonly<Record<NetworkId, string>>;
  readonly mounts: readonly { readonly source: string; readonly target: string; readonly readOnly: boolean }[];
  readonly labels: Readonly<Record<string, string>>;
}

export interface ExecSpec {
  readonly argv: readonly string[];
  /** Allowlisted keys only when executed inside a sandbox. */
  readonly env?: Readonly<Record<string, string>>;
  readonly workdir?: string;
  readonly stdin?: AsyncIterable<Uint8Array> | Uint8Array;
  /** Inherits the sandbox's scanner when omitted; required under `token_in_sandbox_exception`. */
  readonly outputScanner?: OutputScanner;
  readonly signal?: AbortSignal;
  /** Grace period before forced kill during confirmed cancellation (default 5000 ms). */
  readonly stopTimeoutMs?: number;
  /** Sandboxes always enforce `"stop_container"`. */
  readonly cancelPolicy?: "stop_container" | "confirm_only";
}

export interface CancelResult {
  readonly terminated: true;
  readonly method: "exited_naturally" | "container_stop" | "container_kill";
}

export interface ExecHandle {
  readonly id: ExecId;
  readonly stdout: AsyncIterable<Uint8Array>;
  readonly stderr: AsyncIterable<Uint8Array>;
  /** Resolves from exec inspection after stream end; `oomKilledDuringExec` is null if OOM was already set before start. */
  wait(): Promise<ContainerRuntimeResult<{ readonly exitCode: number; readonly oomKilledDuringExec: boolean | null }>>;
  cancel(opts?: { readonly timeoutMs?: number }): Promise<ContainerRuntimeResult<CancelResult>>;
}

export interface LogOptions {
  readonly since?: number;
  readonly tail?: number;
  readonly follow?: boolean;
  readonly signal?: AbortSignal;
}

export interface LogChunk {
  readonly stream: "stdout" | "stderr";
  readonly chunk: Uint8Array;
}

export interface ImageInfo {
  readonly id: string;
  readonly repoDigests: readonly string[];
  readonly os: string;
  readonly architecture: string;
}

export interface ManagedItem {
  readonly id: string;
  readonly name: string;
  readonly kind: "sandbox" | "resource" | "sandbox-network" | "resource-network";
  readonly projectId: SafeId;
  readonly operationId: SafeId;
  readonly createdAtMs: number;
  readonly labels: Readonly<Record<string, string>>;
}

export interface ManagedInventory {
  readonly containers: readonly ManagedItem[];
  readonly networks: readonly ManagedItem[];
}

export interface ReapOptions {
  readonly snapshotTakenAtMs: number;
  readonly activeIds: ReadonlySet<string>;
  readonly confirmOrphan: (item: ManagedItem) => Promise<"orphan" | "keep" | "uncertain">;
  readonly filter?: { readonly projectId?: SafeId; readonly kind?: ManagedItem["kind"] };
}

export interface ReapReport {
  readonly removedContainers: readonly ContainerId[];
  readonly removedNetworks: readonly NetworkId[];
  readonly skippedNewer: readonly string[];
  readonly skippedUnconfirmed: readonly string[];
  readonly failed: readonly { readonly id: string; readonly error: ContainerRuntimeError }[];
}

/** Closed error union for every container-runtime operation; no variant ever carries a secret value. */
export type ContainerRuntimeError =
  | { readonly kind: "invalid_spec"; readonly field: string; readonly reason: string }
  | { readonly kind: "policy_violation"; readonly rule: string; readonly reason: string }
  | { readonly kind: "apparmor_profile_missing"; readonly profile: string; readonly reason: string }
  | { readonly kind: "image_not_found"; readonly image: string }
  | {
      readonly kind: "image_digest_mismatch";
      readonly image: string;
      readonly expected: string;
      readonly actual: string;
    }
  | { readonly kind: "not_found"; readonly resource: "container" | "network" | "exec"; readonly id: string }
  | { readonly kind: "conflict"; readonly resource: "container" | "network"; readonly name: string }
  | { readonly kind: "network_in_use"; readonly id: string }
  | { readonly kind: "invalid_state"; readonly id: string; readonly expected: string; readonly actual: string }
  | { readonly kind: "start_failed"; readonly id: ContainerId; readonly exit: ContainerExit }
  | { readonly kind: "exec_failed"; readonly id: ExecId; readonly reason: string }
  | { readonly kind: "readback_mismatch"; readonly id: string; readonly field: string }
  | { readonly kind: "timeout"; readonly operation: string; readonly timeoutMs: number }
  | { readonly kind: "termination_unconfirmed"; readonly id: string; readonly reason: string }
  | { readonly kind: "output_secret_blocked"; readonly id: ContainerId; readonly encoding: string }
  | { readonly kind: "scan_unavailable"; readonly id: ContainerId; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string }
  | { readonly kind: "io"; readonly statusCode: number | null; readonly message: string }
  | { readonly kind: "unsupported"; readonly capability: string; readonly reason: string };

/** The same shape as kernel's `Result`, spelled out here so ports keep zero runtime dependencies. */
export type ContainerRuntimeResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ContainerRuntimeError };

export interface ContainerRuntime {
  capabilities(): ContainerRuntimeCapabilities;
  health(): Promise<ContainerRuntimeHealth>;
  inspectImage(ref: string): Promise<ContainerRuntimeResult<ImageInfo>>;
  createNetwork(spec: NetworkSpec): Promise<ContainerRuntimeResult<NetworkHandle>>;
  reconcileNetwork(operationId: SafeId, scope: NetworkScope): Promise<ContainerRuntimeResult<NetworkHandle | null>>;
  inspectNetwork(id: NetworkId, scope: NetworkScope): Promise<ContainerRuntimeResult<NetworkInfo>>;
  connectNetwork(
    id: NetworkId,
    scope: NetworkScope,
    target: NetworkAttachmentTarget,
  ): Promise<ContainerRuntimeResult<void>>;
  disconnectNetwork(
    id: NetworkId,
    scope: NetworkScope,
    target: NetworkAttachmentTarget,
    opts?: { readonly force?: boolean },
  ): Promise<ContainerRuntimeResult<void>>;
  removeNetwork(
    id: NetworkId,
    scope: NetworkScope,
    opts?: { readonly force?: boolean },
  ): Promise<ContainerRuntimeResult<void>>;
  createSandbox(spec: SandboxCreateSpec): Promise<ContainerRuntimeResult<ContainerHandle>>;
  createResource(spec: ResourceContainerSpec): Promise<ContainerRuntimeResult<ContainerHandle>>;
  reconcileContainer(
    operationId: SafeId,
    scope: ContainerScope,
  ): Promise<ContainerRuntimeResult<ContainerHandle | null>>;
  start(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<void>>;
  exec(id: ContainerId, scope: ContainerScope, cmd: ExecSpec): Promise<ContainerRuntimeResult<ExecHandle>>;
  wait(
    id: ContainerId,
    scope: ContainerScope,
    opts?: { readonly signal?: AbortSignal },
  ): Promise<ContainerRuntimeResult<ContainerExit>>;
  stop(
    id: ContainerId,
    scope: ContainerScope,
    opts?: { readonly timeoutMs?: number },
  ): Promise<ContainerRuntimeResult<ContainerExit>>;
  remove(
    id: ContainerId,
    scope: ContainerScope,
    opts?: { readonly force?: boolean },
  ): Promise<ContainerRuntimeResult<void>>;
  inspect(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<ContainerInfo>>;
  /** Streams logs for resource containers; sandboxes keep daemon logging disabled and return `unsupported`. */
  logs(
    id: ContainerId,
    scope: ContainerScope,
    opts?: LogOptions,
  ): Promise<ContainerRuntimeResult<AsyncIterable<LogChunk>>>;
  listManaged(filter?: {
    readonly projectId?: SafeId;
    readonly kind?: ManagedItem["kind"];
  }): Promise<ContainerRuntimeResult<ManagedInventory>>;
  reapOrphans(opts: ReapOptions): Promise<ContainerRuntimeResult<ReapReport>>;
}

export type NetworkStatus = "absent" | "creating" | "active" | "removing" | "removed" | "uncertain" | "failed";

/** Network lifecycle state retaining scope, verified handle and optional sandbox proxy identity. */
export type NetworkState =
  | { readonly status: "absent" }
  | {
      readonly status: "creating";
      readonly operationId: SafeId;
      readonly scope: NetworkScope;
      readonly proxyContainerId?: ContainerId;
    }
  | {
      readonly status: "active";
      readonly operationId: SafeId;
      readonly handle: NetworkHandle;
      readonly proxyContainerId?: ContainerId;
    }
  | {
      readonly status: "removing";
      readonly operationId: SafeId;
      readonly handle: NetworkHandle;
      readonly proxyContainerId?: ContainerId;
    }
  | { readonly status: "removed" }
  | {
      readonly status: "uncertain";
      readonly operationId: SafeId;
      readonly scope: NetworkScope;
      readonly handle?: NetworkHandle;
      readonly proxyContainerId?: ContainerId;
    }
  | {
      readonly status: "failed";
      readonly operationId: SafeId;
      readonly scope: NetworkScope;
      readonly handle?: NetworkHandle;
      readonly proxyContainerId?: ContainerId;
      readonly error?: ContainerRuntimeError;
    };

export type NetworkEvent =
  | { readonly type: "create"; readonly spec: NetworkSpec; readonly proxyContainerId?: ContainerId }
  | { readonly type: "created"; readonly handle: NetworkHandle }
  | { readonly type: "connect"; readonly target: NetworkAttachmentTarget }
  | { readonly type: "disconnect"; readonly target: NetworkAttachmentTarget; readonly force: boolean }
  | { readonly type: "remove"; readonly force: boolean; readonly handle?: NetworkHandle }
  | { readonly type: "removed" }
  | { readonly type: "fail"; readonly error: ContainerRuntimeError; readonly uncertain?: boolean }
  | { readonly type: "reconcile"; readonly observed: "absent" }
  | { readonly type: "reconcile"; readonly observed: "active"; readonly handle: NetworkHandle }
  | { readonly type: "reconcile"; readonly observed: "failed"; readonly handle?: NetworkHandle };

export type ContainerStatus =
  | "absent"
  | "validating"
  | "creating"
  | "created"
  | "starting"
  | "running"
  | "stopping"
  | "exited"
  | "removing"
  | "removed"
  | "uncertain"
  | "failed";

/** Sandbox policy context retained across container lifecycle transitions. */
export interface SandboxRuntimeContext {
  readonly kind: "sandbox";
  readonly scope: Extract<ContainerScope, { readonly kind: "sandbox" }>;
  readonly provider: ProviderKind;
  readonly profileClass: SandboxProfileClass;
  readonly authMode: SandboxAuthMode;
  readonly hasOutputScanner: boolean;
}

/** Resource container context retained across container lifecycle transitions. */
export interface ResourceRuntimeContext {
  readonly kind: "resource";
  readonly scope: Extract<ContainerScope, { readonly kind: "resource" }>;
}

export type ContainerRuntimeContext = SandboxRuntimeContext | ResourceRuntimeContext;

/**
 * Container lifecycle state retaining container kind, sandbox policy context and verified owned handle.
 * A handle is populated only after verified creation or reconciliation; removal refuses any state without one.
 */
export type ContainerState =
  | { readonly status: "absent" }
  | { readonly status: "validating"; readonly operationId: SafeId; readonly context: ContainerRuntimeContext }
  | { readonly status: "creating"; readonly operationId: SafeId; readonly context: ContainerRuntimeContext }
  | {
      readonly status: "created";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
    }
  | {
      readonly status: "starting";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
    }
  | {
      readonly status: "running";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
    }
  | {
      readonly status: "stopping";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
    }
  | {
      readonly status: "exited";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
      readonly exit: ConfirmedContainerExit;
    }
  | {
      readonly status: "removing";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle: ContainerHandle;
    }
  | { readonly status: "removed" }
  | {
      readonly status: "uncertain";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle?: ContainerHandle;
    }
  | {
      readonly status: "failed";
      readonly operationId: SafeId;
      readonly context: ContainerRuntimeContext;
      readonly handle?: ContainerHandle;
      readonly error?: ContainerRuntimeError;
    };

export type ContainerEvent =
  | { readonly type: "create_sandbox"; readonly spec: SandboxCreateSpec; readonly imagePolicy?: ImageClassPolicy }
  | { readonly type: "create_resource"; readonly spec: ResourceContainerSpec }
  | { readonly type: "created"; readonly handle: ContainerHandle }
  | { readonly type: "start" }
  | { readonly type: "started" }
  | { readonly type: "exec"; readonly cmd: ExecSpec }
  | { readonly type: "wait" }
  | {
      readonly type: "cancel_exec";
      readonly execId: ExecId;
      readonly outcome?: "exited_naturally" | "stop_container";
      readonly cancelPolicy?: "stop_container" | "confirm_only";
    }
  | { readonly type: "stop"; readonly timeoutMs: number }
  | { readonly type: "exited"; readonly exit: ConfirmedContainerExit }
  | { readonly type: "remove"; readonly force: boolean; readonly handle?: ContainerHandle }
  | { readonly type: "removed" }
  | { readonly type: "fail"; readonly error: ContainerRuntimeError; readonly uncertain?: boolean }
  | { readonly type: "reconcile"; readonly observed: "absent" }
  | { readonly type: "reconcile"; readonly observed: "created" | "running"; readonly handle: ContainerHandle }
  | {
      readonly type: "reconcile";
      readonly observed: "exited";
      readonly handle: ContainerHandle;
      readonly exit: ConfirmedContainerExit;
    }
  | { readonly type: "reconcile"; readonly observed: "failed"; readonly handle?: ContainerHandle };

export type ReapState = "scanning" | "filtering" | "confirming" | "cleaning" | "completed";

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PINNED_IMAGE_REF = /^[^\s\0@]+@sha256:[a-f0-9]{64}$/;
const SHA256_IMAGE_ID = /^sha256:[a-f0-9]{64}$/;
const TRANSPORT_RESET_HINT = /\b(econnreset|epipe|etimedout|timeout|timed out|reset|hang up|aborted|closed|eof)\b/i;

const SANDBOX_RUN_ENV_ALLOWLIST: ReadonlySet<string> = new Set([
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "FACTORY_GATEWAY_URL",
  "FACTORY_RUN_TOKEN",
]);

const SANDBOX_PROFILE_CLASSES: ReadonlySet<string> = new Set([
  "sandbox-base",
  "sandbox-agy",
  "sandbox-claude",
  "sandbox-codex",
]);

const STRICT_SANDBOX_CLASSES: readonly SandboxProfileClass[] = ["sandbox-base", "sandbox-claude", "sandbox-codex"];

const RUNTIME_ERROR_KEYS: Readonly<Record<ContainerRuntimeError["kind"], ReadonlySet<string>>> = {
  invalid_spec: new Set(["kind", "field", "reason"]),
  policy_violation: new Set(["kind", "rule", "reason"]),
  apparmor_profile_missing: new Set(["kind", "profile", "reason"]),
  image_not_found: new Set(["kind", "image"]),
  image_digest_mismatch: new Set(["kind", "image", "expected", "actual"]),
  not_found: new Set(["kind", "resource", "id"]),
  conflict: new Set(["kind", "resource", "name"]),
  network_in_use: new Set(["kind", "id"]),
  invalid_state: new Set(["kind", "id", "expected", "actual"]),
  start_failed: new Set(["kind", "id", "exit"]),
  exec_failed: new Set(["kind", "id", "reason"]),
  readback_mismatch: new Set(["kind", "id", "field"]),
  timeout: new Set(["kind", "operation", "timeoutMs"]),
  termination_unconfirmed: new Set(["kind", "id", "reason"]),
  output_secret_blocked: new Set(["kind", "id", "encoding"]),
  scan_unavailable: new Set(["kind", "id", "reason"]),
  unavailable: new Set(["kind", "reason"]),
  io: new Set(["kind", "statusCode", "message"]),
  unsupported: new Set(["kind", "capability", "reason"]),
};

const OUTPUT_SCANNER_KEYS: ReadonlySet<string> = new Set(["overlapBytes", "scan", "onMatch"]);
const MAX_SNAPSHOT_DEPTH = 32;

const CONTAINER_EVENT_OPAQUE_FIELDS: Readonly<Record<string, "scanner" | "stdin" | "signal">> = {
  "event.spec.outputScanner": "scanner",
  "event.cmd.outputScanner": "scanner",
  "event.cmd.stdin": "stdin",
  "event.cmd.signal": "signal",
};

const SANDBOX_SCOPE_KEYS: ReadonlySet<string> = new Set(["kind", "projectId", "runId", "assignmentId"]);
const RESOURCE_SCOPE_KEYS: ReadonlySet<string> = new Set(["kind", "projectId", "resourceId"]);
const SANDBOX_NETWORK_SCOPE_KEYS: ReadonlySet<string> = new Set(["kind", "projectId", "runId"]);
const RESOURCE_NETWORK_SCOPE_KEYS: ReadonlySet<string> = new Set(["kind", "projectId"]);
const NETWORK_SPEC_KEYS: ReadonlySet<string> = new Set(["operationId", "scope"]);
const NETWORK_HANDLE_KEYS: ReadonlySet<string> = new Set(["id", "name", "scope"]);
const CONTAINER_HANDLE_KEYS: ReadonlySet<string> = new Set(["id", "name", "scope", "imageId"]);
const MANAGED_TARGET_KEYS: ReadonlySet<string> = new Set(["role", "containerId", "scope"]);
const PROXY_TARGET_KEYS: ReadonlySet<string> = new Set(["role", "containerId"]);
const RESOURCE_LIMITS_KEYS: ReadonlySet<string> = new Set(["pids", "memoryBytes", "cpus", "shmBytes"]);
const RESOURCE_MOUNT_KEYS: ReadonlySet<string> = new Set(["relativeSubpath", "target", "readOnly"]);
const LOOPBACK_PORT_KEYS: ReadonlySet<string> = new Set(["containerPort", "hostPort"]);
const CONTAINER_EXIT_KEYS: ReadonlySet<string> = new Set(["exitCode", "oomKillSeen", "error"]);
const SANDBOX_SPEC_KEYS: ReadonlySet<string> = new Set([
  "operationId",
  "scope",
  "provider",
  "profileClass",
  "image",
  "authMode",
  "workspace",
  "skills",
  "networkId",
  "env",
  "limits",
  "outputScanner",
  "oneshotCommand",
]);
const SKILL_MOUNT_KEYS: ReadonlySet<string> = new Set(["skillId", "digest"]);
const RESOURCE_SPEC_KEYS: ReadonlySet<string> = new Set([
  "operationId",
  "scope",
  "image",
  "networkId",
  "command",
  "env",
  "mounts",
  "loopbackPorts",
  "limits",
]);
const EXEC_SPEC_KEYS: ReadonlySet<string> = new Set([
  "argv",
  "env",
  "workdir",
  "stdin",
  "outputScanner",
  "signal",
  "stopTimeoutMs",
  "cancelPolicy",
]);
const MANIFEST_POLICY_KEYS: ReadonlySet<string> = new Set(["mode", "approvedDigests"]);
const LOCAL_DEV_POLICY_KEYS: ReadonlySet<string> = new Set(["mode", "localTrustedImages"]);
const LOCAL_DEV_ENTRY_KEYS: ReadonlySet<string> = new Set(["tag", "expectedImageId"]);

const SANDBOX_CONTEXT_KEYS: ReadonlySet<string> = new Set([
  "kind",
  "scope",
  "provider",
  "profileClass",
  "authMode",
  "hasOutputScanner",
]);
const RESOURCE_CONTEXT_KEYS: ReadonlySet<string> = new Set(["kind", "scope"]);

const NETWORK_STATE_KEYS: Readonly<Record<NetworkStatus, ReadonlySet<string>>> = {
  absent: new Set(["status"]),
  creating: new Set(["status", "operationId", "scope", "proxyContainerId"]),
  active: new Set(["status", "operationId", "handle", "proxyContainerId"]),
  removing: new Set(["status", "operationId", "handle", "proxyContainerId"]),
  removed: new Set(["status"]),
  uncertain: new Set(["status", "operationId", "scope", "handle", "proxyContainerId"]),
  failed: new Set(["status", "operationId", "scope", "handle", "proxyContainerId", "error"]),
};

const NETWORK_EVENT_KEYS: Readonly<Record<NetworkEvent["type"], ReadonlySet<string>>> = {
  create: new Set(["type", "spec", "proxyContainerId"]),
  created: new Set(["type", "handle"]),
  connect: new Set(["type", "target"]),
  disconnect: new Set(["type", "target", "force"]),
  remove: new Set(["type", "force", "handle"]),
  removed: new Set(["type"]),
  fail: new Set(["type", "error", "uncertain"]),
  reconcile: new Set(["type", "observed", "handle"]),
};

const CONTAINER_STATE_KEYS: Readonly<Record<ContainerStatus, ReadonlySet<string>>> = {
  absent: new Set(["status"]),
  validating: new Set(["status", "operationId", "context"]),
  creating: new Set(["status", "operationId", "context"]),
  created: new Set(["status", "operationId", "context", "handle"]),
  starting: new Set(["status", "operationId", "context", "handle"]),
  running: new Set(["status", "operationId", "context", "handle"]),
  stopping: new Set(["status", "operationId", "context", "handle"]),
  exited: new Set(["status", "operationId", "context", "handle", "exit"]),
  removing: new Set(["status", "operationId", "context", "handle"]),
  removed: new Set(["status"]),
  uncertain: new Set(["status", "operationId", "context", "handle"]),
  failed: new Set(["status", "operationId", "context", "handle", "error"]),
};

const CONTAINER_EVENT_KEYS: Readonly<Record<ContainerEvent["type"], ReadonlySet<string>>> = {
  create_sandbox: new Set(["type", "spec", "imagePolicy"]),
  create_resource: new Set(["type", "spec"]),
  created: new Set(["type", "handle"]),
  start: new Set(["type"]),
  started: new Set(["type"]),
  exec: new Set(["type", "cmd"]),
  wait: new Set(["type"]),
  cancel_exec: new Set(["type", "execId", "outcome", "cancelPolicy"]),
  stop: new Set(["type", "timeoutMs"]),
  exited: new Set(["type", "exit"]),
  remove: new Set(["type", "force", "handle"]),
  removed: new Set(["type"]),
  fail: new Set(["type", "error", "uncertain"]),
  reconcile: new Set(["type", "observed", "handle", "exit"]),
};

function freezeDeep<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
  } else {
    for (const key of Object.keys(value)) {
      freezeDeep((value as Record<string, unknown>)[key]);
    }
  }
  return Object.freeze(value);
}

function okState<S>(value: S): ContainerRuntimeResult<S> {
  return Object.freeze({ ok: true, value: freezeDeep(value) });
}

function failError(error: ContainerRuntimeError): ContainerRuntimeResult<never> {
  return Object.freeze({ ok: false, error: freezeDeep(error) });
}

function invalidSpec(field: string, reason: string): ContainerRuntimeError {
  return { kind: "invalid_spec", field, reason };
}

function policyViolation(rule: string, reason: string): ContainerRuntimeError {
  return { kind: "policy_violation", rule, reason };
}

function invalidState(id: string, expected: string, actual: string): ContainerRuntimeError {
  return { kind: "invalid_state", id, expected, actual };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const ABORT_SIGNAL_ABORTED_GETTER = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;

function snapshotOpaqueField(
  kind: "scanner" | "stdin" | "signal",
  value: unknown,
  path: string,
): ContainerRuntimeResult<unknown> {
  if (kind === "scanner") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return failError(invalidSpec(path, "must be an OutputScanner object"));
    }
    const ownKeys = Reflect.ownKeys(value);
    for (const key of ownKeys) {
      if (typeof key !== "string") {
        return failError(invalidSpec(path, "symbol properties are not allowed"));
      }
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (desc === undefined || !desc.enumerable || !("value" in desc)) {
        return failError(invalidSpec(`${path}.${key}`, "must be an own enumerable data property"));
      }
      if (!OUTPUT_SCANNER_KEYS.has(key)) {
        return failError(invalidSpec(`${path}.${key}`, "unknown field is not allowed"));
      }
    }
    const candidate = value as {
      readonly overlapBytes?: unknown;
      readonly scan?: unknown;
      readonly onMatch?: unknown;
    };
    const overlapErr = checkPositiveInt(candidate.overlapBytes, `${path}.overlapBytes`);
    if (overlapErr !== null) return failError(overlapErr);
    if (typeof candidate.scan !== "function") {
      return failError(invalidSpec(`${path}.scan`, "must be a function"));
    }
    if (candidate.onMatch !== undefined && typeof candidate.onMatch !== "function") {
      return failError(invalidSpec(`${path}.onMatch`, "must be a function when provided"));
    }
    return okState({ overlapBytes: candidate.overlapBytes as number });
  }
  if (kind === "stdin") {
    const isUint8 = value instanceof Uint8Array;
    const isAsyncIterable =
      typeof value === "object" &&
      value !== null &&
      typeof (value as { readonly [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function";
    if (!isUint8 && !isAsyncIterable) {
      return failError(invalidSpec(path, "must be a Uint8Array or AsyncIterable<Uint8Array>"));
    }
    return okState({ kind: "stdin" });
  }
  if (!(value instanceof AbortSignal) || typeof ABORT_SIGNAL_ABORTED_GETTER?.call(value) !== "boolean") {
    return failError(invalidSpec(path, "must be an AbortSignal"));
  }
  return okState({ kind: "signal" });
}

/**
 * Copies untrusted input once into plain, deeply frozen data using own enumerable data properties
 * only. Accessors, non-enumerable properties, symbol keys, non-plain objects, cycles and throwing
 * traps fail closed with `invalid_spec` and never throw.
 */
function snapshotInput<T>(
  value: unknown,
  rootPath: string,
  opaqueFields?: Readonly<Record<string, "scanner" | "stdin" | "signal">>,
): ContainerRuntimeResult<T> {
  const seen = new Set<object>();
  let activePath = rootPath;

  function copyValue(current: unknown, path: string, depth: number): ContainerRuntimeResult<unknown> {
    activePath = path;
    if (depth > MAX_SNAPSHOT_DEPTH) {
      return failError(invalidSpec(path, "maximum nesting depth exceeded"));
    }
    if (current === undefined) {
      return { ok: true, value: undefined };
    }
    if (opaqueFields !== undefined && Object.hasOwn(opaqueFields, path)) {
      return snapshotOpaqueField(opaqueFields[path] as "scanner" | "stdin" | "signal", current, path);
    }
    if (
      current === null ||
      typeof current === "string" ||
      typeof current === "number" ||
      typeof current === "boolean"
    ) {
      return { ok: true, value: current };
    }
    if (typeof current !== "object") {
      return failError(invalidSpec(path, "unsupported value type"));
    }
    if (seen.has(current)) {
      return failError(invalidSpec(path, "cyclic structure is not allowed"));
    }

    const proto = Object.getPrototypeOf(current);
    const ownKeys = Reflect.ownKeys(current);

    seen.add(current);
    try {
      if (Array.isArray(current)) {
        if (proto !== Array.prototype) {
          return failError(invalidSpec(path, "must be a plain array"));
        }
        activePath = `${path}.length`;
        const lengthDesc = Object.getOwnPropertyDescriptor(current, "length");
        if (
          lengthDesc === undefined ||
          lengthDesc.enumerable ||
          lengthDesc.configurable ||
          !("value" in lengthDesc) ||
          typeof lengthDesc.value !== "number" ||
          !Number.isSafeInteger(lengthDesc.value) ||
          lengthDesc.value < 0
        ) {
          return failError(invalidSpec(`${path}.length`, "must be a valid array length data property"));
        }
        const len = lengthDesc.value;
        activePath = path;
        if (ownKeys.length !== len + 1) {
          return failError(invalidSpec(path, "sparse arrays and extra array properties are not allowed"));
        }
        const keySet = new Set<string | symbol>(ownKeys);
        if (!keySet.has("length")) {
          return failError(invalidSpec(path, "sparse arrays and extra array properties are not allowed"));
        }
        const out: unknown[] = [];
        for (let i = 0; i < len; i++) {
          const indexKey = String(i);
          const elemPath = `${path}[${i}]`;
          activePath = elemPath;
          if (!keySet.has(indexKey)) {
            return failError(invalidSpec(elemPath, "sparse arrays and extra array properties are not allowed"));
          }
          const desc = Object.getOwnPropertyDescriptor(current, indexKey);
          if (desc === undefined || !desc.enumerable || !("value" in desc)) {
            return failError(invalidSpec(elemPath, "must be an own enumerable data element"));
          }
          const copied = copyValue(desc.value, elemPath, depth + 1);
          if (!copied.ok) return copied;
          out.push(copied.value);
        }
        return { ok: true, value: Object.freeze(out) };
      }

      if (proto !== Object.prototype && proto !== null) {
        return failError(invalidSpec(path, "must be a plain object"));
      }
      const out: Record<string, unknown> = {};
      for (const key of ownKeys) {
        if (typeof key !== "string") {
          return failError(invalidSpec(path, "symbol properties are not allowed"));
        }
        const childPath = `${path}.${key}`;
        activePath = childPath;
        const desc = Object.getOwnPropertyDescriptor(current, key);
        if (desc === undefined || !desc.enumerable || !("value" in desc)) {
          return failError(invalidSpec(childPath, "must be an own enumerable data property"));
        }
        const copied = copyValue(desc.value, childPath, depth + 1);
        if (!copied.ok) return copied;
        Object.defineProperty(out, key, {
          value: copied.value,
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
      return { ok: true, value: Object.freeze(out) };
    } finally {
      seen.delete(current);
    }
  }

  try {
    return copyValue(value, rootPath, 0) as ContainerRuntimeResult<T>;
  } catch {
    return failError(invalidSpec(activePath, "unreadable value"));
  }
}

function checkClosedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
): ContainerRuntimeError | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      const field = prefix.length > 0 ? `${prefix}.${key}` : key;
      return invalidSpec(field, "unknown field is not allowed");
    }
  }
  return null;
}

function checkBoolean(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "boolean" ? null : invalidSpec(field, "must be a boolean");
}

function checkSafeId(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && SAFE_ID.test(value) ? null : invalidSpec(field, "must match SAFE_ID");
}

function checkOpaqueId(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && value.length > 0 && !/\s/.test(value) && !value.includes("\0")
    ? null
    : invalidSpec(field, "must be a non-empty identifier without whitespace or NUL bytes");
}

function checkPositiveInt(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? null
    : invalidSpec(field, "must be a positive safe integer");
}

function checkPositiveNumber(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? null
    : invalidSpec(field, "must be a finite positive number");
}

function checkNonNegativeNumber(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? null
    : invalidSpec(field, "must be a finite non-negative number");
}

function checkContainerScope(scope: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(scope)) return invalidSpec(prefix, "must be an object");
  if (scope.kind === "sandbox") {
    return (
      checkClosedKeys(scope, SANDBOX_SCOPE_KEYS, prefix) ??
      checkSafeId(scope.projectId, `${prefix}.projectId`) ??
      checkSafeId(scope.runId, `${prefix}.runId`) ??
      checkSafeId(scope.assignmentId, `${prefix}.assignmentId`)
    );
  }
  if (scope.kind === "resource") {
    return (
      checkClosedKeys(scope, RESOURCE_SCOPE_KEYS, prefix) ??
      checkSafeId(scope.projectId, `${prefix}.projectId`) ??
      checkSafeId(scope.resourceId, `${prefix}.resourceId`)
    );
  }
  return invalidSpec(`${prefix}.kind`, "must be sandbox or resource");
}

function checkNetworkScope(scope: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(scope)) return invalidSpec(prefix, "must be an object");
  if (scope.kind === "sandbox-network") {
    return (
      checkClosedKeys(scope, SANDBOX_NETWORK_SCOPE_KEYS, prefix) ??
      checkSafeId(scope.projectId, `${prefix}.projectId`) ??
      checkSafeId(scope.runId, `${prefix}.runId`)
    );
  }
  if (scope.kind === "resource-network") {
    return (
      checkClosedKeys(scope, RESOURCE_NETWORK_SCOPE_KEYS, prefix) ?? checkSafeId(scope.projectId, `${prefix}.projectId`)
    );
  }
  return invalidSpec(`${prefix}.kind`, "must be sandbox-network or resource-network");
}

function networkScopesEqual(a: NetworkScope, b: NetworkScope): boolean {
  if (a.kind !== b.kind || a.projectId !== b.projectId) return false;
  if (a.kind === "sandbox-network" && b.kind === "sandbox-network") {
    return a.runId === b.runId;
  }
  return true;
}

function containerScopesEqual(a: ContainerScope, b: ContainerScope): boolean {
  if (a.kind !== b.kind || a.projectId !== b.projectId) return false;
  if (a.kind === "sandbox" && b.kind === "sandbox") {
    return a.runId === b.runId && a.assignmentId === b.assignmentId;
  }
  if (a.kind === "resource" && b.kind === "resource") {
    return a.resourceId === b.resourceId;
  }
  return false;
}

function checkNetworkHandle(handle: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(handle)) return invalidSpec(prefix, "must be an object");
  return (
    checkClosedKeys(handle, NETWORK_HANDLE_KEYS, prefix) ??
    checkOpaqueId(handle.id, `${prefix}.id`) ??
    checkOpaqueId(handle.name, `${prefix}.name`) ??
    checkNetworkScope(handle.scope, `${prefix}.scope`)
  );
}

function networkHandlesEqual(a: NetworkHandle, b: NetworkHandle): boolean {
  return a.id === b.id && a.name === b.name && networkScopesEqual(a.scope, b.scope);
}

function checkContainerHandle(handle: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(handle)) return invalidSpec(prefix, "must be an object");
  return (
    checkClosedKeys(handle, CONTAINER_HANDLE_KEYS, prefix) ??
    checkOpaqueId(handle.id, `${prefix}.id`) ??
    checkOpaqueId(handle.name, `${prefix}.name`) ??
    checkContainerScope(handle.scope, `${prefix}.scope`) ??
    checkOpaqueId(handle.imageId, `${prefix}.imageId`)
  );
}

function containerHandlesEqual(a: ContainerHandle, b: ContainerHandle): boolean {
  return a.id === b.id && a.name === b.name && a.imageId === b.imageId && containerScopesEqual(a.scope, b.scope);
}

function checkAttachmentTarget(target: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(target)) return invalidSpec("target", "must be an object");
  if (target.role === "managed") {
    return (
      checkClosedKeys(target, MANAGED_TARGET_KEYS, "target") ??
      checkOpaqueId(target.containerId, "target.containerId") ??
      checkContainerScope(target.scope, "target.scope")
    );
  }
  if (target.role === "proxy") {
    return (
      checkClosedKeys(target, PROXY_TARGET_KEYS, "target") ?? checkOpaqueId(target.containerId, "target.containerId")
    );
  }
  return invalidSpec("target.role", "must be managed or proxy");
}

function checkAttachmentScopePolicy(
  networkScope: NetworkScope,
  proxyContainerId: ContainerId | undefined,
  target: NetworkAttachmentTarget,
): ContainerRuntimeError | null {
  if (target.role === "proxy") {
    if (networkScope.kind !== "sandbox-network") {
      return policyViolation("proxy_not_allowed", "proxy attachment is allowed only on sandbox networks");
    }
    if (proxyContainerId === undefined || target.containerId !== proxyContainerId) {
      return policyViolation("proxy_mismatch", "proxy target must match the configured proxyContainerId");
    }
    return null;
  }
  if (networkScope.kind === "sandbox-network") {
    if (
      target.scope.kind !== "sandbox" ||
      target.scope.projectId !== networkScope.projectId ||
      target.scope.runId !== networkScope.runId
    ) {
      return policyViolation(
        "network_scope_mismatch",
        "sandbox network attachments require a sandbox container in the same project and run",
      );
    }
    return null;
  }
  if (target.scope.kind !== "resource" || target.scope.projectId !== networkScope.projectId) {
    return policyViolation(
      "network_scope_mismatch",
      "resource network attachments require a resource container in the same project",
    );
  }
  return null;
}

function checkStringNoNul(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && !value.includes("\0")
    ? null
    : invalidSpec(field, "must be a string without NUL bytes");
}

function checkNonEmptyStringNoNul(value: unknown, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && value.length > 0 && !value.includes("\0")
    ? null
    : invalidSpec(field, "must be a non-empty string without NUL bytes");
}

function checkContainerExit(exit: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(exit)) return invalidSpec(prefix, "must be a ContainerExit object");
  const closedErr = checkClosedKeys(exit, CONTAINER_EXIT_KEYS, prefix);
  if (closedErr !== null) return closedErr;
  if (
    exit.exitCode !== null &&
    (typeof exit.exitCode !== "number" || !Number.isSafeInteger(exit.exitCode) || exit.exitCode < 0)
  ) {
    return invalidSpec(`${prefix}.exitCode`, "must be null or a non-negative integer exit code");
  }
  const oomErr = checkBoolean(exit.oomKillSeen, `${prefix}.oomKillSeen`);
  if (oomErr !== null) return oomErr;
  if (exit.error !== null && (typeof exit.error !== "string" || exit.error.includes("\0"))) {
    return invalidSpec(`${prefix}.error`, "must be null or a string without NUL bytes");
  }
  return null;
}

function checkRuntimeError(error: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(error)) return invalidSpec(prefix, "must be an error object");
  if (typeof error.kind !== "string" || !Object.hasOwn(RUNTIME_ERROR_KEYS, error.kind)) {
    return invalidSpec(`${prefix}.kind`, "must be a known ContainerRuntimeError kind");
  }
  const kind = error.kind as ContainerRuntimeError["kind"];
  const closedErr = checkClosedKeys(error, RUNTIME_ERROR_KEYS[kind], prefix);
  if (closedErr !== null) return closedErr;

  switch (kind) {
    case "invalid_spec":
      return (
        checkNonEmptyStringNoNul(error.field, `${prefix}.field`) ??
        checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`)
      );
    case "policy_violation":
      return (
        checkNonEmptyStringNoNul(error.rule, `${prefix}.rule`) ??
        checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`)
      );
    case "apparmor_profile_missing":
      return (
        checkNonEmptyStringNoNul(error.profile, `${prefix}.profile`) ??
        checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`)
      );
    case "image_not_found":
      return checkNonEmptyStringNoNul(error.image, `${prefix}.image`);
    case "image_digest_mismatch":
      return (
        checkNonEmptyStringNoNul(error.image, `${prefix}.image`) ??
        checkNonEmptyStringNoNul(error.expected, `${prefix}.expected`) ??
        checkNonEmptyStringNoNul(error.actual, `${prefix}.actual`)
      );
    case "not_found":
      if (error.resource !== "container" && error.resource !== "network" && error.resource !== "exec") {
        return invalidSpec(`${prefix}.resource`, "must be container, network or exec");
      }
      return checkStringNoNul(error.id, `${prefix}.id`);
    case "conflict":
      if (error.resource !== "container" && error.resource !== "network") {
        return invalidSpec(`${prefix}.resource`, "must be container or network");
      }
      return checkNonEmptyStringNoNul(error.name, `${prefix}.name`);
    case "network_in_use":
      return checkNonEmptyStringNoNul(error.id, `${prefix}.id`);
    case "invalid_state":
      return (
        checkStringNoNul(error.id, `${prefix}.id`) ??
        checkNonEmptyStringNoNul(error.expected, `${prefix}.expected`) ??
        checkNonEmptyStringNoNul(error.actual, `${prefix}.actual`)
      );
    case "start_failed":
      return checkOpaqueId(error.id, `${prefix}.id`) ?? checkContainerExit(error.exit, `${prefix}.exit`);
    case "exec_failed":
      return checkOpaqueId(error.id, `${prefix}.id`) ?? checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`);
    case "readback_mismatch":
      return checkStringNoNul(error.id, `${prefix}.id`) ?? checkNonEmptyStringNoNul(error.field, `${prefix}.field`);
    case "timeout":
      return (
        checkNonEmptyStringNoNul(error.operation, `${prefix}.operation`) ??
        checkNonNegativeNumber(error.timeoutMs, `${prefix}.timeoutMs`)
      );
    case "termination_unconfirmed":
      return checkStringNoNul(error.id, `${prefix}.id`) ?? checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`);
    case "output_secret_blocked":
      return checkOpaqueId(error.id, `${prefix}.id`) ?? checkNonEmptyStringNoNul(error.encoding, `${prefix}.encoding`);
    case "scan_unavailable":
      return checkOpaqueId(error.id, `${prefix}.id`) ?? checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`);
    case "unavailable":
      return checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`);
    case "io":
      if (
        error.statusCode !== null &&
        (typeof error.statusCode !== "number" ||
          !Number.isSafeInteger(error.statusCode) ||
          error.statusCode < 100 ||
          error.statusCode > 599)
      ) {
        return invalidSpec(`${prefix}.statusCode`, "must be null or an integer HTTP status code");
      }
      return checkStringNoNul(error.message, `${prefix}.message`);
    case "unsupported":
      return (
        checkNonEmptyStringNoNul(error.capability, `${prefix}.capability`) ??
        checkNonEmptyStringNoNul(error.reason, `${prefix}.reason`)
      );
  }
}

function isUncertainError(error: ContainerRuntimeError): boolean {
  if (error.kind === "timeout" || error.kind === "termination_unconfirmed" || error.kind === "unavailable") {
    return true;
  }
  if (error.kind === "io") {
    return (
      error.statusCode === null ||
      error.statusCode === 408 ||
      error.statusCode === 504 ||
      TRANSPORT_RESET_HINT.test(error.message)
    );
  }
  return false;
}

function resolveFailOutcome(error: unknown, uncertain: unknown): ContainerRuntimeResult<boolean> {
  const errCheck = checkRuntimeError(error, "error");
  if (errCheck !== null) return failError(errCheck);
  if (uncertain !== undefined && typeof uncertain !== "boolean") {
    return failError(invalidSpec("uncertain", "must be a boolean when provided"));
  }
  const derivedUncertain = isUncertainError(error as ContainerRuntimeError);
  if (uncertain !== undefined && uncertain !== derivedUncertain) {
    return failError(
      invalidSpec(
        "uncertain",
        derivedUncertain
          ? "timeout or transport reset failure must transition to uncertain"
          : "definitive failure cannot transition to uncertain",
      ),
    );
  }
  return okState(derivedUncertain);
}

function safeDiagnosticId(candidate: unknown): string {
  return typeof candidate === "string" && SAFE_ID.test(candidate) ? candidate : "";
}

function checkNetworkState(state: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(state)) return invalidSpec("state", "must be a NetworkState object");
  const status = state.status;
  if (typeof status !== "string" || !Object.hasOwn(NETWORK_STATE_KEYS, status)) {
    return invalidSpec("state.status", "must be a valid NetworkStatus");
  }
  const typedStatus = status as NetworkStatus;
  const closedErr = checkClosedKeys(state, NETWORK_STATE_KEYS[typedStatus], "state");
  if (closedErr !== null) return closedErr;

  switch (typedStatus) {
    case "absent":
    case "removed":
      return null;
    case "creating": {
      const baseErr =
        checkSafeId(state.operationId, "state.operationId") ?? checkNetworkScope(state.scope, "state.scope");
      if (baseErr !== null) return baseErr;
      if (state.proxyContainerId !== undefined) {
        const proxyErr = checkOpaqueId(state.proxyContainerId, "state.proxyContainerId");
        if (proxyErr !== null) return proxyErr;
        if ((state.scope as NetworkScope).kind !== "sandbox-network") {
          return policyViolation("proxy_not_allowed", "proxyContainerId is allowed only on sandbox networks");
        }
      }
      return null;
    }
    case "active":
    case "removing": {
      const baseErr =
        checkSafeId(state.operationId, "state.operationId") ?? checkNetworkHandle(state.handle, "state.handle");
      if (baseErr !== null) return baseErr;
      if (state.proxyContainerId !== undefined) {
        const proxyErr = checkOpaqueId(state.proxyContainerId, "state.proxyContainerId");
        if (proxyErr !== null) return proxyErr;
        if ((state.handle as NetworkHandle).scope.kind !== "sandbox-network") {
          return policyViolation("proxy_not_allowed", "proxyContainerId is allowed only on sandbox networks");
        }
      }
      return null;
    }
    case "uncertain": {
      const baseErr =
        checkSafeId(state.operationId, "state.operationId") ?? checkNetworkScope(state.scope, "state.scope");
      if (baseErr !== null) return baseErr;
      if (state.handle !== undefined) {
        const handleErr = checkNetworkHandle(state.handle, "state.handle");
        if (handleErr !== null) return handleErr;
        if (!networkScopesEqual((state.handle as NetworkHandle).scope, state.scope as NetworkScope)) {
          return policyViolation("ownership_mismatch", "network handle scope must match state scope");
        }
      }
      if (state.proxyContainerId !== undefined) {
        const proxyErr = checkOpaqueId(state.proxyContainerId, "state.proxyContainerId");
        if (proxyErr !== null) return proxyErr;
        if ((state.scope as NetworkScope).kind !== "sandbox-network") {
          return policyViolation("proxy_not_allowed", "proxyContainerId is allowed only on sandbox networks");
        }
      }
      return null;
    }
    case "failed": {
      const baseErr =
        checkSafeId(state.operationId, "state.operationId") ?? checkNetworkScope(state.scope, "state.scope");
      if (baseErr !== null) return baseErr;
      if (state.handle !== undefined) {
        const handleErr = checkNetworkHandle(state.handle, "state.handle");
        if (handleErr !== null) return handleErr;
        if (!networkScopesEqual((state.handle as NetworkHandle).scope, state.scope as NetworkScope)) {
          return policyViolation("ownership_mismatch", "network handle scope must match state scope");
        }
      }
      if (state.proxyContainerId !== undefined) {
        const proxyErr = checkOpaqueId(state.proxyContainerId, "state.proxyContainerId");
        if (proxyErr !== null) return proxyErr;
        if ((state.scope as NetworkScope).kind !== "sandbox-network") {
          return policyViolation("proxy_not_allowed", "proxyContainerId is allowed only on sandbox networks");
        }
      }
      if (state.error !== undefined) {
        const errCheck = checkRuntimeError(state.error, "state.error");
        if (errCheck !== null) return errCheck;
      }
      return null;
    }
  }
}

function checkNetworkEventShape(event: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(event)) return invalidSpec("event", "must be a NetworkEvent object");
  const type = event.type;
  if (typeof type !== "string" || !Object.hasOwn(NETWORK_EVENT_KEYS, type)) {
    return invalidSpec("event.type", "must be a valid NetworkEvent type");
  }
  const typedType = type as NetworkEvent["type"];
  const closedErr = checkClosedKeys(event, NETWORK_EVENT_KEYS[typedType], "event");
  if (closedErr !== null) return closedErr;

  if (typedType === "disconnect" || typedType === "remove") {
    const forceErr = checkBoolean(event.force, "force");
    if (forceErr !== null) return forceErr;
  }
  if (typedType === "remove" && event.handle !== undefined) {
    const handleErr = checkNetworkHandle(event.handle, "handle");
    if (handleErr !== null) return handleErr;
  }
  return null;
}

function expectedNetworkStates(event: NetworkEvent): string {
  switch (event.type) {
    case "create":
      return "absent";
    case "created":
      return "creating";
    case "connect":
    case "disconnect":
      return "active";
    case "remove":
      return event.force === true ? "active | failed | uncertain" : "active | failed";
    case "removed":
      return "removing";
    case "fail":
      return "creating | removing";
    case "reconcile":
      return "uncertain | failed";
  }
}

function networkEventId(event: NetworkEvent): string {
  switch (event.type) {
    case "create":
      return isPlainObject(event.spec) ? safeDiagnosticId(event.spec.operationId) : "";
    case "created":
      return isPlainObject(event.handle) ? safeDiagnosticId(event.handle.id) : "";
    case "connect":
    case "disconnect":
      return isPlainObject(event.target) ? safeDiagnosticId(event.target.containerId) : "";
    case "remove":
      return isPlainObject(event.handle) ? safeDiagnosticId(event.handle.id) : "";
    case "removed":
    case "fail":
    case "reconcile":
      return "";
  }
}

function checkNetworkSpec(spec: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(spec)) return invalidSpec("spec", "must be an object");
  return (
    checkClosedKeys(spec, NETWORK_SPEC_KEYS, "spec") ??
    checkSafeId(spec.operationId, "operationId") ??
    checkNetworkScope(spec.scope, "scope")
  );
}

function reconcileNetworkState(
  state: Extract<NetworkState, { readonly status: "uncertain" | "failed" }>,
  event: Extract<NetworkEvent, { readonly type: "reconcile" }>,
): ContainerRuntimeResult<NetworkState> {
  const rawHandle = (event as { readonly handle?: unknown }).handle;
  if (event.observed === "absent") {
    if (rawHandle !== undefined) {
      return failError(invalidSpec("handle", "absent network reconciliation cannot include a handle"));
    }
    return okState(state.handle !== undefined ? { status: "removed" } : { status: "absent" });
  }
  if (event.observed === "active") {
    const handleErr = checkNetworkHandle(rawHandle, "handle");
    if (handleErr !== null) return failError(handleErr);
    const handle = rawHandle as NetworkHandle;
    if (!networkScopesEqual(handle.scope, state.scope)) {
      return failError(policyViolation("ownership_mismatch", "reconciled network handle does not match scope"));
    }
    if (state.handle !== undefined && !networkHandlesEqual(handle, state.handle)) {
      return failError(policyViolation("ownership_mismatch", "reconciled network handle does not match prior handle"));
    }
    return okState({
      status: "active",
      operationId: state.operationId,
      handle,
      ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
    });
  }
  if (event.observed === "failed") {
    let resolvedHandle = state.handle;
    if (rawHandle !== undefined) {
      const handleErr = checkNetworkHandle(rawHandle, "handle");
      if (handleErr !== null) return failError(handleErr);
      const handle = rawHandle as NetworkHandle;
      if (!networkScopesEqual(handle.scope, state.scope)) {
        return failError(policyViolation("ownership_mismatch", "reconciled network handle does not match scope"));
      }
      if (state.handle !== undefined && !networkHandlesEqual(handle, state.handle)) {
        return failError(
          policyViolation("ownership_mismatch", "reconciled network handle does not match prior handle"),
        );
      }
      resolvedHandle = handle;
    }
    return okState({
      status: "failed",
      operationId: state.operationId,
      scope: state.scope,
      ...(resolvedHandle !== undefined ? { handle: resolvedHandle } : {}),
      ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
    });
  }
  return failError(invalidSpec("observed", "must be absent, active or failed"));
}

export function transitionNetwork(
  rawState: NetworkState,
  rawEvent: NetworkEvent,
): ContainerRuntimeResult<NetworkState> {
  const stateSnap = snapshotInput<NetworkState>(rawState, "state");
  if (!stateSnap.ok) return stateSnap;
  const eventSnap = snapshotInput<NetworkEvent>(rawEvent, "event");
  if (!eventSnap.ok) return eventSnap;
  const state = stateSnap.value;
  const event = eventSnap.value;

  const stateErr = checkNetworkState(state);
  if (stateErr !== null) return failError(stateErr);
  const eventErr = checkNetworkEventShape(event);
  if (eventErr !== null) return failError(eventErr);

  switch (state.status) {
    case "absent": {
      if (event.type === "create") {
        const specErr = checkNetworkSpec(event.spec);
        if (specErr !== null) return failError(specErr);
        if (event.proxyContainerId !== undefined) {
          const proxyErr = checkOpaqueId(event.proxyContainerId, "proxyContainerId");
          if (proxyErr !== null) return failError(proxyErr);
          if (event.spec.scope.kind !== "sandbox-network") {
            return failError(
              policyViolation("proxy_not_allowed", "proxyContainerId is allowed only on sandbox networks"),
            );
          }
        }
        return okState({
          status: "creating",
          operationId: event.spec.operationId,
          scope: event.spec.scope,
          ...(event.proxyContainerId !== undefined ? { proxyContainerId: event.proxyContainerId } : {}),
        });
      }
      if (event.type === "remove") {
        return failError({ kind: "not_found", resource: "network", id: "" });
      }
      break;
    }
    case "creating": {
      if (event.type === "created") {
        const handleErr = checkNetworkHandle(event.handle, "handle");
        if (handleErr !== null) return failError(handleErr);
        if (!networkScopesEqual(event.handle.scope, state.scope)) {
          return failError(policyViolation("ownership_mismatch", "created network handle does not match scope"));
        }
        return okState({
          status: "active",
          operationId: state.operationId,
          handle: event.handle,
          ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
        });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            scope: state.scope,
            ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          scope: state.scope,
          ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          error: event.error,
        });
      }
      break;
    }
    case "active": {
      if (event.type === "connect" || event.type === "disconnect") {
        const targetErr = checkAttachmentTarget(event.target);
        if (targetErr !== null) return failError(targetErr);
        const policyErr = checkAttachmentScopePolicy(state.handle.scope, state.proxyContainerId, event.target);
        if (policyErr !== null) return failError(policyErr);
        return okState(state);
      }
      if (event.type === "remove") {
        if (event.handle !== undefined && !networkHandlesEqual(event.handle, state.handle)) {
          return failError(policyViolation("ownership_mismatch", "remove handle does not match active network handle"));
        }
        return okState({
          status: "removing",
          operationId: state.operationId,
          handle: state.handle,
          ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
        });
      }
      break;
    }
    case "removing": {
      if (event.type === "removed") {
        return okState({ status: "removed" });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (!outcome.value && event.error.kind === "network_in_use") {
          return okState({
            status: "active",
            operationId: state.operationId,
            handle: state.handle,
            ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          });
        }
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            scope: state.handle.scope,
            handle: state.handle,
            ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          scope: state.handle.scope,
          handle: state.handle,
          ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          error: event.error,
        });
      }
      break;
    }
    case "removed": {
      if (event.type === "remove") {
        return failError({ kind: "not_found", resource: "network", id: "" });
      }
      break;
    }
    case "uncertain": {
      if (event.type === "reconcile") {
        return reconcileNetworkState(state, event);
      }
      if (event.type === "remove") {
        if (state.handle === undefined) {
          return failError(
            policyViolation("ownership_unverified", "cannot remove an uncertain network without a verified handle"),
          );
        }
        if (event.force === true) {
          if (event.handle !== undefined && !networkHandlesEqual(event.handle, state.handle)) {
            return failError(
              policyViolation("ownership_mismatch", "remove handle does not match verified network handle"),
            );
          }
          return okState({
            status: "removing",
            operationId: state.operationId,
            handle: state.handle,
            ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          });
        }
      }
      break;
    }
    case "failed": {
      if (state.handle !== undefined) {
        if (event.type === "remove") {
          if (event.handle !== undefined && !networkHandlesEqual(event.handle, state.handle)) {
            return failError(
              policyViolation("ownership_mismatch", "remove handle does not match verified network handle"),
            );
          }
          return okState({
            status: "removing",
            operationId: state.operationId,
            handle: state.handle,
            ...(state.proxyContainerId !== undefined ? { proxyContainerId: state.proxyContainerId } : {}),
          });
        }
        if (event.type === "reconcile") {
          return reconcileNetworkState(state, event);
        }
      }
      break;
    }
  }
  return failError(invalidState(networkEventId(event), expectedNetworkStates(event), state.status));
}

function checkPartialLimits(limits: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(limits)) return invalidSpec("limits", "must be an object");
  const closedErr = checkClosedKeys(limits, RESOURCE_LIMITS_KEYS, "limits");
  if (closedErr !== null) return closedErr;
  if (limits.pids !== undefined) {
    const err = checkPositiveInt(limits.pids, "limits.pids");
    if (err !== null) return err;
  }
  if (limits.memoryBytes !== undefined) {
    const err = checkPositiveInt(limits.memoryBytes, "limits.memoryBytes");
    if (err !== null) return err;
  }
  if (limits.cpus !== undefined) {
    const err = checkPositiveNumber(limits.cpus, "limits.cpus");
    if (err !== null) return err;
  }
  if (limits.shmBytes !== undefined) {
    const err = checkPositiveInt(limits.shmBytes, "limits.shmBytes");
    if (err !== null) return err;
  }
  return null;
}

function checkFullLimits(limits: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(limits)) return invalidSpec("limits", "must be an object");
  return (
    checkClosedKeys(limits, RESOURCE_LIMITS_KEYS, "limits") ??
    checkPositiveInt(limits.pids, "limits.pids") ??
    checkPositiveInt(limits.memoryBytes, "limits.memoryBytes") ??
    checkPositiveNumber(limits.cpus, "limits.cpus") ??
    checkPositiveInt(limits.shmBytes, "limits.shmBytes")
  );
}

function checkEnvMap(env: unknown, field: string): ContainerRuntimeError | null {
  if (!isPlainObject(env)) return invalidSpec(field, "must be a plain object mapping environment keys to strings");
  for (const [key, value] of Object.entries(env)) {
    if (!ENV_KEY.test(key) || typeof value !== "string" || value.includes("\0")) {
      return invalidSpec(
        field,
        "environment keys must be valid identifiers and values must be strings without NUL bytes",
      );
    }
  }
  return null;
}

function checkSandboxEnvAllowlist(
  env: Readonly<Record<string, string>>,
  authMode: SandboxAuthMode,
  profileClass: SandboxProfileClass,
): ContainerRuntimeError | null {
  const allowClaudeToken = authMode === "token_in_sandbox_exception" && profileClass === "sandbox-claude";
  for (const key of Object.keys(env)) {
    if (SANDBOX_RUN_ENV_ALLOWLIST.has(key)) continue;
    if (key === "CLAUDE_CODE_OAUTH_TOKEN" && allowClaudeToken) continue;
    return policyViolation(
      "env_allowlist",
      `environment key "${key}" is not allowed for ${profileClass} under ${authMode}`,
    );
  }
  return null;
}

function checkArgv(argv: unknown, field: string): ContainerRuntimeError | null {
  if (!Array.isArray(argv)) {
    return invalidSpec(field, "must be an array of strings");
  }
  if (argv.length === 0 || !(0 in argv) || typeof argv[0] !== "string" || argv[0].length === 0) {
    return invalidSpec(field, "must contain at least one non-empty argument");
  }
  for (let i = 0; i < argv.length; i++) {
    if (!(i in argv) || typeof argv[i] !== "string" || argv[i].includes("\0")) {
      return invalidSpec(field, "arguments must be strings without NUL bytes");
    }
  }
  return null;
}

function checkSandboxImage(
  image: string,
  profileClass: SandboxProfileClass,
  imagePolicy: unknown,
): ContainerRuntimeError | null {
  if (imagePolicy === undefined) {
    return PINNED_IMAGE_REF.test(image)
      ? null
      : policyViolation(
          "image_pinning",
          "sandbox images must be pinned by @sha256 digest unless explicit local_dev image trust is provided",
        );
  }
  if (!isPlainObject(imagePolicy)) {
    return invalidSpec("imagePolicy", "must be an object");
  }
  if (imagePolicy.mode === "manifest") {
    const closedErr = checkClosedKeys(imagePolicy, MANIFEST_POLICY_KEYS, "imagePolicy");
    if (closedErr !== null) return closedErr;
    if (!isPlainObject(imagePolicy.approvedDigests)) {
      return invalidSpec("imagePolicy.approvedDigests", "must be a map of profile classes to digest lists");
    }
    const digestsClosedErr = checkClosedKeys(
      imagePolicy.approvedDigests,
      SANDBOX_PROFILE_CLASSES,
      "imagePolicy.approvedDigests",
    );
    if (digestsClosedErr !== null) return digestsClosedErr;
    for (const [cls, candidate] of Object.entries(imagePolicy.approvedDigests)) {
      if (!Array.isArray(candidate)) {
        return invalidSpec(`imagePolicy.approvedDigests.${cls}`, "must be an array of pinned image digests");
      }
      for (const ref of candidate) {
        if (typeof ref !== "string" || !PINNED_IMAGE_REF.test(ref)) {
          return invalidSpec(`imagePolicy.approvedDigests.${cls}`, "entries must be @sha256 pinned image refs");
        }
      }
    }
    const approved = Object.hasOwn(imagePolicy.approvedDigests, profileClass)
      ? (imagePolicy.approvedDigests[profileClass] as readonly string[])
      : undefined;
    if (approved === undefined) {
      return invalidSpec(`imagePolicy.approvedDigests.${profileClass}`, "must be an array of pinned image digests");
    }
    if (!PINNED_IMAGE_REF.test(image) || !approved.includes(image)) {
      return policyViolation("image_trust", `image is not approved for ${profileClass} in manifest policy`);
    }
    return null;
  }
  if (imagePolicy.mode === "local_dev") {
    const closedErr = checkClosedKeys(imagePolicy, LOCAL_DEV_POLICY_KEYS, "imagePolicy");
    if (closedErr !== null) return closedErr;
    if (!isPlainObject(imagePolicy.localTrustedImages)) {
      return invalidSpec("imagePolicy.localTrustedImages", "must be a map of profile classes to trusted local entries");
    }
    const mapClosedErr = checkClosedKeys(
      imagePolicy.localTrustedImages,
      SANDBOX_PROFILE_CLASSES,
      "imagePolicy.localTrustedImages",
    );
    if (mapClosedErr !== null) return mapClosedErr;
    for (const [cls, candidate] of Object.entries(imagePolicy.localTrustedImages)) {
      if (!isPlainObject(candidate)) {
        return invalidSpec(`imagePolicy.localTrustedImages.${cls}`, "must be an object");
      }
      const entryClosedErr = checkClosedKeys(candidate, LOCAL_DEV_ENTRY_KEYS, `imagePolicy.localTrustedImages.${cls}`);
      if (entryClosedErr !== null) return entryClosedErr;
      const tagErr = checkOpaqueId(candidate.tag, `imagePolicy.localTrustedImages.${cls}.tag`);
      if (tagErr !== null) return tagErr;
      if (
        candidate.expectedImageId !== undefined &&
        (typeof candidate.expectedImageId !== "string" || !SHA256_IMAGE_ID.test(candidate.expectedImageId))
      ) {
        return invalidSpec(
          `imagePolicy.localTrustedImages.${cls}.expectedImageId`,
          "must be a sha256 image digest when provided",
        );
      }
    }
    const entry = Object.hasOwn(imagePolicy.localTrustedImages, profileClass)
      ? (imagePolicy.localTrustedImages[profileClass] as { readonly tag: string; readonly expectedImageId?: string })
      : undefined;
    if (entry === undefined) {
      return policyViolation("image_trust", `no local_dev image entry configured for ${profileClass}`);
    }
    if (image !== entry.tag) {
      return policyViolation("image_trust", `image does not match local_dev trusted tag for ${profileClass}`);
    }
    if (profileClass === "sandbox-agy" && typeof entry.expectedImageId === "string") {
      for (const strictClass of STRICT_SANDBOX_CLASSES) {
        const strictEntry = Object.hasOwn(imagePolicy.localTrustedImages, strictClass)
          ? (imagePolicy.localTrustedImages[strictClass] as { readonly expectedImageId?: string })
          : undefined;
        if (strictEntry !== undefined && strictEntry.expectedImageId === entry.expectedImageId) {
          return policyViolation(
            "image_trust",
            "sandbox-agy expectedImageId must differ from every strict sandbox image class",
          );
        }
      }
    }
    return null;
  }
  return invalidSpec("imagePolicy.mode", "must be manifest or local_dev");
}

function hasSocketPath(path: string): boolean {
  return path.split("/").some((segment) => segment.endsWith(".sock"));
}

function checkProviderProfileConsistency(
  provider: ProviderKind,
  profileClass: SandboxProfileClass,
): ContainerRuntimeError | null {
  if (
    (profileClass === "sandbox-claude" && provider !== "claude") ||
    (profileClass === "sandbox-codex" && provider !== "codex") ||
    (profileClass === "sandbox-agy" && provider !== "agy")
  ) {
    return invalidSpec("provider", `provider "${provider}" does not match profileClass "${profileClass}"`);
  }
  return null;
}

function checkSkills(skills: unknown): ContainerRuntimeError | null {
  if (!Array.isArray(skills) || skills.length === 0) return invalidSpec("skills", "must be a non-empty array");
  const ids = new Set<unknown>();
  for (const skill of skills) {
    if (!isPlainObject(skill)) return invalidSpec("skills", "must hold skill mounts");
    const err = checkClosedKeys(skill, SKILL_MOUNT_KEYS, "skills") ?? checkSafeId(skill.skillId, "skills.skillId");
    if (err !== null) return err;
    if (typeof skill.digest !== "string" || !SHA256_IMAGE_ID.test(skill.digest))
      return invalidSpec("skills.digest", "must be sha256: and 64 lowercase hex digits");
    if (ids.has(skill.skillId)) return invalidSpec("skills.skillId", "must be unique");
    ids.add(skill.skillId);
  }
  return null;
}

function checkSandboxSpec(spec: unknown, imagePolicy: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(spec)) return invalidSpec("spec", "must be an object");
  const closedErr = checkClosedKeys(spec, SANDBOX_SPEC_KEYS, "spec");
  if (closedErr !== null) return closedErr;

  const scopeErr = checkContainerScope(spec.scope, "scope");
  if (scopeErr !== null) return scopeErr;
  if ((spec.scope as ContainerScope).kind !== "sandbox") return invalidSpec("scope.kind", "must be sandbox");

  const baseErr =
    checkSafeId(spec.operationId, "operationId") ??
    checkOpaqueId(spec.image, "image") ??
    checkOpaqueId(spec.networkId, "networkId") ??
    checkEnvMap(spec.env, "env");
  if (baseErr !== null) return baseErr;

  if (spec.provider !== "claude" && spec.provider !== "codex" && spec.provider !== "agy") {
    return invalidSpec("provider", "must be claude, codex or agy");
  }
  if (typeof spec.profileClass !== "string" || !SANDBOX_PROFILE_CLASSES.has(spec.profileClass)) {
    return invalidSpec("profileClass", "must be a supported sandbox profile class");
  }
  const profileClass = spec.profileClass as SandboxProfileClass;
  const consistencyErr = checkProviderProfileConsistency(spec.provider, profileClass);
  if (consistencyErr !== null) return consistencyErr;

  if (spec.authMode !== "native_isolated" && spec.authMode !== "token_in_sandbox_exception") {
    return invalidSpec("authMode", "must be native_isolated or token_in_sandbox_exception");
  }
  if (spec.workspace !== "isolated_clone" && spec.workspace !== "read_only_clone" && spec.workspace !== "none") {
    return invalidSpec("workspace", "must be isolated_clone, read_only_clone or none");
  }
  if (spec.skills !== undefined) {
    const skillsErr = checkSkills(spec.skills);
    if (skillsErr !== null) return skillsErr;
  }
  if (spec.networkId === "host") {
    return policyViolation("no_host_namespace", "sandbox containers cannot join the host network namespace");
  }
  const imageErr = checkSandboxImage(spec.image as string, profileClass, imagePolicy);
  if (imageErr !== null) return imageErr;

  if (spec.authMode === "token_in_sandbox_exception" && spec.outputScanner === undefined) {
    return policyViolation("output_scanner_required", "token_in_sandbox_exception requires an OutputScanner");
  }
  const envPolicyErr = checkSandboxEnvAllowlist(
    spec.env as Readonly<Record<string, string>>,
    spec.authMode,
    profileClass,
  );
  if (envPolicyErr !== null) return envPolicyErr;

  if (spec.limits !== undefined) {
    const limitsErr = checkPartialLimits(spec.limits);
    if (limitsErr !== null) return limitsErr;
  }
  if (spec.oneshotCommand !== undefined) {
    const cmdErr = checkArgv(spec.oneshotCommand, "oneshotCommand");
    if (cmdErr !== null) return cmdErr;
  }
  return null;
}

function checkResourceSpec(spec: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(spec)) return invalidSpec("spec", "must be an object");
  const closedErr = checkClosedKeys(spec, RESOURCE_SPEC_KEYS, "spec");
  if (closedErr !== null) return closedErr;

  const scopeErr = checkContainerScope(spec.scope, "scope");
  if (scopeErr !== null) return scopeErr;
  if ((spec.scope as ContainerScope).kind !== "resource") return invalidSpec("scope.kind", "must be resource");

  const idErr =
    checkSafeId(spec.operationId, "operationId") ??
    checkOpaqueId(spec.image, "image") ??
    checkOpaqueId(spec.networkId, "networkId");
  if (idErr !== null) return idErr;

  if (spec.networkId === "host") {
    return policyViolation("no_host_namespace", "resource containers cannot join the host network namespace");
  }
  const limitsErr = checkFullLimits(spec.limits);
  if (limitsErr !== null) return limitsErr;

  if (spec.command !== undefined) {
    const cmdErr = checkArgv(spec.command, "command");
    if (cmdErr !== null) return cmdErr;
  }
  if (spec.env !== undefined) {
    const envErr = checkEnvMap(spec.env, "env");
    if (envErr !== null) return envErr;
  }
  if (spec.mounts !== undefined) {
    if (!Array.isArray(spec.mounts)) return invalidSpec("mounts", "must be an array");
    for (let i = 0; i < spec.mounts.length; i++) {
      if (!(i in spec.mounts) || !isPlainObject(spec.mounts[i])) {
        return invalidSpec(`mounts[${i}]`, "must be a mount object");
      }
      const mount = spec.mounts[i] as Record<string, unknown>;
      const mountClosedErr = checkClosedKeys(mount, RESOURCE_MOUNT_KEYS, `mounts[${i}]`);
      if (mountClosedErr !== null) return mountClosedErr;
      const readOnlyErr = checkBoolean(mount.readOnly, "mounts.readOnly");
      if (readOnlyErr !== null) return readOnlyErr;
      if (
        typeof mount.relativeSubpath !== "string" ||
        mount.relativeSubpath.length === 0 ||
        mount.relativeSubpath.includes("\0") ||
        mount.relativeSubpath.includes("\\") ||
        mount.relativeSubpath.startsWith("/")
      ) {
        return invalidSpec("mounts.relativeSubpath", "must be a non-empty relative path");
      }
      const segments = mount.relativeSubpath.split("/");
      if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
        return invalidSpec("mounts.relativeSubpath", "must not contain empty, current or parent path segments");
      }
      if (
        typeof mount.target !== "string" ||
        !mount.target.startsWith("/") ||
        mount.target === "/" ||
        mount.target.includes("\0") ||
        mount.target.includes("\\") ||
        mount.target
          .slice(1)
          .split("/")
          .some((segment) => segment.length === 0 || segment === "." || segment === "..")
      ) {
        return invalidSpec("mounts.target", "must be a canonical absolute container subpath");
      }
      if (hasSocketPath(mount.relativeSubpath) || hasSocketPath(mount.target)) {
        return policyViolation("no_socket_mount", "resource containers cannot mount Unix socket paths");
      }
    }
  }
  if (spec.loopbackPorts !== undefined) {
    if (!Array.isArray(spec.loopbackPorts)) return invalidSpec("loopbackPorts", "must be an array");
    for (let i = 0; i < spec.loopbackPorts.length; i++) {
      if (!(i in spec.loopbackPorts) || !isPlainObject(spec.loopbackPorts[i])) {
        return invalidSpec(`loopbackPorts[${i}]`, "must be a loopback port object");
      }
      const port = spec.loopbackPorts[i] as Record<string, unknown>;
      const portClosedErr = checkClosedKeys(port, LOOPBACK_PORT_KEYS, `loopbackPorts[${i}]`);
      if (portClosedErr !== null) return portClosedErr;
      if (
        typeof port.containerPort !== "number" ||
        !Number.isSafeInteger(port.containerPort) ||
        port.containerPort < 1 ||
        port.containerPort > 65_535
      ) {
        return invalidSpec("loopbackPorts.containerPort", "must be an integer port between 1 and 65535");
      }
      if (
        port.hostPort !== undefined &&
        (typeof port.hostPort !== "number" ||
          !Number.isSafeInteger(port.hostPort) ||
          port.hostPort < 1 ||
          port.hostPort > 65_535)
      ) {
        return invalidSpec("loopbackPorts.hostPort", "must be an integer port between 1 and 65535");
      }
    }
  }
  return null;
}

function checkExecSpec(cmd: unknown, context: ContainerRuntimeContext): ContainerRuntimeError | null {
  if (!isPlainObject(cmd)) return invalidSpec("cmd", "must be an ExecSpec object");
  const closedErr = checkClosedKeys(cmd, EXEC_SPEC_KEYS, "cmd");
  if (closedErr !== null) return closedErr;

  const argvErr = checkArgv(cmd.argv, "argv");
  if (argvErr !== null) return argvErr;

  if (cmd.env !== undefined) {
    const envErr = checkEnvMap(cmd.env, "env");
    if (envErr !== null) return envErr;
    if (context.kind === "sandbox") {
      const policyErr = checkSandboxEnvAllowlist(
        cmd.env as Readonly<Record<string, string>>,
        context.authMode,
        context.profileClass,
      );
      if (policyErr !== null) return policyErr;
    }
  }
  if (
    cmd.workdir !== undefined &&
    (typeof cmd.workdir !== "string" || !cmd.workdir.startsWith("/") || cmd.workdir.includes("\0"))
  ) {
    return invalidSpec("workdir", "must be an absolute container path without NUL bytes");
  }
  if (cmd.stopTimeoutMs !== undefined) {
    const timeoutErr = checkNonNegativeNumber(cmd.stopTimeoutMs, "stopTimeoutMs");
    if (timeoutErr !== null) return timeoutErr;
  }
  if (cmd.cancelPolicy !== undefined && cmd.cancelPolicy !== "stop_container" && cmd.cancelPolicy !== "confirm_only") {
    return invalidSpec("cancelPolicy", "must be stop_container or confirm_only");
  }
  if (
    context.kind === "sandbox" &&
    context.authMode === "token_in_sandbox_exception" &&
    cmd.outputScanner === undefined &&
    !context.hasOutputScanner
  ) {
    return policyViolation("output_scanner_required", "token_in_sandbox_exception requires an OutputScanner for exec");
  }
  return null;
}

function checkConfirmedExit(exit: unknown, prefix: string): ContainerRuntimeError | null {
  const baseErr = checkContainerExit(exit, prefix);
  if (baseErr !== null) return baseErr;
  if (typeof (exit as ContainerExit).exitCode !== "number") {
    return invalidSpec(`${prefix}.exitCode`, "must be a confirmed non-negative integer exit code");
  }
  return null;
}

function checkContainerContext(context: unknown, prefix: string): ContainerRuntimeError | null {
  if (!isPlainObject(context)) return invalidSpec(prefix, "must be a ContainerRuntimeContext object");
  if (context.kind === "sandbox") {
    const closedErr = checkClosedKeys(context, SANDBOX_CONTEXT_KEYS, prefix);
    if (closedErr !== null) return closedErr;
    const scopeErr = checkContainerScope(context.scope, `${prefix}.scope`);
    if (scopeErr !== null) return scopeErr;
    if ((context.scope as ContainerScope).kind !== "sandbox") {
      return invalidSpec(`${prefix}.scope.kind`, "must be sandbox");
    }
    if (context.provider !== "claude" && context.provider !== "codex" && context.provider !== "agy") {
      return invalidSpec(`${prefix}.provider`, "must be claude, codex or agy");
    }
    if (typeof context.profileClass !== "string" || !SANDBOX_PROFILE_CLASSES.has(context.profileClass)) {
      return invalidSpec(`${prefix}.profileClass`, "must be a supported sandbox profile class");
    }
    const consistencyErr = checkProviderProfileConsistency(
      context.provider,
      context.profileClass as SandboxProfileClass,
    );
    if (consistencyErr !== null) return consistencyErr;
    if (context.authMode !== "native_isolated" && context.authMode !== "token_in_sandbox_exception") {
      return invalidSpec(`${prefix}.authMode`, "must be native_isolated or token_in_sandbox_exception");
    }
    return checkBoolean(context.hasOutputScanner, `${prefix}.hasOutputScanner`);
  }
  if (context.kind === "resource") {
    const closedErr = checkClosedKeys(context, RESOURCE_CONTEXT_KEYS, prefix);
    if (closedErr !== null) return closedErr;
    const scopeErr = checkContainerScope(context.scope, `${prefix}.scope`);
    if (scopeErr !== null) return scopeErr;
    if ((context.scope as ContainerScope).kind !== "resource") {
      return invalidSpec(`${prefix}.scope.kind`, "must be resource");
    }
    return null;
  }
  return invalidSpec(`${prefix}.kind`, "must be sandbox or resource");
}

function checkContainerState(state: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(state)) return invalidSpec("state", "must be a ContainerState object");
  const status = state.status;
  if (typeof status !== "string" || !Object.hasOwn(CONTAINER_STATE_KEYS, status)) {
    return invalidSpec("state.status", "must be a valid ContainerStatus");
  }
  const typedStatus = status as ContainerStatus;
  const closedErr = checkClosedKeys(state, CONTAINER_STATE_KEYS[typedStatus], "state");
  if (closedErr !== null) return closedErr;

  if (typedStatus === "absent" || typedStatus === "removed") return null;

  const baseErr =
    checkSafeId(state.operationId, "state.operationId") ?? checkContainerContext(state.context, "state.context");
  if (baseErr !== null) return baseErr;

  const context = state.context as ContainerRuntimeContext;
  const requiresHandle =
    typedStatus === "created" ||
    typedStatus === "starting" ||
    typedStatus === "running" ||
    typedStatus === "stopping" ||
    typedStatus === "exited" ||
    typedStatus === "removing";

  if (requiresHandle) {
    const handleErr = checkContainerHandle(state.handle, "state.handle");
    if (handleErr !== null) return handleErr;
    if (!containerScopesEqual((state.handle as ContainerHandle).scope, context.scope)) {
      return policyViolation("ownership_mismatch", "container handle scope must match state scope");
    }
  } else if (state.handle !== undefined) {
    const handleErr = checkContainerHandle(state.handle, "state.handle");
    if (handleErr !== null) return handleErr;
    if (!containerScopesEqual((state.handle as ContainerHandle).scope, context.scope)) {
      return policyViolation("ownership_mismatch", "container handle scope must match state scope");
    }
  }

  if (typedStatus === "exited") {
    const exitErr = checkConfirmedExit(state.exit, "state.exit");
    if (exitErr !== null) return exitErr;
  }
  if (typedStatus === "failed" && state.error !== undefined) {
    const errCheck = checkRuntimeError(state.error, "state.error");
    if (errCheck !== null) return errCheck;
  }
  return null;
}

function checkContainerEventShape(event: unknown): ContainerRuntimeError | null {
  if (!isPlainObject(event)) return invalidSpec("event", "must be a ContainerEvent object");
  const type = event.type;
  if (typeof type !== "string" || !Object.hasOwn(CONTAINER_EVENT_KEYS, type)) {
    return invalidSpec("event.type", "must be a valid ContainerEvent type");
  }
  const typedType = type as ContainerEvent["type"];
  const closedErr = checkClosedKeys(event, CONTAINER_EVENT_KEYS[typedType], "event");
  if (closedErr !== null) return closedErr;

  if (typedType === "remove") {
    const forceErr = checkBoolean(event.force, "force");
    if (forceErr !== null) return forceErr;
    if (event.handle !== undefined) {
      const handleErr = checkContainerHandle(event.handle, "handle");
      if (handleErr !== null) return handleErr;
    }
  }
  return null;
}

function expectedContainerStates(event: ContainerEvent): string {
  switch (event.type) {
    case "create_sandbox":
    case "create_resource":
      return "absent";
    case "created":
      return "validating | creating";
    case "start":
      return "created";
    case "started":
      return "starting";
    case "exec":
    case "cancel_exec":
      return "running";
    case "wait":
      return "running | exited";
    case "stop":
      return "created | running | exited";
    case "exited":
      return "starting | running | stopping";
    case "remove":
      return event.force === true
        ? "running | stopping | created | exited | failed | uncertain"
        : "created | exited | failed";
    case "removed":
      return "removing";
    case "fail":
      return "validating | creating | starting | stopping | removing";
    case "reconcile":
      return "uncertain | failed";
  }
}

function containerEventId(event: ContainerEvent): string {
  switch (event.type) {
    case "create_sandbox":
    case "create_resource":
      return isPlainObject(event.spec) ? safeDiagnosticId(event.spec.operationId) : "";
    case "created":
      return isPlainObject(event.handle) ? safeDiagnosticId(event.handle.id) : "";
    case "cancel_exec":
      return safeDiagnosticId(event.execId);
    case "remove":
      return isPlainObject(event.handle) ? safeDiagnosticId(event.handle.id) : "";
    case "start":
    case "started":
    case "exec":
    case "wait":
    case "stop":
    case "exited":
    case "removed":
    case "fail":
    case "reconcile":
      return "";
  }
}

function verifyRemoveHandle(
  stateHandle: ContainerHandle | undefined,
  eventHandle: ContainerHandle | undefined,
): ContainerRuntimeError | null {
  if (stateHandle === undefined) {
    return policyViolation("ownership_unverified", "cannot remove a container without a verified owned handle");
  }
  if (eventHandle !== undefined && !containerHandlesEqual(eventHandle, stateHandle)) {
    return policyViolation("ownership_mismatch", "remove handle does not match verified container handle");
  }
  return null;
}

function reconcileContainerState(
  state: Extract<ContainerState, { readonly status: "uncertain" | "failed" }>,
  event: Extract<ContainerEvent, { readonly type: "reconcile" }>,
): ContainerRuntimeResult<ContainerState> {
  const rawHandle = (event as { readonly handle?: unknown }).handle;
  const rawExit = (event as { readonly exit?: unknown }).exit;
  if (event.observed === "absent") {
    if (rawHandle !== undefined) {
      return failError(invalidSpec("handle", "absent container reconciliation cannot include a handle"));
    }
    if (rawExit !== undefined) {
      return failError(invalidSpec("exit", "absent container reconciliation cannot include an exit"));
    }
    return okState(state.handle !== undefined ? { status: "removed" } : { status: "absent" });
  }
  if (event.observed === "created" || event.observed === "running") {
    if (rawExit !== undefined) {
      return failError(invalidSpec("exit", `${event.observed} container reconciliation cannot include an exit`));
    }
    const handleErr = checkContainerHandle(rawHandle, "handle");
    if (handleErr !== null) return failError(handleErr);
    const handle = rawHandle as ContainerHandle;
    if (!containerScopesEqual(handle.scope, state.context.scope)) {
      return failError(policyViolation("ownership_mismatch", "reconciled container handle does not match scope"));
    }
    if (state.handle !== undefined && !containerHandlesEqual(handle, state.handle)) {
      return failError(
        policyViolation("ownership_mismatch", "reconciled container handle does not match prior handle"),
      );
    }
    return okState({
      status: event.observed,
      operationId: state.operationId,
      context: state.context,
      handle,
    });
  }
  if (event.observed === "exited") {
    const handleErr = checkContainerHandle(rawHandle, "handle");
    if (handleErr !== null) return failError(handleErr);
    const exitErr = checkConfirmedExit(rawExit, "exit");
    if (exitErr !== null) return failError(exitErr);
    const handle = rawHandle as ContainerHandle;
    if (!containerScopesEqual(handle.scope, state.context.scope)) {
      return failError(policyViolation("ownership_mismatch", "reconciled container handle does not match scope"));
    }
    if (state.handle !== undefined && !containerHandlesEqual(handle, state.handle)) {
      return failError(
        policyViolation("ownership_mismatch", "reconciled container handle does not match prior handle"),
      );
    }
    return okState({
      status: "exited",
      operationId: state.operationId,
      context: state.context,
      handle,
      exit: rawExit as ConfirmedContainerExit,
    });
  }
  if (event.observed === "failed") {
    if (rawExit !== undefined) {
      return failError(invalidSpec("exit", "failed container reconciliation cannot include an exit"));
    }
    let resolvedHandle = state.handle;
    if (rawHandle !== undefined) {
      const handleErr = checkContainerHandle(rawHandle, "handle");
      if (handleErr !== null) return failError(handleErr);
      const handle = rawHandle as ContainerHandle;
      if (!containerScopesEqual(handle.scope, state.context.scope)) {
        return failError(policyViolation("ownership_mismatch", "reconciled container handle does not match scope"));
      }
      if (state.handle !== undefined && !containerHandlesEqual(handle, state.handle)) {
        return failError(
          policyViolation("ownership_mismatch", "reconciled container handle does not match prior handle"),
        );
      }
      resolvedHandle = handle;
    }
    return okState({
      status: "failed",
      operationId: state.operationId,
      context: state.context,
      ...(resolvedHandle !== undefined ? { handle: resolvedHandle } : {}),
    });
  }
  return failError(invalidSpec("observed", "must be absent, created, running, exited or failed"));
}

export function transitionContainer(
  rawState: ContainerState,
  rawEvent: ContainerEvent,
): ContainerRuntimeResult<ContainerState> {
  const stateSnap = snapshotInput<ContainerState>(rawState, "state");
  if (!stateSnap.ok) return stateSnap;
  const eventSnap = snapshotInput<ContainerEvent>(rawEvent, "event", CONTAINER_EVENT_OPAQUE_FIELDS);
  if (!eventSnap.ok) return eventSnap;
  const state = stateSnap.value;
  const event = eventSnap.value;

  const stateErr = checkContainerState(state);
  if (stateErr !== null) return failError(stateErr);
  const eventErr = checkContainerEventShape(event);
  if (eventErr !== null) return failError(eventErr);

  switch (state.status) {
    case "absent": {
      if (event.type === "create_sandbox") {
        const specErr = checkSandboxSpec(event.spec, event.imagePolicy);
        if (specErr !== null) return failError(specErr);
        return okState({
          status: "creating",
          operationId: event.spec.operationId,
          context: {
            kind: "sandbox",
            scope: event.spec.scope,
            provider: event.spec.provider,
            profileClass: event.spec.profileClass,
            authMode: event.spec.authMode,
            hasOutputScanner: event.spec.outputScanner !== undefined,
          },
        });
      }
      if (event.type === "create_resource") {
        const specErr = checkResourceSpec(event.spec);
        if (specErr !== null) return failError(specErr);
        return okState({
          status: "creating",
          operationId: event.spec.operationId,
          context: {
            kind: "resource",
            scope: event.spec.scope,
          },
        });
      }
      break;
    }
    case "validating":
    case "creating": {
      if (event.type === "created") {
        const handleErr = checkContainerHandle(event.handle, "handle");
        if (handleErr !== null) return failError(handleErr);
        if (!containerScopesEqual(event.handle.scope, state.context.scope)) {
          return failError(policyViolation("ownership_mismatch", "created container handle does not match scope"));
        }
        return okState({
          status: "created",
          operationId: state.operationId,
          context: state.context,
          handle: event.handle,
        });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            context: state.context,
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          context: state.context,
          error: event.error,
        });
      }
      break;
    }
    case "created": {
      if (event.type === "start") {
        return okState({
          status: "starting",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        return timeoutErr === null ? okState(state) : failError(timeoutErr);
      }
      if (event.type === "remove") {
        const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
        if (ownershipErr !== null) return failError(ownershipErr);
        return okState({
          status: "removing",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      break;
    }
    case "starting": {
      if (event.type === "started") {
        return okState({
          status: "running",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      if (event.type === "exited") {
        const exitErr = checkConfirmedExit(event.exit, "exit");
        if (exitErr !== null) return failError(exitErr);
        return okState({
          status: "exited",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          exit: event.exit,
        });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            context: state.context,
            handle: state.handle,
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          error: event.error,
        });
      }
      break;
    }
    case "running": {
      if (event.type === "exec") {
        const execErr = checkExecSpec(event.cmd, state.context);
        return execErr === null ? okState(state) : failError(execErr);
      }
      if (event.type === "wait") {
        return okState(state);
      }
      if (event.type === "exited") {
        const exitErr = checkConfirmedExit(event.exit, "exit");
        if (exitErr !== null) return failError(exitErr);
        return okState({
          status: "exited",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          exit: event.exit,
        });
      }
      if (event.type === "cancel_exec") {
        const idErr = checkOpaqueId(event.execId, "execId");
        if (idErr !== null) return failError(idErr);
        if (event.outcome !== undefined && event.outcome !== "exited_naturally" && event.outcome !== "stop_container") {
          return failError(invalidSpec("outcome", "must be exited_naturally or stop_container"));
        }
        if (
          event.cancelPolicy !== undefined &&
          event.cancelPolicy !== "stop_container" &&
          event.cancelPolicy !== "confirm_only"
        ) {
          return failError(invalidSpec("cancelPolicy", "must be stop_container or confirm_only"));
        }
        if (
          state.context.kind === "resource" &&
          event.outcome === "exited_naturally" &&
          event.cancelPolicy !== "stop_container"
        ) {
          return okState(state);
        }
        return okState({
          status: "stopping",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        if (timeoutErr !== null) return failError(timeoutErr);
        return okState({
          status: "stopping",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      if (event.type === "remove" && event.force === true) {
        const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
        if (ownershipErr !== null) return failError(ownershipErr);
        return okState({
          status: "removing",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      break;
    }
    case "stopping": {
      if (event.type === "exited") {
        const exitErr = checkConfirmedExit(event.exit, "exit");
        if (exitErr !== null) return failError(exitErr);
        return okState({
          status: "exited",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          exit: event.exit,
        });
      }
      if (event.type === "remove" && event.force === true) {
        const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
        if (ownershipErr !== null) return failError(ownershipErr);
        return okState({
          status: "removing",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            context: state.context,
            handle: state.handle,
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          error: event.error,
        });
      }
      break;
    }
    case "exited": {
      if (event.type === "wait") {
        return okState(state);
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        return timeoutErr === null ? okState(state) : failError(timeoutErr);
      }
      if (event.type === "remove") {
        const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
        if (ownershipErr !== null) return failError(ownershipErr);
        return okState({
          status: "removing",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
        });
      }
      break;
    }
    case "removing": {
      if (event.type === "removed") {
        return okState({ status: "removed" });
      }
      if (event.type === "fail") {
        const outcome = resolveFailOutcome(event.error, event.uncertain);
        if (!outcome.ok) return outcome;
        if (outcome.value) {
          return okState({
            status: "uncertain",
            operationId: state.operationId,
            context: state.context,
            handle: state.handle,
          });
        }
        return okState({
          status: "failed",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle,
          error: event.error,
        });
      }
      break;
    }
    case "removed":
      break;
    case "uncertain": {
      if (event.type === "reconcile") {
        return reconcileContainerState(state, event);
      }
      if (event.type === "remove") {
        if (state.handle === undefined) {
          return failError(
            policyViolation("ownership_unverified", "cannot remove an uncertain container without a verified handle"),
          );
        }
        if (event.force === true) {
          const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
          if (ownershipErr !== null) return failError(ownershipErr);
          return okState({
            status: "removing",
            operationId: state.operationId,
            context: state.context,
            handle: state.handle,
          });
        }
      }
      break;
    }
    case "failed": {
      if (event.type === "remove") {
        const ownershipErr = verifyRemoveHandle(state.handle, event.handle);
        if (ownershipErr !== null) return failError(ownershipErr);
        return okState({
          status: "removing",
          operationId: state.operationId,
          context: state.context,
          handle: state.handle as ContainerHandle,
        });
      }
      if (event.type === "reconcile" && state.handle !== undefined) {
        return reconcileContainerState(state, event);
      }
      break;
    }
  }
  return failError(invalidState(containerEventId(event), expectedContainerStates(event), state.status));
}
