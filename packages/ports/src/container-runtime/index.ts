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

export type SandboxProfileClass = "sandbox-base" | "sandbox-agy" | "sandbox-claude" | "sandbox-codex";
export type SandboxAuthMode = "native_isolated" | "token_in_sandbox_exception";
export type ProviderKind = "claude" | "codex" | "agy";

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

export interface SandboxCreateSpec {
  readonly operationId: SafeId;
  readonly scope: Extract<ContainerScope, { readonly kind: "sandbox" }>;
  readonly provider: ProviderKind;
  readonly profileClass: SandboxProfileClass;
  /** Verified against the connector's trusted image-class policy before creation. */
  readonly image: string;
  readonly authMode: SandboxAuthMode;
  /** Workspace mount policy; exact host paths are derived from the connector's data root and scope. */
  readonly workspace: "isolated_clone" | "none";
  readonly networkId: NetworkId;
  /** Allowlisted environment variables only; parent process environment is never inherited. */
  readonly env: Readonly<Record<string, string>>;
  /** Optional tighter resource limits, never exceeding the sandbox profile ceilings. */
  readonly limits?: Partial<ResourceLimits>;
  /** Mandatory when `authMode === "token_in_sandbox_exception"`. */
  readonly outputScanner?: OutputScanner;
  /** Optional one-shot command for structural probes; defaults to the persistent PID 1 keeper. */
  readonly oneshotCommand?: readonly string[];
}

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

export type NetworkState = "absent" | "creating" | "active" | "removing" | "removed" | "uncertain" | "failed";

export type NetworkEvent =
  | { readonly type: "create"; readonly spec: NetworkSpec }
  | { readonly type: "created"; readonly id: NetworkId }
  | { readonly type: "connect"; readonly target: NetworkAttachmentTarget }
  | { readonly type: "disconnect"; readonly target: NetworkAttachmentTarget; readonly force: boolean }
  | { readonly type: "remove"; readonly force: boolean }
  | { readonly type: "removed" }
  | { readonly type: "fail"; readonly error: ContainerRuntimeError; readonly uncertain: boolean }
  | { readonly type: "reconcile"; readonly observed: "absent" | "active" | "failed" };

export type ContainerState =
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

export type ContainerEvent =
  | { readonly type: "create_sandbox"; readonly spec: SandboxCreateSpec }
  | { readonly type: "create_resource"; readonly spec: ResourceContainerSpec }
  | { readonly type: "created"; readonly id: ContainerId }
  | { readonly type: "start" }
  | { readonly type: "started" }
  | { readonly type: "exec"; readonly cmd: ExecSpec }
  | { readonly type: "wait" }
  | { readonly type: "cancel_exec"; readonly execId: ExecId }
  | { readonly type: "stop"; readonly timeoutMs: number }
  | { readonly type: "exited"; readonly exit: ContainerExit }
  | { readonly type: "remove"; readonly force: boolean }
  | { readonly type: "removed" }
  | { readonly type: "fail"; readonly error: ContainerRuntimeError; readonly uncertain: boolean }
  | { readonly type: "reconcile"; readonly observed: "absent" | "created" | "running" | "exited" | "failed" };

export type ReapState = "scanning" | "filtering" | "confirming" | "cleaning" | "completed";

function okState<S>(value: S): ContainerRuntimeResult<S> {
  return { ok: true, value };
}

function failError(error: ContainerRuntimeError): ContainerRuntimeResult<never> {
  return { ok: false, error };
}

function invalidSpec(field: string, reason: string): ContainerRuntimeError {
  return { kind: "invalid_spec", field, reason };
}

function invalidState(id: string, expected: string, actual: string): ContainerRuntimeError {
  return { kind: "invalid_state", id, expected, actual };
}

function checkSafeId(value: string, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && SAFE_ID.test(value) ? null : invalidSpec(field, "must match SAFE_ID");
}

function checkOpaqueId(value: string, field: string): ContainerRuntimeError | null {
  return typeof value === "string" && value.length > 0 && !/\s/.test(value) && !value.includes("\0")
    ? null
    : invalidSpec(field, "must be a non-empty identifier without whitespace or NUL bytes");
}

function checkContainerScope(scope: ContainerScope, prefix: string): ContainerRuntimeError | null {
  if (scope.kind === "sandbox") {
    return (
      checkSafeId(scope.projectId, `${prefix}.projectId`) ??
      checkSafeId(scope.runId, `${prefix}.runId`) ??
      checkSafeId(scope.assignmentId, `${prefix}.assignmentId`)
    );
  }
  if (scope.kind === "resource") {
    return checkSafeId(scope.projectId, `${prefix}.projectId`) ?? checkSafeId(scope.resourceId, `${prefix}.resourceId`);
  }
  return invalidSpec(`${prefix}.kind`, "must be sandbox or resource");
}

function checkNetworkScope(scope: NetworkScope, prefix: string): ContainerRuntimeError | null {
  if (scope.kind === "sandbox-network") {
    return checkSafeId(scope.projectId, `${prefix}.projectId`) ?? checkSafeId(scope.runId, `${prefix}.runId`);
  }
  if (scope.kind === "resource-network") {
    return checkSafeId(scope.projectId, `${prefix}.projectId`);
  }
  return invalidSpec(`${prefix}.kind`, "must be sandbox-network or resource-network");
}

function checkAttachmentTarget(target: NetworkAttachmentTarget): ContainerRuntimeError | null {
  const idError = checkOpaqueId(target.containerId, "target.containerId");
  if (idError !== null) return idError;
  if (target.role === "managed") return checkContainerScope(target.scope, "target.scope");
  if (target.role === "proxy") return null;
  return invalidSpec("target.role", "must be managed or proxy");
}

function expectedNetworkStates(event: NetworkEvent): string {
  switch (event.type) {
    case "create":
      return "absent";
    case "created":
      return "creating";
    case "connect":
    case "disconnect":
    case "remove":
      return "active";
    case "removed":
      return "removing";
    case "fail":
      return "creating | removing";
    case "reconcile":
      return "uncertain";
  }
}

function safeDiagnosticId(candidate: string): string {
  return typeof candidate === "string" && SAFE_ID.test(candidate) ? candidate : "";
}

function networkEventId(event: NetworkEvent): string {
  switch (event.type) {
    case "create":
      return safeDiagnosticId(event.spec.operationId);
    case "created":
      return safeDiagnosticId(event.id);
    case "connect":
    case "disconnect":
      return safeDiagnosticId(event.target.containerId);
    case "remove":
    case "removed":
    case "fail":
    case "reconcile":
      return "";
  }
}

export function transitionNetwork(state: NetworkState, event: NetworkEvent): ContainerRuntimeResult<NetworkState> {
  switch (state) {
    case "absent": {
      if (event.type === "create") {
        const specError =
          checkSafeId(event.spec.operationId, "operationId") ?? checkNetworkScope(event.spec.scope, "scope");
        return specError === null ? okState("creating") : failError(specError);
      }
      if (event.type === "remove") {
        return failError({ kind: "not_found", resource: "network", id: "" });
      }
      break;
    }
    case "creating": {
      if (event.type === "created") {
        const idError = checkOpaqueId(event.id, "id");
        return idError === null ? okState("active") : failError(idError);
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
      }
      break;
    }
    case "active": {
      if (event.type === "connect" || event.type === "disconnect") {
        const targetError = checkAttachmentTarget(event.target);
        return targetError === null ? okState("active") : failError(targetError);
      }
      if (event.type === "remove") {
        return okState("removing");
      }
      break;
    }
    case "removing": {
      if (event.type === "removed") {
        return okState("removed");
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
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
        if (event.observed === "absent" || event.observed === "active" || event.observed === "failed") {
          return okState(event.observed);
        }
        return failError(invalidSpec("observed", "must be absent, active or failed"));
      }
      break;
    }
    case "failed":
      break;
  }
  return failError(invalidState(networkEventId(event), expectedNetworkStates(event), state));
}

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

function policyViolation(rule: string, reason: string): ContainerRuntimeError {
  return { kind: "policy_violation", rule, reason };
}

function checkPositiveInt(value: number, field: string): ContainerRuntimeError | null {
  return Number.isSafeInteger(value) && value > 0 ? null : invalidSpec(field, "must be a positive safe integer");
}

function checkPositiveNumber(value: number, field: string): ContainerRuntimeError | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? null
    : invalidSpec(field, "must be a finite positive number");
}

function checkNonNegativeNumber(value: number, field: string): ContainerRuntimeError | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? null
    : invalidSpec(field, "must be a finite non-negative number");
}

function checkPartialLimits(limits: Partial<ResourceLimits>): ContainerRuntimeError | null {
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

function checkFullLimits(limits: ResourceLimits): ContainerRuntimeError | null {
  return (
    checkPositiveInt(limits.pids, "limits.pids") ??
    checkPositiveInt(limits.memoryBytes, "limits.memoryBytes") ??
    checkPositiveNumber(limits.cpus, "limits.cpus") ??
    checkPositiveInt(limits.shmBytes, "limits.shmBytes")
  );
}

function checkOutputScanner(scanner: OutputScanner, prefix: string): ContainerRuntimeError | null {
  const overlapErr = checkPositiveInt(scanner.overlapBytes, `${prefix}.overlapBytes`);
  if (overlapErr !== null) return overlapErr;
  return typeof scanner.scan === "function" ? null : invalidSpec(`${prefix}.scan`, "must be a function");
}

function checkEnvMap(env: Readonly<Record<string, string>>, field: string): ContainerRuntimeError | null {
  for (const [key, value] of Object.entries(env)) {
    if (!ENV_KEY.test(key) || typeof value !== "string" || value.includes("\0")) {
      return invalidSpec(field, "environment keys must be valid identifiers and values must not contain NUL bytes");
    }
  }
  return null;
}

function checkArgv(argv: readonly string[], field: string): ContainerRuntimeError | null {
  const first = argv[0];
  if (argv.length === 0 || typeof first !== "string" || first.length === 0) {
    return invalidSpec(field, "must contain at least one non-empty argument");
  }
  for (const arg of argv) {
    if (typeof arg !== "string" || arg.includes("\0")) {
      return invalidSpec(field, "arguments must be strings without NUL bytes");
    }
  }
  return null;
}

function hasSocketPath(path: string): boolean {
  return path.split("/").some((segment) => segment.endsWith(".sock"));
}

function checkSandboxSpec(spec: SandboxCreateSpec): ContainerRuntimeError | null {
  if (spec.scope.kind !== "sandbox") return invalidSpec("scope.kind", "must be sandbox");
  const baseErr =
    checkSafeId(spec.operationId, "operationId") ??
    checkContainerScope(spec.scope, "scope") ??
    checkOpaqueId(spec.image, "image") ??
    checkOpaqueId(spec.networkId, "networkId") ??
    checkEnvMap(spec.env, "env");
  if (baseErr !== null) return baseErr;

  if (spec.provider !== "claude" && spec.provider !== "codex" && spec.provider !== "agy") {
    return invalidSpec("provider", "must be claude, codex or agy");
  }
  if (
    spec.profileClass !== "sandbox-base" &&
    spec.profileClass !== "sandbox-agy" &&
    spec.profileClass !== "sandbox-claude" &&
    spec.profileClass !== "sandbox-codex"
  ) {
    return invalidSpec("profileClass", "must be a supported sandbox profile class");
  }
  if (spec.authMode !== "native_isolated" && spec.authMode !== "token_in_sandbox_exception") {
    return invalidSpec("authMode", "must be native_isolated or token_in_sandbox_exception");
  }
  if (spec.workspace !== "isolated_clone" && spec.workspace !== "none") {
    return invalidSpec("workspace", "must be isolated_clone or none");
  }
  if (spec.networkId === "host") {
    return policyViolation("no_host_namespace", "sandbox containers cannot join the host network namespace");
  }
  if (spec.authMode === "token_in_sandbox_exception" && spec.outputScanner === undefined) {
    return policyViolation("output_scanner_required", "token_in_sandbox_exception requires an OutputScanner");
  }
  if (spec.outputScanner !== undefined) {
    const scannerErr = checkOutputScanner(spec.outputScanner, "outputScanner");
    if (scannerErr !== null) return scannerErr;
  }
  if (
    "CLAUDE_CODE_OAUTH_TOKEN" in spec.env &&
    !(spec.authMode === "token_in_sandbox_exception" && spec.profileClass === "sandbox-claude")
  ) {
    return policyViolation(
      "env_allowlist",
      "CLAUDE_CODE_OAUTH_TOKEN is allowed only for sandbox-claude under token_in_sandbox_exception",
    );
  }
  if ("CODEX_API_KEY" in spec.env) {
    return policyViolation("env_allowlist", "CODEX_API_KEY is not allowed in sandbox environment variables");
  }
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

function checkResourceSpec(spec: ResourceContainerSpec): ContainerRuntimeError | null {
  if (spec.scope.kind !== "resource") return invalidSpec("scope.kind", "must be resource");
  const idErr =
    checkSafeId(spec.operationId, "operationId") ??
    checkContainerScope(spec.scope, "scope") ??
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
    for (const mount of spec.mounts) {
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
    for (const port of spec.loopbackPorts) {
      if (!Number.isSafeInteger(port.containerPort) || port.containerPort < 1 || port.containerPort > 65_535) {
        return invalidSpec("loopbackPorts.containerPort", "must be an integer port between 1 and 65535");
      }
      if (
        port.hostPort !== undefined &&
        (!Number.isSafeInteger(port.hostPort) || port.hostPort < 1 || port.hostPort > 65_535)
      ) {
        return invalidSpec("loopbackPorts.hostPort", "must be an integer port between 1 and 65535");
      }
    }
  }
  return null;
}

function checkExecSpec(cmd: ExecSpec): ContainerRuntimeError | null {
  const argvErr = checkArgv(cmd.argv, "argv");
  if (argvErr !== null) return argvErr;
  if (cmd.env !== undefined) {
    const envErr = checkEnvMap(cmd.env, "env");
    if (envErr !== null) return envErr;
  }
  if (cmd.workdir !== undefined && (!cmd.workdir.startsWith("/") || cmd.workdir.includes("\0"))) {
    return invalidSpec("workdir", "must be an absolute container path without NUL bytes");
  }
  if (cmd.stopTimeoutMs !== undefined) {
    const timeoutErr = checkNonNegativeNumber(cmd.stopTimeoutMs, "stopTimeoutMs");
    if (timeoutErr !== null) return timeoutErr;
  }
  if (cmd.outputScanner !== undefined) {
    const scannerErr = checkOutputScanner(cmd.outputScanner, "outputScanner");
    if (scannerErr !== null) return scannerErr;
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
      return event.force ? "running | stopping | created | exited | failed | uncertain" : "created | exited | failed";
    case "removed":
      return "removing";
    case "fail":
      return "validating | creating | starting | stopping | removing";
    case "reconcile":
      return "uncertain";
  }
}

function containerEventId(event: ContainerEvent): string {
  switch (event.type) {
    case "create_sandbox":
    case "create_resource":
      return safeDiagnosticId(event.spec.operationId);
    case "created":
      return safeDiagnosticId(event.id);
    case "cancel_exec":
      return safeDiagnosticId(event.execId);
    case "start":
    case "started":
    case "exec":
    case "wait":
    case "stop":
    case "exited":
    case "remove":
    case "removed":
    case "fail":
    case "reconcile":
      return "";
  }
}

export function transitionContainer(
  state: ContainerState,
  event: ContainerEvent,
): ContainerRuntimeResult<ContainerState> {
  switch (state) {
    case "absent": {
      if (event.type === "create_sandbox") {
        const specErr = checkSandboxSpec(event.spec);
        return specErr === null ? okState("creating") : failError(specErr);
      }
      if (event.type === "create_resource") {
        const specErr = checkResourceSpec(event.spec);
        return specErr === null ? okState("creating") : failError(specErr);
      }
      break;
    }
    case "validating":
    case "creating": {
      if (event.type === "created") {
        const idErr = checkOpaqueId(event.id, "id");
        return idErr === null ? okState("created") : failError(idErr);
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
      }
      break;
    }
    case "created": {
      if (event.type === "start") {
        return okState("starting");
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        return timeoutErr === null ? okState("created") : failError(timeoutErr);
      }
      if (event.type === "remove") {
        return okState("removing");
      }
      break;
    }
    case "starting": {
      if (event.type === "started") {
        return okState("running");
      }
      if (event.type === "exited") {
        return okState("exited");
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
      }
      break;
    }
    case "running": {
      if (event.type === "exec") {
        const execErr = checkExecSpec(event.cmd);
        return execErr === null ? okState("running") : failError(execErr);
      }
      if (event.type === "wait") {
        return okState("running");
      }
      if (event.type === "exited") {
        return okState("exited");
      }
      if (event.type === "cancel_exec") {
        const idErr = checkOpaqueId(event.execId, "execId");
        return idErr === null ? okState("stopping") : failError(idErr);
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        return timeoutErr === null ? okState("stopping") : failError(timeoutErr);
      }
      if (event.type === "remove" && event.force) {
        return okState("removing");
      }
      break;
    }
    case "stopping": {
      if (event.type === "exited") {
        return okState("exited");
      }
      if (event.type === "remove" && event.force) {
        return okState("removing");
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
      }
      break;
    }
    case "exited": {
      if (event.type === "wait") {
        return okState("exited");
      }
      if (event.type === "stop") {
        const timeoutErr = checkNonNegativeNumber(event.timeoutMs, "timeoutMs");
        return timeoutErr === null ? okState("exited") : failError(timeoutErr);
      }
      if (event.type === "remove") {
        return okState("removing");
      }
      break;
    }
    case "removing": {
      if (event.type === "removed") {
        return okState("removed");
      }
      if (event.type === "fail") {
        return okState(event.uncertain ? "uncertain" : "failed");
      }
      break;
    }
    case "removed":
      break;
    case "uncertain": {
      if (event.type === "reconcile") {
        if (
          event.observed === "absent" ||
          event.observed === "created" ||
          event.observed === "running" ||
          event.observed === "exited" ||
          event.observed === "failed"
        ) {
          return okState(event.observed);
        }
        return failError(invalidSpec("observed", "must be absent, created, running, exited or failed"));
      }
      if (event.type === "remove" && event.force) {
        return okState("removing");
      }
      break;
    }
    case "failed": {
      if (event.type === "remove") {
        return okState("removing");
      }
      break;
    }
  }
  return failError(invalidState(containerEventId(event), expectedContainerStates(event), state));
}
