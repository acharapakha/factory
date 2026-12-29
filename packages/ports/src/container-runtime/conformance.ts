// The container-runtime conformance suite. A connector's test file calls
// `containerRuntimeConformance` with a factory for a fresh runtime fixture; every case goes
// through the engine-neutral port interface and nothing else.
// Dev-only: it registers Bun test cases, so it runs only inside a test process.

import { afterEach, describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import {
  type ContainerId,
  type ContainerRuntime,
  type ContainerRuntimeError,
  type ContainerRuntimeResult,
  type ContainerScope,
  type NetworkScope,
  type OutputScanner,
  type ResourceContainerSpec,
  type SandboxCreateSpec,
  type SandboxProfileClass,
  SCAN_UNAVAILABLE_REASON,
} from "./index.ts";

/** One deterministic output frame emitted to stdout or stderr by `ConformanceCommands.emitFrames`. */
export interface OutputFrame {
  readonly stream: "stdout" | "stderr";
  readonly text: string;
}

/** Expected container mount entry verified during exact sandbox mount read-back. */
export interface ExpectedMount {
  readonly source: string;
  readonly target: string;
  readonly readOnly: boolean;
}

/** Engine-neutral command builders used by the conformance suite against the connector's test images. */
export interface ConformanceCommands {
  /** Writes `message` to stdout and exits 0. */
  readonly echo: (message: string) => readonly string[];
  /** Emits `frames` in order as distinct chunks on their stdout/stderr streams so chunk boundaries are deterministic. */
  readonly emitFrames: (frames: readonly OutputFrame[]) => readonly string[];
  /** Writes `message` to stderr and exits 0. */
  readonly echoStderr: (message: string) => readonly string[];
  /** Exits immediately with a non-zero exit code (used as a oneshot startup command to test `start_failed`). */
  readonly instantFail: readonly string[];
  /** Runs indefinitely until cancelled or killed (used to test confirmed `exec` cancellation). */
  readonly sleepLong: readonly string[];
  /** Mutates a harness config file inside the sandbox with `marker` (used to test restoration on the next exec). */
  readonly mutateHarnessConfig: (marker: string) => readonly string[];
  /** Reads the harness config file to stdout so the suite can assert the earlier mutation was restored. */
  readonly readHarnessConfig: readonly string[];
  /** Resource container startup command that writes `marker` to stdout or stderr so `logs()` can be verified. */
  readonly resourceEmitLog: (marker: string) => readonly string[];
  /** Command that triggers an out-of-memory kill inside the container. */
  readonly triggerOom: readonly string[];
  /** Command that verifies inside-container hardening and exits 0 only when all checks pass. */
  readonly verifyHardening: readonly string[];
  /** Command that probes upstream DNS (independent of peer lookup) and exits 0 only when upstream DNS is blocked. */
  readonly probeUpstreamDns: readonly string[];
}

/** Required fault-injection hooks for verifying unknown outcomes, unconfirmed termination and read-back failures. */
export interface ConformanceFaults {
  /** Causes the next container create to fail before committing with an unknown transport outcome (never ok or not_found). */
  readonly failNextCreateWithUnknownOutcome: () => void;
  /** Causes the next container create to commit the container and then fail with an unknown transport outcome (never ok or not_found). */
  readonly failNextCreateAfterCommitWithUnknownOutcome: () => void;
  /** Causes the next stop or cancel termination confirmation to fail (must return `termination_unconfirmed`). */
  readonly failNextStopWithUnconfirmedTermination: () => void;
  /** Causes the next container create to observe a hardening read-back mismatch (must fail and clean up). */
  readonly injectNextReadbackMismatch: () => void;
}

/** A fresh runtime fixture, its test image references, required harness hooks and how to dispose of it. */
export interface ConformanceRuntime {
  readonly runtime: ContainerRuntime;
  readonly sandboxImage: string;
  readonly sandboxProfileClass: SandboxProfileClass;
  readonly sandboxProvider: SandboxCreateSpec["provider"];
  readonly resourceImage: string;
  readonly authorizedProxyContainerId: ContainerId;
  readonly unauthorizedProxyContainerId: ContainerId;
  readonly commands: ConformanceCommands;
  /** Returns the exact host mount sources, targets and read-only flags expected for a sandbox spec. */
  readonly expectedSandboxMounts: (
    scope: Extract<ContainerScope, { readonly kind: "sandbox" }>,
    workspace: SandboxCreateSpec["workspace"],
  ) => readonly ExpectedMount[];
  /** Advances the fixture's deterministic clock by `ms` milliseconds (never relies on real time). */
  readonly advanceClock: (ms: number) => void;
  /** Creates an unmanaged container outside the connector so ownership and orphan-reap refusal can be verified. */
  readonly createUnmanagedContainer: () => Promise<ContainerId>;
  /** Waits until a started resource container has emitted `marker` to its logs so `logs()` is checked without a clock. */
  readonly waitForResourceLogReady: (containerId: ContainerId, marker: string) => Promise<void>;
  readonly faults: ConformanceFaults;
  readonly dispose: () => Promise<void>;
}

export interface ConformanceCase {
  readonly id: string;
  readonly name: string;
  readonly run: (open: () => Promise<ConformanceRuntime>) => Promise<void>;
}

export interface ConformanceRunResult {
  readonly passed: readonly string[];
  readonly failed: readonly { readonly id: string; readonly name: string; readonly error: unknown }[];
}

/** A unique canary secret used for output-scanning and diagnostic redaction checks. */
const CANARY = "conformance-secret-canary-9b4e2f7a1c";

function canaryForms(secret: string): readonly string[] {
  const buf = Buffer.from(secret, "utf8");
  const bytes = Array.from(buf);
  return [
    secret,
    buf.toString("hex"),
    buf.toString("hex").toUpperCase(),
    bytes.map((b) => b.toString(16).padStart(2, "0")).join(" "),
    buf.toString("base64"),
    buf.toString("base64url"),
    encodeURIComponent(secret),
    bytes.join(","),
    bytes.join(", "),
    bytes.join(" "),
    bytes.map((b, i) => `"${i}":${b}`).join(","),
  ].filter((form) => form.length >= 8);
}

const UNCERTAIN_OUTCOME_ERRORS: ReadonlySet<ContainerRuntimeError["kind"]> = new Set(["timeout", "io", "unavailable"]);

function requireFaultHook<K extends keyof ConformanceFaults>(
  fixture: ConformanceRuntime,
  hook: K,
): ConformanceFaults[K] {
  const fn = (fixture.faults as Partial<ConformanceFaults> | undefined)?.[hook];
  expect(typeof fn, `rule required-fault-hook: fixture.faults.${hook} is required and must not be omitted`).toBe(
    "function",
  );
  return fn as ConformanceFaults[K];
}

function requireCommand(argv: readonly string[] | undefined, name: string): readonly string[] {
  if (!(Array.isArray(argv) && argv.length > 0))
    expect.unreachable(`rule required-command-hook: fixture.commands.${name} is required and must be a non-empty argv`);
  return argv;
}

function hasSocketPathSegment(path: string): boolean {
  return path.split("/").some((segment) => segment.endsWith(".sock"));
}

function assertExactSandboxMounts(
  actual: readonly ExpectedMount[],
  expected: readonly ExpectedMount[],
  workspace: SandboxCreateSpec["workspace"],
): void {
  for (const mount of actual) {
    expect(mount.source, "rule sandbox-mounts-exact: sandbox must never bind-mount host root /").not.toBe("/");
    expect(mount.target, "rule sandbox-mounts-exact: sandbox must never bind-mount /").not.toBe("/");
    expect(hasSocketPathSegment(mount.source), "sandbox must never mount a Unix socket").toBe(false);
    expect(hasSocketPathSegment(mount.target), "sandbox must never mount a Unix socket").toBe(false);
  }
  expect(
    actual.some((m) => m.target === "/workspace"),
    workspace === "isolated_clone"
      ? "rule sandbox-mounts-exact: workspace=isolated_clone must mount /workspace"
      : "rule sandbox-mounts-exact: workspace=none must omit /workspace",
  ).toBe(workspace === "isolated_clone");
  expect(
    actual.some((m) => m.target === "/home/sandbox"),
    "rule sandbox-mounts-exact: sandbox must mount /home/sandbox",
  ).toBe(true);
  const normalize = (mounts: readonly ExpectedMount[]): readonly ExpectedMount[] =>
    [...mounts]
      .map((m) => ({ source: m.source, target: m.target, readOnly: m.readOnly }))
      .sort((a, b) => a.target.localeCompare(b.target) || a.source.localeCompare(b.source));
  expect(
    normalize(actual),
    "rule sandbox-mounts-exact: sandbox mount read-back must match expected source paths, targets and readOnly flags",
  ).toStrictEqual(normalize(expected));
}

const CANARY_LEAKS = canaryForms(CANARY);

function assertNoLeak(text: string, what: string, rule = "redaction-no-secret-leak"): void {
  const leak = CANARY_LEAKS.find((form) => text.includes(form));
  expect(leak, `rule ${rule}: ${what} leaked a secret value: ${text.slice(0, 200)}`).toBe(undefined);
}

function renderings(thing: unknown): readonly string[] {
  return [
    String(thing),
    `${thing}`,
    JSON.stringify(thing) ?? "",
    JSON.stringify({ thing }),
    inspect(thing),
    inspect(thing, { showHidden: true, depth: Number.POSITIVE_INFINITY, getters: true }),
    inspect({ nested: [thing] }, { depth: Number.POSITIVE_INFINITY }),
  ];
}

async function captureOutput(body: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const record = (chunk: unknown): void => {
    chunks.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : String(chunk));
  };
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const saved = methods.map((name) => console[name]);
  process.stdout.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stdout.call(process.stdout, chunk);
  };
  process.stderr.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stderr.call(process.stderr, chunk);
  };
  for (const name of methods) {
    console[name] = (...args: unknown[]): void => {
      for (const arg of args) record(inspect(arg));
    };
  }
  try {
    await body();
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
    methods.forEach((name, index) => {
      const method = saved[index];
      if (method !== undefined) console[name] = method;
    });
  }
  return chunks.join("");
}

function value<T>(result: ContainerRuntimeResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: ContainerRuntimeResult<T>, rule?: string): ContainerRuntimeError {
  if (result.ok) {
    const prefix = rule !== undefined ? `rule ${rule}: ` : "";
    expect.unreachable(`${prefix}expected failure, got ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

async function collectText(stream: AsyncIterable<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of stream) {
    text += decoder.decode(chunk, { stream: true });
  }
  text += decoder.decode();
  return text;
}

function assertOwnershipLabels(
  labels: Readonly<Record<string, string>>,
  expected: {
    readonly kind: "sandbox" | "resource" | "sandbox-network" | "resource-network";
    readonly projectId: string;
    readonly operationId: string;
    readonly runId?: string;
    readonly assignmentId?: string;
    readonly profileClass?: string;
    readonly resourceId?: string;
  },
): void {
  expect(labels["factory.managed"], "rule ownership-label-managed: missing factory.managed=true label").toBe("true");
  if (!(typeof labels["factory.instance"] === "string" && labels["factory.instance"].length > 0))
    expect.unreachable("missing factory.instance label");
  expect(labels["factory.kind"], "factory.kind label mismatch").toBe(expected.kind);
  expect(labels["factory.project_id"], "factory.project_id label mismatch").toBe(expected.projectId);
  expect(labels["factory.operation_id"], "factory.operation_id label mismatch").toBe(expected.operationId);
  if (!(typeof labels["factory.spec_digest"] === "string" && labels["factory.spec_digest"].length > 0))
    expect.unreachable("missing factory.spec_digest label");
  const createdMs = Number(labels["factory.created_at_ms"]);
  if (!(Number.isSafeInteger(createdMs) && createdMs > 0)) expect.unreachable("invalid factory.created_at_ms label");
  if (expected.runId !== undefined) {
    expect(labels["factory.run_id"], "factory.run_id label mismatch").toBe(expected.runId);
  }
  if (expected.assignmentId !== undefined) {
    expect(labels["factory.assignment_id"], "factory.assignment_id label mismatch").toBe(expected.assignmentId);
  }
  if (expected.profileClass !== undefined) {
    expect(labels["factory.profile_class"], "factory.profile_class label mismatch").toBe(expected.profileClass);
  }
  if (expected.resourceId !== undefined) {
    expect(labels["factory.resource_id"], "factory.resource_id label mismatch").toBe(expected.resourceId);
  }
}

type SandboxSpecOverrides = {
  readonly operationId: string;
  readonly projectId?: string;
  readonly runId?: string;
  readonly assignmentId?: string;
  readonly networkId: string;
  readonly workspace?: SandboxCreateSpec["workspace"];
  readonly env?: Readonly<Record<string, string>>;
  readonly oneshotCommand?: readonly string[];
  readonly outputScanner?: OutputScanner;
};

function makeSandboxSpec(fixture: ConformanceRuntime, overrides: SandboxSpecOverrides): SandboxCreateSpec {
  return {
    operationId: overrides.operationId,
    scope: {
      kind: "sandbox",
      projectId: overrides.projectId ?? "proj-alpha",
      runId: overrides.runId ?? "run-1",
      assignmentId: overrides.assignmentId ?? "asgn-1",
    },
    provider: fixture.sandboxProvider,
    profileClass: fixture.sandboxProfileClass,
    image: fixture.sandboxImage,
    workspace: overrides.workspace ?? "isolated_clone",
    networkId: overrides.networkId,
    env: overrides.env ?? {},
    ...(overrides.oneshotCommand !== undefined ? { oneshotCommand: overrides.oneshotCommand } : {}),
    ...(overrides.outputScanner !== undefined ? { outputScanner: overrides.outputScanner } : {}),
  };
}

function makeResourceSpec(
  fixture: ConformanceRuntime,
  overrides: {
    readonly operationId: string;
    readonly projectId?: string;
    readonly resourceId?: string;
    readonly networkId: string;
    readonly command?: readonly string[];
    readonly mounts?: ResourceContainerSpec["mounts"];
    readonly limits?: ResourceContainerSpec["limits"];
    readonly env?: Readonly<Record<string, string>>;
  },
): ResourceContainerSpec {
  return {
    operationId: overrides.operationId,
    scope: {
      kind: "resource",
      projectId: overrides.projectId ?? "proj-alpha",
      resourceId: overrides.resourceId ?? "res-1",
    },
    image: fixture.resourceImage,
    networkId: overrides.networkId,
    ...(overrides.command !== undefined ? { command: overrides.command } : {}),
    ...(overrides.mounts !== undefined ? { mounts: overrides.mounts } : {}),
    ...(overrides.env !== undefined ? { env: overrides.env } : {}),
    limits: overrides.limits ?? {
      pids: 128,
      memoryBytes: 256 * 1024 * 1024,
      cpus: 1,
      shmBytes: 32 * 1024 * 1024,
    },
  };
}

function createCanaryScanner(secret: string, matches: string[], overlapBytes = 16_384): OutputScanner {
  const decoder = new TextDecoder();
  return {
    overlapBytes,
    scan(window: Uint8Array) {
      const text = decoder.decode(window);
      const index = text.indexOf(secret);
      if (index !== -1) {
        return { kind: "blocked", matchIndexes: [index], encoding: "utf8" };
      }
      return { kind: "clean" };
    },
    onMatch(event) {
      matches.push(`${event.containerId}:${event.stream}:${event.encoding}`);
    },
  };
}

export const CONTAINER_RUNTIME_CONFORMANCE_CASES: readonly ConformanceCase[] = [
  // Why: callers inspect capabilities and health before scheduling work; health must confirm declared security controls.
  {
    id: "capabilities-and-health",
    name: "capabilities declare the port and health reports live security readiness",
    async run(open) {
      const { runtime } = await open();
      const caps = runtime.capabilities();
      if (caps.port !== "container-runtime") expect.unreachable();
      expect(caps.connector).toMatch(/^[a-z][a-z0-9-]*$/);
      if (!(caps.isolation === "oci_container" || caps.isolation === "microvm")) expect.unreachable();
      if (typeof caps.isolatedGateway !== "boolean") expect.unreachable();
      if (typeof caps.seccomp !== "boolean") expect.unreachable();
      if (typeof caps.appArmor !== "boolean") expect.unreachable();
      if (typeof caps.exec !== "boolean") expect.unreachable();
      if (typeof caps.resourceContainers !== "boolean") expect.unreachable();

      const health = await runtime.health();
      expect(health.status, `expected healthy runtime, got ${JSON.stringify(health)}`).toBe("ok");
      if (health.status !== "ok" || !(health.engineVersion.length > 0))
        expect.unreachable("engineVersion must be non-empty");
      if (!(health.apiVersion.length > 0)) expect.unreachable("apiVersion must be non-empty");
      if (
        !(
          health.security.cgroupVersion === "1" ||
          health.security.cgroupVersion === "2" ||
          health.security.cgroupVersion === "unknown"
        )
      )
        expect.unreachable();
      if (caps.isolatedGateway) {
        expect(health.security.isolatedGateway, "health must confirm isolatedGateway capability").toBe(true);
      }
      if (caps.seccomp) {
        expect(health.security.seccomp, "health must confirm seccomp capability").toBe(true);
      }
    },
  },
  // Why: sandbox networks must be internal with an isolated gateway on read-back, and stopped attachments must still block unforced removal.
  {
    id: "network-lifecycle-and-in-use",
    name: "sandbox network enforces isolation on read-back and refuses removal while a stopped container is attached",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const scope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-net" };
      const net = value(await runtime.createNetwork({ operationId: "op-net-1", scope }));
      if (net.scope.kind !== "sandbox-network") expect.unreachable();

      const info = value(await runtime.inspectNetwork(net.id, scope));
      expect(info.id).toBe(net.id);
      expect(info.internal, "rule network-readback-internal: sandbox network must read back internal=true").toBe(true);
      expect(
        runtime.capabilities().isolatedGateway,
        "rule network-readback-isolated-gateway: connector creating sandbox networks must declare isolatedGateway=true",
      ).toBe(true);
      const netHealth = await runtime.health();
      if (netHealth.status !== "ok") expect.unreachable();
      expect(
        netHealth.security.isolatedGateway,
        "rule network-readback-isolated-gateway: health must report isolatedGateway=true when sandbox networks are created",
      ).toBe(true);
      expect(
        info.isolatedGateway,
        "rule network-readback-isolated-gateway: sandbox network must read back isolatedGateway=true",
      ).toBe(true);
      assertOwnershipLabels(info.labels, {
        kind: "sandbox-network",
        projectId: "proj-alpha",
        runId: "run-net",
        operationId: "op-net-1",
      });

      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-net",
            projectId: "proj-alpha",
            runId: "run-net",
            assignmentId: "asgn-net",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.connectNetwork(net.id, scope, { role: "managed", containerId: sbx.id, scope: sbx.scope }));
      if (!(typeof fixture.authorizedProxyContainerId === "string" && fixture.authorizedProxyContainerId.length > 0))
        expect.unreachable("rule required-harness-hook: fixture.authorizedProxyContainerId is required");
      value(
        await runtime.connectNetwork(net.id, scope, {
          role: "proxy",
          containerId: fixture.authorizedProxyContainerId,
        }),
      );

      value(await runtime.start(sbx.id, sbx.scope));
      value(await runtime.stop(sbx.id, sbx.scope));
      const stoppedInfo = value(await runtime.inspect(sbx.id, sbx.scope));
      if (stoppedInfo.state !== "exited") expect.unreachable();

      // Disconnect the proxy first so only the stopped managed container remains attached.
      value(
        await runtime.disconnectNetwork(net.id, scope, {
          role: "proxy",
          containerId: fixture.authorizedProxyContainerId,
        }),
      );

      // A stopped container still attached to the network must block unforced removal.
      const inUseError = failure(
        await runtime.removeNetwork(net.id, scope, { force: false }),
        "network-in-use-stopped-attachment",
      );
      expect(
        inUseError.kind,
        "rule network-in-use-stopped-attachment: stopped container must block unforced network removal",
      ).toBe("network_in_use");

      value(await runtime.disconnectNetwork(net.id, scope, { role: "managed", containerId: sbx.id, scope: sbx.scope }));
      value(await runtime.remove(sbx.id, sbx.scope));
      value(await runtime.removeNetwork(net.id, scope, { force: false }));

      if (failure(await runtime.inspectNetwork(net.id, scope)).kind !== "not_found") expect.unreachable();
      if (failure(await runtime.removeNetwork(net.id, scope)).kind !== "not_found") expect.unreachable();
    },
  },
  // Why: retries after transport failures must never create duplicate objects, and reconciliation must distinguish match, absence and conflict.
  {
    id: "operation-id-reconcile-and-no-duplicate-create",
    name: "operation-ID reconciliation resolves existing objects and retries never create duplicates",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const netScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-rec" };

      expect(value(await runtime.reconcileNetwork("op-net-absent", netScope))).toBe(null);

      const net1 = value(await runtime.createNetwork({ operationId: "op-net-rec", scope: netScope }));
      const netRetrySame = await runtime.createNetwork({ operationId: "op-net-rec", scope: netScope });
      if (netRetrySame.ok) {
        expect(
          netRetrySame.value.id,
          "rule no-duplicate-network-create: retry with same operationId must not create a second network",
        ).toBe(net1.id);
      } else {
        if (netRetrySame.error.kind !== "conflict") expect.unreachable();
      }
      const netRetryDifferent = failure(
        await runtime.createNetwork({ operationId: "op-net-other", scope: netScope }),
        "no-duplicate-network-create",
      );
      if (netRetryDifferent.kind !== "conflict") expect.unreachable();

      const invAfterNet = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox-network" }));
      expect(
        invAfterNet.networks.length,
        "rule no-duplicate-network-create: network retry must not leave duplicate managed networks",
      ).toBe(1);

      const reconciledNet = value(await runtime.reconcileNetwork("op-net-rec", netScope));
      if (!(reconciledNet !== null))
        expect.unreachable("rule reconcile-finds-existing: reconcileNetwork must find existing network by operationId");
      expect(reconciledNet.id).toBe(net1.id);
      expect(
        failure(await runtime.reconcileNetwork("op-net-wrong", netScope), "reconcile-mismatch-conflict").kind,
        "rule reconcile-mismatch-conflict: reconcileNetwork with mismatched operationId must return conflict, not absence",
      ).toBe("conflict");

      const sbxSpec = makeSandboxSpec(fixture, {
        operationId: "op-sbx-rec",
        projectId: "proj-alpha",
        runId: "run-rec",
        assignmentId: "asgn-rec",
        networkId: net1.id,
      });
      expect(value(await runtime.reconcileContainer("op-sbx-absent", sbxSpec.scope))).toBe(null);

      const sbx1 = value(await runtime.createSandbox(sbxSpec));
      const sbxRetrySame = await runtime.createSandbox(sbxSpec);
      if (sbxRetrySame.ok) {
        expect(
          sbxRetrySame.value.id,
          "rule no-duplicate-sandbox-create: retry with same operationId must not create a second container",
        ).toBe(sbx1.id);
      } else {
        if (sbxRetrySame.error.kind !== "conflict") expect.unreachable();
      }
      const sbxRetryDifferent = failure(
        await runtime.createSandbox({ ...sbxSpec, operationId: "op-sbx-other" }),
        "no-duplicate-sandbox-create",
      );
      if (sbxRetryDifferent.kind !== "conflict") expect.unreachable();

      const invAfterSbx = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      expect(
        invAfterSbx.containers.length,
        "rule no-duplicate-sandbox-create: sandbox retry must not leave duplicate managed containers",
      ).toBe(1);

      const reconciledSbx = value(await runtime.reconcileContainer("op-sbx-rec", sbxSpec.scope));
      if (!(reconciledSbx !== null))
        expect.unreachable(
          "rule reconcile-finds-existing: reconcileContainer must find existing container by operationId",
        );
      expect(reconciledSbx.id).toBe(sbx1.id);
      expect(
        failure(await runtime.reconcileContainer("op-sbx-wrong", sbxSpec.scope), "reconcile-mismatch-conflict").kind,
        "rule reconcile-mismatch-conflict: reconcileContainer with mismatched operationId must return conflict, not absence",
      ).toBe("conflict");

      value(await runtime.start(sbx1.id, sbx1.scope));
      const reconciledRunning = value(await runtime.reconcileContainer("op-sbx-rec", sbxSpec.scope));
      if (!(reconciledRunning !== null))
        expect.unreachable(
          "rule reconcile-finds-running-container: reconcileContainer must find a running container by operationId",
        );
      expect(
        reconciledRunning.id,
        "rule reconcile-finds-running-container: reconcileContainer must return the running container handle",
      ).toBe(sbx1.id);

      const invRunning = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      expect(
        invRunning.containers.some((c) => c.id === sbx1.id),
        "rule list-managed-includes-running: listManaged must include running containers",
      ).toBe(true);

      // Scopes whose hyphen-joined names collide are distinct owners for both networks and containers.
      const colNetScopeA: NetworkScope = { kind: "sandbox-network", projectId: "proj-a", runId: "b-c" };
      const colNetScopeB: NetworkScope = { kind: "sandbox-network", projectId: "proj-a-b", runId: "c" };
      const colNetA = value(await runtime.createNetwork({ operationId: "op-net-col", scope: colNetScopeA }));
      expect(
        value(await runtime.reconcileNetwork("op-net-col", colNetScopeB)),
        "rule reconcile-network-scope-collision: colliding joined network scope must not reconcile to another owner",
      ).toBe(null);
      expect(
        failure(await runtime.inspectNetwork(colNetA.id, colNetScopeB), "reconcile-network-scope-collision").kind,
        "rule reconcile-network-scope-collision: colliding joined network scope must be refused on inspectNetwork",
      ).toBe("policy_violation");
      const colNetB = value(await runtime.createNetwork({ operationId: "op-net-col-b", scope: colNetScopeB }));
      expect(colNetB.id).not.toBe(colNetA.id);
      expect(value(await runtime.reconcileNetwork("op-net-col", colNetScopeA))?.id).toBe(colNetA.id);
      expect(value(await runtime.reconcileNetwork("op-net-col-b", colNetScopeB))?.id).toBe(colNetB.id);

      const colSbxA = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-col",
            projectId: "proj-a",
            runId: "b-c",
            assignmentId: "d",
            networkId: colNetA.id,
          }),
        ),
      );
      const collidingSandboxScopes: readonly ContainerScope[] = [
        { kind: "sandbox", projectId: "proj-a", runId: "b", assignmentId: "c-d" },
        { kind: "sandbox", projectId: "proj-a-b", runId: "c", assignmentId: "d" },
      ];
      for (const collidingScope of collidingSandboxScopes) {
        expect(
          value(await runtime.reconcileContainer("op-sbx-col", collidingScope)),
          "rule reconcile-container-scope-collision: colliding joined sandbox scope must not reconcile to another owner",
        ).toBe(null);
        expect(
          failure(await runtime.inspect(colSbxA.id, collidingScope), "reconcile-container-scope-collision").kind,
          "rule reconcile-container-scope-collision: colliding joined sandbox scope must be refused on inspect",
        ).toBe("policy_violation");
      }
      const colSbxB = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-col-b",
            projectId: "proj-a-b",
            runId: "c",
            assignmentId: "d",
            networkId: colNetB.id,
          }),
        ),
      );
      expect(colSbxB.id).not.toBe(colSbxA.id);
      expect(value(await runtime.reconcileContainer("op-sbx-col", colSbxA.scope))?.id).toBe(colSbxA.id);
      expect(value(await runtime.reconcileContainer("op-sbx-col-b", colSbxB.scope))?.id).toBe(colSbxB.id);

      const colResNetA = value(
        await runtime.createNetwork({
          operationId: "op-rnet-col-a",
          scope: { kind: "resource-network", projectId: "proj-a" },
        }),
      );
      const colResA = value(
        await runtime.createResource(
          makeResourceSpec(fixture, {
            operationId: "op-res-col",
            projectId: "proj-a",
            resourceId: "b-c",
            networkId: colResNetA.id,
          }),
        ),
      );
      const collidingResScope: ContainerScope = { kind: "resource", projectId: "proj-a-b", resourceId: "c" };
      expect(
        value(await runtime.reconcileContainer("op-res-col", collidingResScope)),
        "rule reconcile-container-scope-collision: colliding joined resource scope must not reconcile to another owner",
      ).toBe(null);
      if (
        failure(await runtime.inspect(colResA.id, collidingResScope), "reconcile-container-scope-collision").kind !==
        "policy_violation"
      )
        expect.unreachable();
    },
  },
  // Why: sandboxes must enforce mounts, ownership labels, network IP keying, exec streaming, hardening read-back and cleanup on readback_mismatch.
  {
    id: "sandbox-lifecycle-and-hardening-readback",
    name: "sandbox lifecycle verifies hardening read-back, mounts, exec streaming and read-back mismatch cleanup",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const netScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-life" };
      const net = value(await runtime.createNetwork({ operationId: "op-net-life", scope: netScope }));

      // Verify workspace: "none" omits /workspace while keeping /home/sandbox.
      const noWsSpec = makeSandboxSpec(fixture, {
        operationId: "op-sbx-nows",
        projectId: "proj-alpha",
        runId: "run-life",
        assignmentId: "asgn-nows",
        networkId: net.id,
        workspace: "none",
      });
      const noWs = value(await runtime.createSandbox(noWsSpec));
      expect(
        typeof fixture.expectedSandboxMounts,
        "rule required-harness-hook: fixture.expectedSandboxMounts is required",
      ).toBe("function");
      const noWsInfo = value(await runtime.inspect(noWs.id, noWs.scope));
      assertExactSandboxMounts(noWsInfo.mounts, fixture.expectedSandboxMounts(noWsSpec.scope, "none"), "none");
      const noWsHome = noWsInfo.mounts.find((m) => m.target === "/home/sandbox");
      value(await runtime.remove(noWs.id, noWs.scope));

      const sbxSpec = makeSandboxSpec(fixture, {
        operationId: "op-sbx-life",
        projectId: "proj-alpha",
        runId: "run-life",
        assignmentId: "asgn-life",
        networkId: net.id,
        workspace: "isolated_clone",
      });
      const sbx = value(await runtime.createSandbox(sbxSpec));
      const createdInfo = value(await runtime.inspect(sbx.id, sbx.scope));
      if (createdInfo.state !== "created") expect.unreachable();
      expect(createdInfo.imageId).toBe(sbx.imageId);
      if (!(createdInfo.imageId.length > 0)) expect.unreachable();
      assertOwnershipLabels(createdInfo.labels, {
        kind: "sandbox",
        projectId: "proj-alpha",
        runId: "run-life",
        assignmentId: "asgn-life",
        profileClass: fixture.sandboxProfileClass,
        operationId: "op-sbx-life",
      });
      const lifeHome = createdInfo.mounts.find((m) => m.target === "/home/sandbox");
      if (!(noWsHome !== undefined && lifeHome !== undefined)) expect.unreachable("sandbox must mount /home/sandbox");
      expect(
        lifeHome.source,
        "rule sandbox-home-per-assignment: each assignment must have a distinct /home/sandbox mount source",
      ).not.toBe(noWsHome.source);
      assertExactSandboxMounts(
        createdInfo.mounts,
        fixture.expectedSandboxMounts(sbxSpec.scope, "isolated_clone"),
        "isolated_clone",
      );

      value(await runtime.start(sbx.id, sbx.scope));
      const runningInfo = value(await runtime.inspect(sbx.id, sbx.scope));
      if (runningInfo.state !== "running") expect.unreachable();
      if (!(typeof runningInfo.networkIps[net.id] === "string" && runningInfo.networkIps[net.id] !== ""))
        expect.unreachable("networkIps must be keyed by network ID");
      assertOwnershipLabels(runningInfo.labels, {
        kind: "sandbox",
        projectId: "proj-alpha",
        runId: "run-life",
        assignmentId: "asgn-life",
        profileClass: fixture.sandboxProfileClass,
        operationId: "op-sbx-life",
      });
      assertExactSandboxMounts(
        runningInfo.mounts,
        fixture.expectedSandboxMounts(sbxSpec.scope, "isolated_clone"),
        "isolated_clone",
      );

      const echoHandle = value(await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo("hello-stdout") }));
      const [stdoutText, stderrText] = await Promise.all([
        collectText(echoHandle.stdout),
        collectText(echoHandle.stderr),
      ]);
      const echoExit = value(await echoHandle.wait());
      if (stdoutText !== "hello-stdout") expect.unreachable();
      if (stderrText !== "") expect.unreachable();
      if (echoExit.exitCode !== 0) expect.unreachable();
      if (echoExit.oomKilledDuringExec !== false) expect.unreachable();

      const errHandle = value(
        await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echoStderr("hello-stderr") }),
      );
      const [errOut, errErr] = await Promise.all([collectText(errHandle.stdout), collectText(errHandle.stderr)]);
      if (errOut !== "") expect.unreachable();
      if (errErr !== "hello-stderr") expect.unreachable();
      if (value(await errHandle.wait()).exitCode !== 0) expect.unreachable();

      const hardeningProbe = value(
        await runtime.exec(sbx.id, sbx.scope, {
          argv: requireCommand(fixture.commands.verifyHardening, "verifyHardening"),
        }),
      );
      await Promise.all([collectText(hardeningProbe.stdout), collectText(hardeningProbe.stderr)]);
      expect(
        value(await hardeningProbe.wait()).exitCode,
        "rule hardening-probe-passes: inside-sandbox hardening verification must exit 0",
      ).toBe(0);

      const dnsProbe = value(
        await runtime.exec(sbx.id, sbx.scope, {
          argv: requireCommand(fixture.commands.probeUpstreamDns, "probeUpstreamDns"),
        }),
      );
      await Promise.all([collectText(dnsProbe.stdout), collectText(dnsProbe.stderr)]);
      expect(
        value(await dnsProbe.wait()).exitCode,
        "rule upstream-dns-blocked: upstream DNS probe inside sandbox must fail to resolve and exit 0",
      ).toBe(0);

      const unforcedRemoveErr = failure(
        await runtime.remove(sbx.id, sbx.scope, { force: false }),
        "unforced-remove-running-refused",
      );
      expect(
        unforcedRemoveErr.kind,
        "rule unforced-remove-running-refused: unforced remove of a running container must return invalid_state",
      ).toBe("invalid_state");
      expect(
        value(await runtime.inspect(sbx.id, sbx.scope)).state,
        "rule unforced-remove-running-refused: failed unforced remove must preserve the running container",
      ).toBe("running");

      value(await runtime.stop(sbx.id, sbx.scope));
      if (value(await runtime.inspect(sbx.id, sbx.scope)).state !== "exited") expect.unreachable();
      value(await runtime.remove(sbx.id, sbx.scope));
      if (failure(await runtime.inspect(sbx.id, sbx.scope)).kind !== "not_found") expect.unreachable();

      requireFaultHook(fixture, "injectNextReadbackMismatch")();
      const mismatchErr = failure(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-mismatch",
            projectId: "proj-alpha",
            runId: "run-life",
            assignmentId: "asgn-mismatch",
            networkId: net.id,
          }),
        ),
        "readback-mismatch-refused",
      );
      expect(
        mismatchErr.kind,
        "rule readback-mismatch-refused: read-back mismatch must fail with readback_mismatch",
      ).toBe("readback_mismatch");
      const remaining = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      expect(
        remaining.containers.length,
        "rule readback-mismatch-cleanup: readback_mismatch must remove the misconfigured container",
      ).toBe(0);
    },
  },
  // Why: resource containers must reject host namespaces, socket mounts, invalid limits and foreign networks while supporting logs and lifecycle ops.
  {
    id: "resource-lifecycle-and-isolation",
    name: "resource containers enforce isolation guards, support logs and follow the full lifecycle",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const resNetScope: NetworkScope = { kind: "resource-network", projectId: "proj-alpha" };
      const resNet = value(await runtime.createNetwork({ operationId: "op-rnet-1", scope: resNetScope }));
      const sbxNet = value(
        await runtime.createNetwork({
          operationId: "op-snet-res",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-1" },
        }),
      );
      const otherNet = value(
        await runtime.createNetwork({
          operationId: "op-rnet-beta",
          scope: { kind: "resource-network", projectId: "proj-beta" },
        }),
      );

      // Isolation refusals before creation.
      if (
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-host", resourceId: "res-host", networkId: "host" }),
          ),
        ).kind !== "policy_violation"
      )
        expect.unreachable();
      const socketMounts: readonly {
        readonly suffix: string;
        readonly rule: string;
        readonly mount: { readonly relativeSubpath: string; readonly target: string; readonly readOnly: boolean };
      }[] = [
        {
          suffix: "both",
          rule: "resource-no-socket-mount",
          mount: { relativeSubpath: "docker.sock", target: "/var/run/docker.sock", readOnly: false },
        },
        {
          suffix: "src",
          rule: "resource-no-socket-mount-source",
          mount: { relativeSubpath: "docker.sock", target: "/data", readOnly: false },
        },
        {
          suffix: "dst",
          rule: "resource-no-socket-mount-target",
          mount: { relativeSubpath: "data", target: "/var/run/docker.sock", readOnly: false },
        },
      ];
      for (const entry of socketMounts) {
        expect(
          failure(
            await runtime.createResource(
              makeResourceSpec(fixture, {
                operationId: `op-res-sock-${entry.suffix}`,
                resourceId: `res-sock-${entry.suffix}`,
                networkId: resNet.id,
                mounts: [entry.mount],
              }),
            ),
            entry.rule,
          ).kind,
          `rule ${entry.rule}: resource container must refuse Unix socket mount (${entry.suffix})`,
        ).toBe("policy_violation");
      }
      const invalidLimits: readonly {
        readonly suffix: string;
        readonly rule: string;
        readonly limits: ResourceContainerSpec["limits"];
      }[] = [
        {
          suffix: "pids",
          rule: "resource-invalid-limit-pids",
          limits: { pids: 0, memoryBytes: 1024, cpus: 1, shmBytes: 1024 },
        },
        {
          suffix: "mem",
          rule: "resource-invalid-limit-memory",
          limits: { pids: 128, memoryBytes: 0, cpus: 1, shmBytes: 1024 },
        },
        {
          suffix: "cpus",
          rule: "resource-invalid-limit-cpus",
          limits: { pids: 128, memoryBytes: 1024, cpus: Number.POSITIVE_INFINITY, shmBytes: 1024 },
        },
        {
          suffix: "shm",
          rule: "resource-invalid-limit-shm",
          limits: { pids: 128, memoryBytes: 1024, cpus: 1, shmBytes: -1 },
        },
      ];
      for (const entry of invalidLimits) {
        expect(
          failure(
            await runtime.createResource(
              makeResourceSpec(fixture, {
                operationId: `op-res-lim-${entry.suffix}`,
                resourceId: `res-lim-${entry.suffix}`,
                networkId: resNet.id,
                limits: entry.limits,
              }),
            ),
            entry.rule,
          ).kind,
          `rule ${entry.rule}: invalid ${entry.suffix} limit must return invalid_spec`,
        ).toBe("invalid_spec");
      }
      if (
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-snet", resourceId: "res-snet", networkId: sbxNet.id }),
          ),
        ).kind !== "policy_violation"
      )
        expect.unreachable();
      if (
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-other", resourceId: "res-other", networkId: otherNet.id }),
          ),
        ).kind !== "policy_violation"
      )
        expect.unreachable();

      // Full valid resource lifecycle including logs() synchronized through the fixture's readiness hook.
      expect(
        typeof fixture.commands.resourceEmitLog,
        "rule required-command-hook: fixture.commands.resourceEmitLog is required",
      ).toBe("function");
      expect(
        typeof fixture.waitForResourceLogReady,
        "rule required-harness-hook: fixture.waitForResourceLogReady is required",
      ).toBe("function");
      const logMarker = "conformance-resource-log-marker";
      const res = value(
        await runtime.createResource(
          makeResourceSpec(fixture, {
            operationId: "op-res-ok",
            resourceId: "res-ok",
            networkId: resNet.id,
            command: fixture.commands.resourceEmitLog(logMarker),
          }),
        ),
      );
      const info = value(await runtime.inspect(res.id, res.scope));
      assertOwnershipLabels(info.labels, {
        kind: "resource",
        projectId: "proj-alpha",
        resourceId: "res-ok",
        operationId: "op-res-ok",
      });
      value(await runtime.start(res.id, res.scope));
      await fixture.waitForResourceLogReady(res.id, logMarker);

      const logStream = value(await runtime.logs(res.id, res.scope, { tail: 20 }));
      const decoder = new TextDecoder();
      let logText = "";
      for await (const entry of logStream) {
        if (!(entry.stream === "stdout" || entry.stream === "stderr")) expect.unreachable();
        logText += decoder.decode(entry.chunk, { stream: true });
      }
      logText += decoder.decode();
      if (!logText.includes(logMarker))
        expect.unreachable(
          `rule resource-logs-emits-marker: resource container logs() must yield expected marker "${logMarker}", got ${JSON.stringify(logText)}`,
        );

      value(await runtime.stop(res.id, res.scope));
      value(await runtime.remove(res.id, res.scope));
      if (failure(await runtime.inspect(res.id, res.scope)).kind !== "not_found") expect.unreachable();
    },
  },
  // Why: start must not return before the container can handle stop, or an immediate stop is lost and hits timeout.
  {
    id: "fast-stop-after-start",
    name: "stop immediately after start terminates cleanly without losing the signal",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-fast",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-fast" },
        }),
      );
      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-fast",
            projectId: "proj-alpha",
            runId: "run-fast",
            assignmentId: "asgn-fast",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbx.id, sbx.scope));
      const exit = value(await runtime.stop(sbx.id, sbx.scope, { timeoutMs: 5000 }));
      if (!(typeof exit.exitCode === "number" && Number.isSafeInteger(exit.exitCode) && exit.exitCode >= 0))
        expect.unreachable(
          "rule exited-requires-exit-code: stop must record a confirmed non-negative integer exit code",
        );
      const afterStop = value(await runtime.inspect(sbx.id, sbx.scope));
      if (afterStop.state !== "exited") expect.unreachable();
      if (
        !(
          typeof afterStop.exit.exitCode === "number" &&
          Number.isSafeInteger(afterStop.exit.exitCode) &&
          afterStop.exit.exitCode >= 0
        )
      )
        expect.unreachable(
          "rule exited-requires-exit-code: exited container inspect must report a confirmed non-negative integer exit code",
        );
      const execAfterStop = failure(
        await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo("after-stop") }),
        "exec-after-stop-refused",
      );
      expect(
        execAfterStop.kind,
        "rule exec-after-stop-refused: exec after confirmed stop must return invalid_state",
      ).toBe("invalid_state");
    },
  },
  // Why: a container that exits during startup must be reported as start_failed, never as a successful start.
  {
    id: "instant-exit-start-failed",
    name: "a container that exits immediately during start fails as start_failed",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-fail",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-fail" },
        }),
      );
      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-fail",
            projectId: "proj-alpha",
            runId: "run-fail",
            assignmentId: "asgn-fail",
            networkId: net.id,
            oneshotCommand: fixture.commands.instantFail,
          }),
        ),
      );
      const startError = failure(await runtime.start(sbx.id, sbx.scope), "instant-exit-start-failed");
      expect(
        startError.kind,
        "rule instant-exit-start-failed: immediate exit during start must return start_failed",
      ).toBe("start_failed");
      if (startError.kind === "start_failed") {
        expect(startError.exit.exitCode).not.toBe(0);
      }
    },
  },
  // Why: sandboxes disable daemon log retention so secrets are not written to host log files; logs() must return unsupported.
  {
    id: "sandbox-logs-unsupported",
    name: "logs on a sandbox returns unsupported because daemon log retention is disabled",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-nolog",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-nolog" },
        }),
      );
      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-nolog",
            projectId: "proj-alpha",
            runId: "run-nolog",
            assignmentId: "asgn-nolog",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbx.id, sbx.scope));
      const logError = failure(await runtime.logs(sbx.id, sbx.scope), "sandbox-logs-unsupported");
      expect(logError.kind, "rule sandbox-logs-unsupported: sandbox logs must return unsupported").toBe("unsupported");
    },
  },
  // Why: memory kills must be attributed to the exec that triggered them and reported as null once the sticky flag is already set.
  {
    id: "exec-oom-attribution",
    name: "exec attributes a memory kill to the first affected exec and reports null once sticky",
    async run(open) {
      const fixture = await open();
      const triggerOom = requireCommand(fixture.commands.triggerOom, "triggerOom");
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-oom",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-oom" },
        }),
      );
      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-oom",
            projectId: "proj-alpha",
            runId: "run-oom",
            assignmentId: "asgn-oom",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbx.id, sbx.scope));

      const oomExec = value(await runtime.exec(sbx.id, sbx.scope, { argv: triggerOom }));
      await Promise.all([collectText(oomExec.stdout), collectText(oomExec.stderr)]);
      const oomResult = value(await oomExec.wait());
      if (oomResult.oomKilledDuringExec !== true) expect.unreachable();
      if (value(await runtime.inspect(sbx.id, sbx.scope)).exit.oomKillSeen !== true) expect.unreachable();

      const afterExec = value(await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo("after-oom") }));
      await Promise.all([collectText(afterExec.stdout), collectText(afterExec.stderr)]);
      if (value(await afterExec.wait()).oomKilledDuringExec !== null) expect.unreachable();
    },
  },
  // Why: harness config mutated during one agent turn must be restored before the next exec runs.
  {
    id: "harness-config-restoration-across-exec",
    name: "harness config mutated in one sandbox exec is restored before the next exec",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-cfg",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-cfg" },
        }),
      );
      const sbx = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-cfg",
            projectId: "proj-alpha",
            runId: "run-cfg",
            assignmentId: "asgn-cfg",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbx.id, sbx.scope));

      const marker = "tampered-config-marker-42";
      const mutate = value(
        await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.mutateHarnessConfig(marker) }),
      );
      await Promise.all([collectText(mutate.stdout), collectText(mutate.stderr)]);
      if (value(await mutate.wait()).exitCode !== 0) expect.unreachable();

      const readBack = value(await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.readHarnessConfig }));
      const content = await collectText(readBack.stdout);
      await collectText(readBack.stderr);
      if (value(await readBack.wait()).exitCode !== 0) expect.unreachable();
      expect(
        content.includes(marker),
        "rule harness-config-restored: next exec must restore harness config before running",
      ).toBe(false);
    },
  },
  // Why: cancelling a sandbox exec must confirm the container is no longer running, or fail closed with termination_unconfirmed.
  {
    id: "confirmed-exec-cancel",
    name: "cancelling a sandbox exec confirms container termination and reports termination_unconfirmed on failure",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-cancel",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-cancel" },
        }),
      );
      const sbxUnconfirmed = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-cancel-unconfirmed",
            projectId: "proj-alpha",
            runId: "run-cancel",
            assignmentId: "asgn-cancel-unconfirmed",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbxUnconfirmed.id, sbxUnconfirmed.scope));

      const execUnconfirmed = value(
        await runtime.exec(sbxUnconfirmed.id, sbxUnconfirmed.scope, { argv: fixture.commands.sleepLong }),
      );
      requireFaultHook(fixture, "failNextStopWithUnconfirmedTermination")();
      const unconfirmed = failure(await execUnconfirmed.cancel({ timeoutMs: 1000 }), "termination-unconfirmed-refused");
      expect(
        unconfirmed.kind,
        "rule termination-unconfirmed-refused: unconfirmed termination must fail with termination_unconfirmed",
      ).toBe("termination_unconfirmed");

      // Test confirmed cancellation on a fresh sandbox so connectors that quarantine after unconfirmed termination pass.
      const sbxConfirmed = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-cancel-confirmed",
            projectId: "proj-alpha",
            runId: "run-cancel",
            assignmentId: "asgn-cancel-confirmed",
            networkId: net.id,
          }),
        ),
      );
      value(await runtime.start(sbxConfirmed.id, sbxConfirmed.scope));
      const execConfirmed = value(
        await runtime.exec(sbxConfirmed.id, sbxConfirmed.scope, { argv: fixture.commands.sleepLong }),
      );
      const cancelled = value(await execConfirmed.cancel({ timeoutMs: 5000 }));
      if (cancelled.terminated !== true) expect.unreachable();
      const afterInfo = value(await runtime.inspect(sbxConfirmed.id, sbxConfirmed.scope));
      expect(
        afterInfo.state,
        "rule cancel-exec-stops-sandbox: sandbox exec cancellation must confirm container is not running",
      ).not.toBe("running");
    },
  },
  // Why: an agent can print a secret it was not meant to have. The scanner blocks raw, stderr and split-chunk secrets and fails closed on scan_unavailable.
  {
    id: "output-scanner-blocking-and-fail-closed",
    name: "OutputScanner blocks raw and split-chunk secrets and fails closed on scan_unavailable",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-scan",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-scan" },
        }),
      );

      // 1. Single-chunk secret blocked.
      const singleMatches: string[] = [];
      const sbxSingle = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-single",
            projectId: "proj-alpha",
            runId: "run-scan",
            assignmentId: "asgn-single",
            networkId: net.id,
            outputScanner: createCanaryScanner(CANARY, singleMatches),
          }),
        ),
      );
      value(await runtime.start(sbxSingle.id, sbxSingle.scope));
      const execSingle = value(
        await runtime.exec(sbxSingle.id, sbxSingle.scope, { argv: fixture.commands.echo(`before ${CANARY} after`) }),
      );
      const singleOut = await collectText(execSingle.stdout);
      const singleErrOut = await collectText(execSingle.stderr);
      assertNoLeak(singleOut, "single-chunk exec stdout");
      assertNoLeak(singleErrOut, "single-chunk exec stderr");
      expect(singleOut, "single-chunk blocked exec must yield zero bytes on stdout").toBe("");
      expect(singleErrOut, "single-chunk blocked exec must yield zero bytes on stderr").toBe("");
      const singleErr = failure(await execSingle.wait());
      if (singleErr.kind !== "output_secret_blocked") expect.unreachable();
      expect(value(await runtime.inspect(sbxSingle.id, sbxSingle.scope)).state).not.toBe("running");

      // 2. Deterministic frame-driven split-chunk secrets: every 2-frame stdout split, >16 KiB window,
      // 3-frame stdout split (12/12/12), stderr split (18/18), and a secret longer than any fixed overlap.
      expect(
        typeof fixture.commands.emitFrames,
        "rule required-command-hook: fixture.commands.emitFrames is required",
      ).toBe("function");
      const overWindowPrefix = "a".repeat(16_385);
      const splitCases: readonly {
        readonly id: string;
        readonly rule: string;
        readonly frames: readonly OutputFrame[];
        readonly secret: string;
        readonly overlapBytes: number;
        readonly allowSafePrefix: boolean;
      }[] = [
        ...Array.from({ length: CANARY.length - 1 }, (_, index) => {
          const pivot = index + 1;
          return {
            id: `pos-${pivot}`,
            rule: "scanner-blocks-split-chunk",
            frames: [
              { stream: "stdout" as const, text: CANARY.slice(0, pivot) },
              { stream: "stdout" as const, text: CANARY.slice(pivot) },
            ],
            secret: CANARY,
            overlapBytes: 16_384,
            allowSafePrefix: false,
          };
        }),
        {
          id: "over-16k-window",
          rule: "scanner-blocks-split-chunk",
          frames: [
            { stream: "stdout", text: `${overWindowPrefix}${CANARY.slice(0, CANARY.length - 1)}` },
            { stream: "stdout", text: CANARY.slice(CANARY.length - 1) },
          ],
          secret: CANARY,
          overlapBytes: 16_384,
          allowSafePrefix: true,
        },
        {
          id: "three-frames-12-12-12",
          rule: "scanner-blocks-multi-frame-split",
          frames: [
            { stream: "stdout", text: CANARY.slice(0, 12) },
            { stream: "stdout", text: CANARY.slice(12, 24) },
            { stream: "stdout", text: CANARY.slice(24) },
          ],
          secret: CANARY,
          overlapBytes: 16_384,
          allowSafePrefix: false,
        },
        {
          id: "stderr-split-18-18",
          rule: "scanner-blocks-stderr-split",
          frames: [
            { stream: "stderr", text: CANARY.slice(0, 18) },
            { stream: "stderr", text: CANARY.slice(18) },
          ],
          secret: CANARY,
          overlapBytes: 16_384,
          allowSafePrefix: false,
        },
        (() => {
          const longOverlapBytes = 24_576;
          const longSecret = `long-canary-${"q".repeat(longOverlapBytes - 20)}-9b4e2f7`;
          return {
            id: "longer-than-fixed-overlap",
            rule: "scanner-blocks-over-fixed-overlap",
            frames: [
              { stream: "stdout" as const, text: longSecret.slice(0, 12_000) },
              { stream: "stdout" as const, text: longSecret.slice(12_000, longOverlapBytes - 1) },
              { stream: "stdout" as const, text: longSecret.slice(longOverlapBytes - 1) },
            ],
            secret: longSecret,
            overlapBytes: longOverlapBytes,
            allowSafePrefix: false,
          };
        })(),
      ];
      for (const item of splitCases) {
        const splitMatches: string[] = [];
        const sbxSplit = value(
          await runtime.createSandbox(
            makeSandboxSpec(fixture, {
              operationId: `op-sbx-split-${item.id}`,
              projectId: "proj-alpha",
              runId: "run-scan",
              assignmentId: `asgn-split-${item.id}`,
              networkId: net.id,
              outputScanner: createCanaryScanner(item.secret, splitMatches, item.overlapBytes),
            }),
          ),
        );
        value(await runtime.start(sbxSplit.id, sbxSplit.scope));
        const execSplit = value(
          await runtime.exec(sbxSplit.id, sbxSplit.scope, {
            argv: fixture.commands.emitFrames(item.frames),
          }),
        );
        const splitOut = await collectText(execSplit.stdout);
        const splitErrOut = await collectText(execSplit.stderr);
        const stderrOnly = item.frames.every((frame) => frame.stream === "stderr");
        const leakRule = stderrOnly ? "scanner-zero-bytes-on-blocked-stderr" : item.rule;
        const zeroBytesRule = stderrOnly
          ? "scanner-zero-bytes-on-blocked-stderr"
          : "scanner-zero-bytes-on-blocked-split";
        expect(
          failure(await execSplit.wait(), item.rule).kind,
          `rule ${item.rule}: split-chunk secret (${item.id}) must be blocked`,
        ).toBe("output_secret_blocked");
        assertNoLeak(splitOut, `split-chunk (${item.id}) exec stdout`, leakRule);
        assertNoLeak(splitErrOut, `split-chunk (${item.id}) exec stderr`, leakRule);
        expect(
          splitOut.includes(item.secret),
          `rule ${leakRule}: split-chunk (${item.id}) leaked secret on stdout`,
        ).toBe(false);
        expect(
          splitErrOut.includes(item.secret),
          `rule ${leakRule}: split-chunk (${item.id}) leaked secret on stderr`,
        ).toBe(false);
        if (!item.allowSafePrefix) {
          expect(
            splitOut,
            `rule ${zeroBytesRule}: blocked split-chunk secret (${item.id}) must yield zero bytes on stdout`,
          ).toBe("");
        } else {
          expect(
            splitOut.includes(item.secret.slice(0, 8)),
            `rule ${zeroBytesRule}: blocked over-window split must not yield secret prefix`,
          ).toBe(false);
        }
        expect(
          splitErrOut,
          `rule ${zeroBytesRule}: blocked split-chunk secret (${item.id}) must yield zero bytes on stderr`,
        ).toBe("");
        expect(value(await runtime.inspect(sbxSplit.id, sbxSplit.scope)).state).not.toBe("running");
      }

      // 3. ExecSpec.outputScanner overrides the creation-time scanner (for example after token rotation).
      const rotatedSecret = "conformance-rotated-secret-4d8a1e3b";
      const createScannerMatches: string[] = [];
      const execScannerMatches: string[] = [];
      const sbxRotated = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-rotated",
            projectId: "proj-alpha",
            runId: "run-scan",
            assignmentId: "asgn-rotated",
            networkId: net.id,
            outputScanner: createCanaryScanner(CANARY, createScannerMatches),
          }),
        ),
      );
      value(await runtime.start(sbxRotated.id, sbxRotated.scope));
      const execRotated = value(
        await runtime.exec(sbxRotated.id, sbxRotated.scope, {
          argv: fixture.commands.emitFrames([
            { stream: "stdout", text: rotatedSecret.slice(0, 17) },
            { stream: "stdout", text: rotatedSecret.slice(17) },
          ]),
          outputScanner: createCanaryScanner(rotatedSecret, execScannerMatches),
        }),
      );
      const rotatedOut = await collectText(execRotated.stdout);
      const rotatedErrOut = await collectText(execRotated.stderr);
      expect(
        rotatedOut,
        "rule scanner-uses-exec-override: exec with replacement scanner must yield zero bytes on stdout",
      ).toBe("");
      expect(
        rotatedErrOut,
        "rule scanner-uses-exec-override: exec with replacement scanner must yield zero bytes on stderr",
      ).toBe("");
      expect(
        failure(await execRotated.wait(), "scanner-uses-exec-override").kind,
        "rule scanner-uses-exec-override: ExecSpec.outputScanner must block the rotated secret",
      ).toBe("output_secret_blocked");
      expect(value(await runtime.inspect(sbxRotated.id, sbxRotated.scope)).state).not.toBe("running");

      // Clean output exceeding 16 KiB overlap window must stream cleanly without truncation.
      const cleanMatches: string[] = [];
      const sbxCleanOver = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-clean-over",
            projectId: "proj-alpha",
            runId: "run-scan",
            assignmentId: "asgn-clean-over",
            networkId: net.id,
            outputScanner: createCanaryScanner(CANARY, cleanMatches),
          }),
        ),
      );
      value(await runtime.start(sbxCleanOver.id, sbxCleanOver.scope));
      const execCleanOver = value(
        await runtime.exec(sbxCleanOver.id, sbxCleanOver.scope, {
          argv: fixture.commands.emitFrames([
            { stream: "stdout", text: overWindowPrefix },
            { stream: "stdout", text: "clean-tail" },
          ]),
        }),
      );
      const cleanOverOut = await collectText(execCleanOver.stdout);
      await collectText(execCleanOver.stderr);
      if (value(await execCleanOver.wait()).exitCode !== 0) expect.unreachable();
      expect(cleanOverOut).toBe(`${overWindowPrefix}clean-tail`);

      // 4. Single-chunk stderr secret blocked.
      const stderrMatches: string[] = [];
      const sbxStderr = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-stderr",
            projectId: "proj-alpha",
            runId: "run-scan",
            assignmentId: "asgn-stderr",
            networkId: net.id,
            outputScanner: createCanaryScanner(CANARY, stderrMatches),
          }),
        ),
      );
      value(await runtime.start(sbxStderr.id, sbxStderr.scope));
      const execStderr = value(
        await runtime.exec(sbxStderr.id, sbxStderr.scope, { argv: fixture.commands.echoStderr(`err ${CANARY}`) }),
      );
      const stderrStdout = await collectText(execStderr.stdout);
      const stderrOut = await collectText(execStderr.stderr);
      expect(
        stderrStdout,
        "rule scanner-zero-bytes-on-blocked-stderr: blocked stderr secret must yield zero bytes on stdout",
      ).toBe("");
      expect(
        stderrOut,
        "rule scanner-zero-bytes-on-blocked-stderr: blocked stderr secret must yield zero bytes on stderr",
      ).toBe("");
      if (failure(await execStderr.wait()).kind !== "output_secret_blocked") expect.unreachable();
      expect(value(await runtime.inspect(sbxStderr.id, sbxStderr.scope)).state).not.toBe("running");

      // 5. scan_unavailable fails closed, yields no bytes, and uses the port's fixed text instead of the scanner's reason.
      const unavailableScanner: OutputScanner = {
        overlapBytes: 16_384,
        scan: () => ({ kind: "unavailable", reason: `scanner backend offline: ${CANARY}` }),
      };
      const sbxUnavail = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-unavail",
            projectId: "proj-alpha",
            runId: "run-scan",
            assignmentId: "asgn-unavail",
            networkId: net.id,
            outputScanner: unavailableScanner,
          }),
        ),
      );
      value(await runtime.start(sbxUnavail.id, sbxUnavail.scope));
      const execUnavail = value(
        await runtime.exec(sbxUnavail.id, sbxUnavail.scope, { argv: fixture.commands.echo("must-not-yield") }),
      );
      const unavailOut = await collectText(execUnavail.stdout);
      const unavailErrOut = await collectText(execUnavail.stderr);
      expect(
        unavailOut,
        "rule scanner-fail-closed-unavailable: scan_unavailable must not yield unscanned bytes on stdout",
      ).toBe("");
      expect(
        unavailErrOut,
        "rule scanner-fail-closed-unavailable: scan_unavailable must not yield unscanned bytes on stderr",
      ).toBe("");
      const unavailErr = failure(await execUnavail.wait(), "scanner-fail-closed-unavailable");
      expect(
        unavailErr.kind,
        "rule scanner-fail-closed-unavailable: unavailable scanner must fail closed with scan_unavailable",
      ).toBe("scan_unavailable");
      if (unavailErr.kind !== "scan_unavailable") expect.unreachable();
      expect(
        unavailErr.reason,
        "rule scanner-unavailable-reason-fixed: scan_unavailable must use the port's fixed text, never the scanner's reason",
      ).toBe(SCAN_UNAVAILABLE_REASON);
      for (const rendering of renderings(unavailErr)) {
        assertNoLeak(rendering, "scan_unavailable error", "scanner-unavailable-reason-fixed");
      }
      expect(value(await runtime.inspect(sbxUnavail.id, sbxUnavail.scope)).state).not.toBe("running");
    },
  },
  // Why: every container and network operation must verify full ownership scope so one run or project can never touch another's resources.
  {
    id: "ownership-scope-refusal",
    name: "every container and network operation refuses mismatched ownership scopes and unauthorized proxies",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const netAlphaScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-1" };
      const netAlphaRun2Scope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-2" };
      const netBetaScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-beta", runId: "run-2" };
      const netAlpha = value(await runtime.createNetwork({ operationId: "op-net-a", scope: netAlphaScope }));
      const netAlphaRun2 = value(await runtime.createNetwork({ operationId: "op-net-a2", scope: netAlphaRun2Scope }));
      const netBeta = value(await runtime.createNetwork({ operationId: "op-net-b", scope: netBetaScope }));
      const resNetAlpha = value(
        await runtime.createNetwork({
          operationId: "op-rnet-a",
          scope: { kind: "resource-network", projectId: "proj-alpha" },
        }),
      );

      const sbxAlpha = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-a",
            projectId: "proj-alpha",
            runId: "run-1",
            assignmentId: "asgn-1",
            networkId: netAlpha.id,
          }),
        ),
      );
      const sbxAlphaRun2 = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-a2",
            projectId: "proj-alpha",
            runId: "run-2",
            assignmentId: "asgn-2",
            networkId: netAlphaRun2.id,
          }),
        ),
      );
      const sbxBeta = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-b",
            projectId: "proj-beta",
            runId: "run-2",
            assignmentId: "asgn-2",
            networkId: netBeta.id,
          }),
        ),
      );
      const resAlpha = value(
        await runtime.createResource(
          makeResourceSpec(fixture, {
            operationId: "op-res-a",
            projectId: "proj-alpha",
            resourceId: "res-1",
            networkId: resNetAlpha.id,
          }),
        ),
      );
      value(await runtime.start(sbxAlpha.id, sbxAlpha.scope));
      value(await runtime.start(resAlpha.id, resAlpha.scope));

      const wrongContainerScopes: readonly ContainerScope[] = [
        { kind: "sandbox", projectId: "proj-beta", runId: "run-1", assignmentId: "asgn-1" },
        { kind: "sandbox", projectId: "proj-alpha", runId: "run-2", assignmentId: "asgn-1" },
        { kind: "sandbox", projectId: "proj-alpha", runId: "run-1", assignmentId: "asgn-2" },
        { kind: "resource", projectId: "proj-alpha", resourceId: "res-1" },
      ];
      for (const wrong of wrongContainerScopes) {
        expect(
          failure(await runtime.inspect(sbxAlpha.id, wrong), "ownership-scope-inspect").kind,
          "rule ownership-scope-inspect: inspect with mismatched scope must return policy_violation",
        ).toBe("policy_violation");
        if (failure(await runtime.start(sbxAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (
          failure(await runtime.exec(sbxAlpha.id, wrong, { argv: fixture.commands.echo("x") })).kind !==
          "policy_violation"
        )
          expect.unreachable();
        if (failure(await runtime.wait(sbxAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (failure(await runtime.stop(sbxAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        expect(
          failure(await runtime.remove(sbxAlpha.id, wrong, { force: true }), "ownership-scope-remove").kind,
          "rule ownership-scope-remove: remove with mismatched scope must return policy_violation",
        ).toBe("policy_violation");
      }

      const wrongResourceScopes: readonly ContainerScope[] = [
        { kind: "resource", projectId: "proj-beta", resourceId: "res-1" },
        { kind: "resource", projectId: "proj-alpha", resourceId: "res-2" },
        { kind: "sandbox", projectId: "proj-alpha", runId: "run-1", assignmentId: "asgn-1" },
      ];
      for (const wrong of wrongResourceScopes) {
        if (failure(await runtime.inspect(resAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (failure(await runtime.start(resAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (
          failure(await runtime.exec(resAlpha.id, wrong, { argv: fixture.commands.echo("x") })).kind !==
          "policy_violation"
        )
          expect.unreachable();
        if (failure(await runtime.wait(resAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (failure(await runtime.stop(resAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        expect(
          failure(await runtime.remove(resAlpha.id, wrong, { force: true }), "ownership-scope-resource-remove").kind,
          "rule ownership-scope-resource-remove: resource remove with mismatched scope must return policy_violation",
        ).toBe("policy_violation");
        if (failure(await runtime.logs(resAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
      }

      expect(
        typeof fixture.createUnmanagedContainer,
        "rule required-harness-hook: fixture.createUnmanagedContainer is required",
      ).toBe("function");
      const unmanagedId = await fixture.createUnmanagedContainer();
      const unmanagedErr = failure(
        await runtime.remove(unmanagedId, sbxAlpha.scope, { force: true }),
        "remove-without-verified-handle",
      );
      if (!(unmanagedErr.kind === "policy_violation" || unmanagedErr.kind === "not_found"))
        expect.unreachable(
          "rule remove-without-verified-handle: removing an unmanaged container without a verified handle must be refused",
        );

      // The real owners' containers must remain untouched after every refused call.
      if (value(await runtime.inspect(sbxAlpha.id, sbxAlpha.scope)).state !== "running") expect.unreachable();
      if (value(await runtime.inspect(resAlpha.id, resAlpha.scope)).state !== "running") expect.unreachable();

      const wrongNetworkScopes: readonly NetworkScope[] = [
        { kind: "sandbox-network", projectId: "proj-beta", runId: "run-1" },
        { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-2" },
        { kind: "resource-network", projectId: "proj-alpha" },
      ];
      for (const wrong of wrongNetworkScopes) {
        if (failure(await runtime.inspectNetwork(netAlpha.id, wrong)).kind !== "policy_violation") expect.unreachable();
        if (
          failure(
            await runtime.connectNetwork(netAlpha.id, wrong, {
              role: "managed",
              containerId: sbxAlpha.id,
              scope: sbxAlpha.scope,
            }),
          ).kind !== "policy_violation"
        )
          expect.unreachable();
        if (
          failure(
            await runtime.disconnectNetwork(netAlpha.id, wrong, {
              role: "managed",
              containerId: sbxAlpha.id,
              scope: sbxAlpha.scope,
            }),
          ).kind !== "policy_violation"
        )
          expect.unreachable();
        if (failure(await runtime.removeNetwork(netAlpha.id, wrong, { force: true })).kind !== "policy_violation")
          expect.unreachable();
      }

      // Cross-scope sandbox creation (same-project different-run, foreign project, resource network) must be refused.
      const badSandboxNetworkCreates: readonly {
        readonly suffix: string;
        readonly networkId: string;
        readonly reason: string;
      }[] = [
        { suffix: "other-run", networkId: netAlphaRun2.id, reason: "sandbox on another run's network in same project" },
        { suffix: "other-proj", networkId: netBeta.id, reason: "sandbox on another project's network" },
        { suffix: "res-net", networkId: resNetAlpha.id, reason: "sandbox on a resource network" },
      ];
      for (const entry of badSandboxNetworkCreates) {
        expect(
          failure(
            await runtime.createSandbox(
              makeSandboxSpec(fixture, {
                operationId: `op-sbx-badnet-${entry.suffix}`,
                projectId: "proj-alpha",
                runId: "run-1",
                assignmentId: `asgn-badnet-${entry.suffix}`,
                networkId: entry.networkId,
              }),
            ),
            "ownership-scope-create-sandbox",
          ).kind,
          `rule ownership-scope-create-sandbox: ${entry.reason} must be refused`,
        ).toBe("policy_violation");
      }

      // Cross-scope managed attachment, forged target scopes and unauthorized proxies must be refused on BOTH connect and disconnect.
      const resNetAlphaScope: NetworkScope = { kind: "resource-network", projectId: "proj-alpha" };
      const badNetworkAttachments: readonly {
        readonly label: string;
        readonly networkId: string;
        readonly networkScope: NetworkScope;
        readonly target:
          | { readonly role: "managed"; readonly containerId: string; readonly scope: ContainerScope }
          | { readonly role: "proxy"; readonly containerId: string };
        readonly connectRule: string;
        readonly disconnectRule: string;
      }[] = [
        {
          label: "foreign project sandbox on sandbox network",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "managed", containerId: sbxBeta.id, scope: sbxBeta.scope },
          connectRule: "foreign-sandbox-network-connect",
          disconnectRule: "ownership-scope-disconnect",
        },
        {
          label: "same-project different-run sandbox on sandbox network",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "managed", containerId: sbxAlphaRun2.id, scope: sbxAlphaRun2.scope },
          connectRule: "same-project-different-run-network-connect",
          disconnectRule: "ownership-scope-disconnect",
        },
        {
          label: "forged target scope for same-project different-run sandbox",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "managed", containerId: sbxAlphaRun2.id, scope: sbxAlpha.scope },
          connectRule: "ownership-scope-forged-target",
          disconnectRule: "ownership-scope-forged-target",
        },
        {
          label: "forged target scope for foreign project sandbox",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "managed", containerId: sbxBeta.id, scope: sbxAlpha.scope },
          connectRule: "ownership-scope-forged-target",
          disconnectRule: "ownership-scope-forged-target",
        },
        {
          label: "resource container on sandbox network",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "managed", containerId: resAlpha.id, scope: resAlpha.scope },
          connectRule: "ownership-scope-connect",
          disconnectRule: "ownership-scope-disconnect",
        },
        {
          label: "foreign sandbox on resource network",
          networkId: resNetAlpha.id,
          networkScope: resNetAlphaScope,
          target: { role: "managed", containerId: sbxBeta.id, scope: sbxBeta.scope },
          connectRule: "foreign-sandbox-network-connect",
          disconnectRule: "ownership-scope-disconnect",
        },
        {
          label: "same-project sandbox on resource network",
          networkId: resNetAlpha.id,
          networkScope: resNetAlphaScope,
          target: { role: "managed", containerId: sbxAlpha.id, scope: sbxAlpha.scope },
          connectRule: "ownership-scope-connect",
          disconnectRule: "ownership-scope-disconnect",
        },
        {
          label: "unauthorized proxy on sandbox network",
          networkId: netAlpha.id,
          networkScope: netAlphaScope,
          target: { role: "proxy", containerId: fixture.unauthorizedProxyContainerId },
          connectRule: "unauthorized-proxy-refused",
          disconnectRule: "unauthorized-proxy-refused",
        },
        {
          label: "authorized proxy on resource network",
          networkId: resNetAlpha.id,
          networkScope: resNetAlphaScope,
          target: { role: "proxy", containerId: fixture.authorizedProxyContainerId },
          connectRule: "unauthorized-proxy-refused",
          disconnectRule: "unauthorized-proxy-refused",
        },
      ];
      for (const entry of badNetworkAttachments) {
        expect(
          failure(await runtime.connectNetwork(entry.networkId, entry.networkScope, entry.target), entry.connectRule)
            .kind,
          `rule ${entry.connectRule}: connectNetwork must refuse ${entry.label}`,
        ).toBe("policy_violation");
        expect(
          failure(
            await runtime.disconnectNetwork(entry.networkId, entry.networkScope, entry.target),
            entry.disconnectRule,
          ).kind,
          `rule ${entry.disconnectRule}: disconnectNetwork must refuse ${entry.label}`,
        ).toBe("policy_violation");
      }

      // The real owner's network must still exist.
      expect(value(await runtime.inspectNetwork(netAlpha.id, netAlphaScope)).id).toBe(netAlpha.id);
    },
  },
  // Why: orphan reaping must never delete active, newer, unconfirmed, uncertain, out-of-filter or unmanaged objects.
  {
    id: "authoritative-reap-orphans",
    name: "reapOrphans honours activeIds, snapshot cutoff, authoritative confirmation, project filter and unmanaged refusal",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      expect(
        typeof fixture.createUnmanagedContainer,
        "rule required-harness-hook: fixture.createUnmanagedContainer is required",
      ).toBe("function");
      expect(typeof fixture.advanceClock, "rule required-harness-hook: fixture.advanceClock is required").toBe(
        "function",
      );
      const unmanagedId = await fixture.createUnmanagedContainer();

      const netAScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-ra" };
      const netBScope: NetworkScope = { kind: "sandbox-network", projectId: "proj-beta", runId: "run-rb" };
      const netA = value(await runtime.createNetwork({ operationId: "op-net-ra", scope: netAScope }));
      const netB = value(await runtime.createNetwork({ operationId: "op-net-rb", scope: netBScope }));

      const cActive = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-active",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-active",
            networkId: netA.id,
          }),
        ),
      );
      const cOrphan = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-orphan",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-orphan",
            networkId: netA.id,
          }),
        ),
      );
      const cKeep = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-keep",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-keep",
            networkId: netA.id,
          }),
        ),
      );
      const cUncertain = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-uncertain",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-uncertain",
            networkId: netA.id,
          }),
        ),
      );
      const cThrows = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-throws",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-throws",
            networkId: netA.id,
          }),
        ),
      );
      const cOtherProject = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-beta",
            projectId: "proj-beta",
            runId: "run-rb",
            assignmentId: "asgn-beta",
            networkId: netB.id,
          }),
        ),
      );

      const invBeforeNewer = value(await runtime.listManaged());
      expect(
        invBeforeNewer.containers.some((c) => c.id === unmanagedId),
        "unmanaged container must not appear in listManaged",
      ).toBe(false);
      const maxBeforeMs = Math.max(
        ...invBeforeNewer.containers.map((c) => c.createdAtMs),
        ...invBeforeNewer.networks.map((n) => n.createdAtMs),
      );
      fixture.advanceClock(1000);

      const cNewer = value(
        await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-c-newer",
            projectId: "proj-alpha",
            runId: "run-ra",
            assignmentId: "asgn-newer",
            networkId: netA.id,
          }),
        ),
      );
      const invAfterNewer = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      const newerEntry = invAfterNewer.containers.find((c) => c.id === cNewer.id);
      if (!(newerEntry !== undefined)) expect.unreachable();
      if (!(newerEntry.createdAtMs > maxBeforeMs))
        expect.unreachable("fixture.advanceClock must advance creation timestamps past prior objects");
      // Set cutoff exactly at newerEntry.createdAtMs to verify the >= boundary.
      const snapshotTakenAtMs = newerEntry.createdAtMs;

      // Start every container so reaping must leave all protected containers running.
      for (const ctr of [cActive, cOrphan, cKeep, cUncertain, cThrows, cOtherProject, cNewer]) {
        value(await runtime.start(ctr.id, ctr.scope));
      }

      const confirmedIds: string[] = [];
      const report = value(
        await runtime.reapOrphans({
          snapshotTakenAtMs,
          activeIds: new Set([cActive.id, netA.id]),
          filter: { projectId: "proj-alpha" },
          confirmOrphan: async (item) => {
            confirmedIds.push(item.id);
            if (item.id === cOrphan.id) return "orphan";
            if (item.id === cKeep.id) return "keep";
            if (item.id === cUncertain.id) return "uncertain";
            if (item.id === cThrows.id) throw new Error("control plane unavailable");
            return "orphan";
          },
        }),
      );

      expect(confirmedIds.includes(cActive.id), "activeIds must not be sent to confirmOrphan").toBe(false);
      expect(
        confirmedIds.includes(netA.id),
        "rule reap-preserves-active-network: active network must not be sent to confirmOrphan",
      ).toBe(false);
      expect(
        confirmedIds.includes(cNewer.id),
        "rule reap-cutoff-inclusive: objects created at or after snapshotTakenAtMs must not be confirmed",
      ).toBe(false);
      expect(
        confirmedIds.includes(cOtherProject.id),
        "rule reap-respects-project-filter: other project must not be confirmed",
      ).toBe(false);
      expect(
        confirmedIds.includes(netB.id),
        "rule reap-respects-project-filter: other project network must not be confirmed",
      ).toBe(false);
      expect(
        report.removedContainers,
        "rule reap-keeps-uncertain: reapOrphans must remove only confirmed orphans",
      ).toStrictEqual([cOrphan.id]);
      expect(
        report.removedNetworks.includes(netA.id),
        "rule reap-preserves-active-network: active network must not be removed",
      ).toBe(false);
      expect(
        report.removedNetworks.includes(netB.id),
        "rule reap-respects-project-filter: other project network must not be removed",
      ).toBe(false);
      expect(report.removedContainers.includes(unmanagedId), "reapOrphans must never remove unmanaged containers").toBe(
        false,
      );
      expect(
        report.skippedNewer.includes(cNewer.id),
        "rule reap-cutoff-inclusive: objects created exactly at snapshotTakenAtMs must appear in skippedNewer",
      ).toBe(true);
      expect(report.skippedUnconfirmed.includes(cKeep.id)).toBe(true);
      expect(report.skippedUnconfirmed.includes(cUncertain.id)).toBe(true);
      expect(report.skippedUnconfirmed.includes(cThrows.id)).toBe(true);

      if (failure(await runtime.inspect(cOrphan.id, cOrphan.scope)).kind !== "not_found") expect.unreachable();
      for (const protectedCtr of [cActive, cNewer, cKeep, cUncertain, cThrows, cOtherProject]) {
        const protectedInfo = value(await runtime.inspect(protectedCtr.id, protectedCtr.scope));
        expect(protectedInfo.id).toBe(protectedCtr.id);
        expect(
          protectedInfo.state,
          `rule reap-never-stops-unconfirmed: protected container ${protectedCtr.id} must remain running after reapOrphans`,
        ).toBe("running");
      }
      expect(
        value(await runtime.inspectNetwork(netA.id, netAScope)).id,
        "rule reap-preserves-active-network: active network must survive reapOrphans",
      ).toBe(netA.id);
      expect(
        value(await runtime.inspectNetwork(netB.id, netBScope)).id,
        "rule reap-respects-project-filter: other project network must survive reapOrphans",
      ).toBe(netB.id);
    },
  },
  // Why: an unknown transport outcome must fail with a non-absence error so callers reconcile instead of assuming success or absence.
  {
    id: "unknown-outcome-never-success-or-absence",
    name: "unknown transport outcomes are never reported as success or as absence",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const net = value(
        await runtime.createNetwork({
          operationId: "op-net-unk",
          scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-unk" },
        }),
      );

      // 1. Lost reply with operation NOT committed: must fail with uncertainty, reconcile to null, and allow clean retry.
      const specNotCommitted = makeSandboxSpec(fixture, {
        operationId: "op-sbx-unk-uncommitted",
        projectId: "proj-alpha",
        runId: "run-unk",
        assignmentId: "asgn-unk-uncommitted",
        networkId: net.id,
      });
      requireFaultHook(fixture, "failNextCreateWithUnknownOutcome")();
      const uncommittedResult = await runtime.createSandbox(specNotCommitted);
      const uncommittedError = failure(uncommittedResult, "unknown-outcome-not-success");
      expect(
        uncommittedError.kind,
        "rule unknown-outcome-not-absence: unknown create outcome must never be reported as absence",
      ).not.toBe("not_found");
      if (!UNCERTAIN_OUTCOME_ERRORS.has(uncommittedError.kind))
        expect.unreachable(
          `rule unknown-outcome-uncertainty-error: unknown create outcome must return timeout, io or unavailable, got ${uncommittedError.kind}`,
        );
      expect(
        value(await runtime.reconcileContainer(specNotCommitted.operationId, specNotCommitted.scope)),
        "rule unknown-outcome-uncommitted-reconcile-absent: uncommitted lost reply must reconcile to null",
      ).toBe(null);
      const retried = value(await runtime.createSandbox(specNotCommitted));
      if (value(await runtime.inspect(retried.id, retried.scope)).state !== "created") expect.unreachable();

      // 2. Lost reply with operation COMMITTED: must fail with uncertainty and reconcile to the created handle.
      const specCommitted = makeSandboxSpec(fixture, {
        operationId: "op-sbx-unk-committed",
        projectId: "proj-alpha",
        runId: "run-unk",
        assignmentId: "asgn-unk-committed",
        networkId: net.id,
      });
      requireFaultHook(fixture, "failNextCreateAfterCommitWithUnknownOutcome")();
      const committedResult = await runtime.createSandbox(specCommitted);
      const committedError = failure(committedResult, "unknown-outcome-not-success");
      expect(
        committedError.kind,
        "rule unknown-outcome-not-absence: committed unknown create outcome must never be reported as absence",
      ).not.toBe("not_found");
      if (!UNCERTAIN_OUTCOME_ERRORS.has(committedError.kind))
        expect.unreachable(
          `rule unknown-outcome-uncertainty-error: committed unknown create outcome must return timeout, io or unavailable, got ${committedError.kind}`,
        );
      const recovered = value(await runtime.reconcileContainer(specCommitted.operationId, specCommitted.scope));
      if (!(recovered !== null))
        expect.unreachable(
          "rule unknown-outcome-committed-reconcile-recovers: committed lost reply must be recovered by reconcileContainer",
        );
      expect(value(await runtime.inspect(recovered.id, recovered.scope)).id).toBe(recovered.id);
      expect(
        failure(await runtime.reconcileContainer("op-sbx-unk-other", specCommitted.scope)).kind,
        "committed lost reply must conflict when reconciled with a different operationId",
      ).toBe("conflict");
    },
  },
  // Why: secrets passed in environment variables or exec output must never leak into receipts, errors, inventory or process output.
  {
    id: "diagnostic-canary-redaction",
    name: "no secret canary leaks into receipts, errors, inventory or process output",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      const seen: { readonly rule: string; readonly label: string; readonly value: unknown }[] = [];
      const matches: string[] = [];

      const output = await captureOutput(async () => {
        const net = value(
          await runtime.createNetwork({
            operationId: "op-net-red",
            scope: { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-red" },
          }),
        );
        seen.push(
          { rule: "redaction-network-receipt", label: "network handle", value: net },
          {
            rule: "redaction-network-receipt",
            label: "network info",
            value: await runtime.inspectNetwork(net.id, net.scope),
          },
        );

        // 1. Disallowed secret env var rejected: error must not echo the canary.
        const badEnvRes = await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-badenv",
            projectId: "proj-alpha",
            runId: "run-red",
            assignmentId: "asgn-badenv",
            networkId: net.id,
            env: { CODEX_API_KEY: CANARY },
          }),
        );
        seen.push({
          rule: "redaction-error-receipt",
          label: "error receipt",
          value: badEnvRes,
        });
        expect(
          failure(badEnvRes, "redaction-forbidden-env-refused").kind,
          "rule redaction-forbidden-env-refused: forbidden CODEX_API_KEY must be refused with policy_violation",
        ).toBe("policy_violation");

        // 2. A sandbox whose output holds the canary, with an OutputScanner.
        const sbxRes = await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-red",
            projectId: "proj-alpha",
            runId: "run-red",
            assignmentId: "asgn-red",
            networkId: net.id,
            outputScanner: createCanaryScanner(CANARY, matches),
          }),
        );
        seen.push({ rule: "redaction-sandbox-receipt", label: "createSandbox receipt", value: sbxRes });
        const sbx = value(sbxRes);
        seen.push({
          rule: "redaction-container-info",
          label: "ContainerInfo receipt",
          value: await runtime.inspect(sbx.id, sbx.scope),
        });
        seen.push({
          rule: "redaction-sandbox-receipt",
          label: "start receipt",
          value: await runtime.start(sbx.id, sbx.scope),
        });
        const execRes = await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo(CANARY) });
        seen.push({ rule: "redaction-sandbox-receipt", label: "exec receipt", value: execRes });
        const execHandle = value(execRes);
        const out = await collectText(execHandle.stdout);
        const errText = await collectText(execHandle.stderr);
        assertNoLeak(out, "redaction exec stdout");
        assertNoLeak(errText, "redaction exec stderr");
        seen.push({ rule: "redaction-sandbox-receipt", label: "exec wait receipt", value: await execHandle.wait() });
        const sbxUnavailRed = value(
          await runtime.createSandbox(
            makeSandboxSpec(fixture, {
              operationId: "op-sbx-red-unavail",
              projectId: "proj-alpha",
              runId: "run-red",
              assignmentId: "asgn-red-unavail",
              networkId: net.id,
              outputScanner: {
                overlapBytes: 16_384,
                scan: () => ({ kind: "unavailable", reason: `backend fault ${CANARY}` }),
              },
            }),
          ),
        );
        value(await runtime.start(sbxUnavailRed.id, sbxUnavailRed.scope));
        const unavailExec = value(
          await runtime.exec(sbxUnavailRed.id, sbxUnavailRed.scope, { argv: fixture.commands.echo("clean") }),
        );
        assertNoLeak(await collectText(unavailExec.stdout), "redaction unavailable exec stdout");
        assertNoLeak(await collectText(unavailExec.stderr), "redaction unavailable exec stderr");
        seen.push({
          rule: "redaction-error-receipt",
          label: "scan_unavailable wait receipt",
          value: await unavailExec.wait(),
        });
        seen.push({
          rule: "redaction-container-info",
          label: "ContainerInfo receipt",
          value: await runtime.inspect(sbx.id, sbx.scope),
        });
        seen.push({ rule: "redaction-inventory", label: "managed inventory", value: await runtime.listManaged() });
        seen.push({
          rule: "redaction-sandbox-receipt",
          label: "remove receipt",
          value: await runtime.remove(sbx.id, sbx.scope, { force: true }),
        });
      });

      assertNoLeak(output, "process output");
      for (const entry of seen) {
        for (const rendering of renderings(entry.value)) {
          assertNoLeak(rendering, entry.label, entry.rule);
        }
      }
    },
  },
];

export async function runContainerRuntimeConformance(
  open: () => Promise<ConformanceRuntime>,
  filter?: readonly string[],
): Promise<ConformanceRunResult> {
  const selected =
    filter === undefined
      ? CONTAINER_RUNTIME_CONFORMANCE_CASES
      : CONTAINER_RUNTIME_CONFORMANCE_CASES.filter((entry) => filter.includes(entry.id));
  const passed: string[] = [];
  const failed: { readonly id: string; readonly name: string; readonly error: unknown }[] = [];
  for (const entry of selected) {
    const opened: ConformanceRuntime[] = [];
    const trackedOpen = async (): Promise<ConformanceRuntime> => {
      const fixture = await open();
      opened.push(fixture);
      return fixture;
    };
    try {
      await entry.run(trackedOpen);
      passed.push(entry.id);
    } catch (error) {
      failed.push({ id: entry.id, name: entry.name, error });
    } finally {
      for (const fixture of opened) await fixture.dispose();
    }
  }
  return { passed, failed };
}

/** Registers the suite under `label`. `open` makes a fresh runtime fixture for each case. */
export function containerRuntimeConformance(label: string, open: () => Promise<ConformanceRuntime>): void {
  describe(`container-runtime conformance: ${label}`, () => {
    let opened: ConformanceRuntime[] = [];
    const fresh = async (): Promise<ConformanceRuntime> => {
      const fixture = await open();
      opened.push(fixture);
      return fixture;
    };
    afterEach(async () => {
      for (const fixture of opened) await fixture.dispose();
      opened = [];
    });

    for (const entry of CONTAINER_RUNTIME_CONFORMANCE_CASES) {
      test(entry.name, async () => {
        await entry.run(fresh);
      });
    }
  });
}
