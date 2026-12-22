// The container-runtime conformance suite. A connector's test file calls
// `containerRuntimeConformance` with a factory for a fresh runtime fixture; every case goes
// through the engine-neutral port interface and nothing else.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { inspect } from "node:util";
import {
  type ContainerId,
  type ContainerRuntime,
  type ContainerRuntimeError,
  type ContainerRuntimeResult,
  type ContainerScope,
  type NetworkScope,
  type OutputScanner,
  type ProviderKind,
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
  readonly sandboxProvider: ProviderKind;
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
  assert.equal(
    typeof fn,
    "function",
    `rule required-fault-hook: fixture.faults.${hook} is required and must not be omitted`,
  );
  return fn as ConformanceFaults[K];
}

function requireCommand(argv: readonly string[] | undefined, name: string): readonly string[] {
  assert.ok(
    Array.isArray(argv) && argv.length > 0,
    `rule required-command-hook: fixture.commands.${name} is required and must be a non-empty argv`,
  );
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
    assert.notEqual(mount.source, "/", "rule sandbox-mounts-exact: sandbox must never bind-mount host root /");
    assert.notEqual(mount.target, "/", "rule sandbox-mounts-exact: sandbox must never bind-mount /");
    assert.equal(hasSocketPathSegment(mount.source), false, "sandbox must never mount a Unix socket");
    assert.equal(hasSocketPathSegment(mount.target), false, "sandbox must never mount a Unix socket");
  }
  assert.equal(
    actual.some((m) => m.target === "/workspace"),
    workspace === "isolated_clone",
    workspace === "isolated_clone"
      ? "rule sandbox-mounts-exact: workspace=isolated_clone must mount /workspace"
      : "rule sandbox-mounts-exact: workspace=none must omit /workspace",
  );
  assert.equal(
    actual.some((m) => m.target === "/home/sandbox"),
    true,
    "rule sandbox-mounts-exact: sandbox must mount /home/sandbox",
  );
  const normalize = (mounts: readonly ExpectedMount[]): readonly ExpectedMount[] =>
    [...mounts]
      .map((m) => ({ source: m.source, target: m.target, readOnly: m.readOnly }))
      .sort((a, b) => a.target.localeCompare(b.target) || a.source.localeCompare(b.source));
  assert.deepEqual(
    normalize(actual),
    normalize(expected),
    "rule sandbox-mounts-exact: sandbox mount read-back must match expected source paths, targets and readOnly flags",
  );
}

const CANARY_LEAKS = canaryForms(CANARY);

function assertNoLeak(text: string, what: string, rule = "redaction-no-secret-leak"): void {
  const leak = CANARY_LEAKS.find((form) => text.includes(form));
  assert.equal(leak, undefined, `rule ${rule}: ${what} leaked a secret value: ${text.slice(0, 200)}`);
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
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: ContainerRuntimeResult<T>, rule?: string): ContainerRuntimeError {
  if (result.ok) {
    const prefix = rule !== undefined ? `rule ${rule}: ` : "";
    assert.fail(`${prefix}expected failure, got ${JSON.stringify(result.value)}`);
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
  assert.equal(labels["factory.managed"], "true", "rule ownership-label-managed: missing factory.managed=true label");
  assert.ok(
    typeof labels["factory.instance"] === "string" && labels["factory.instance"].length > 0,
    "missing factory.instance label",
  );
  assert.equal(labels["factory.kind"], expected.kind, "factory.kind label mismatch");
  assert.equal(labels["factory.project_id"], expected.projectId, "factory.project_id label mismatch");
  assert.equal(labels["factory.operation_id"], expected.operationId, "factory.operation_id label mismatch");
  assert.ok(
    typeof labels["factory.spec_digest"] === "string" && labels["factory.spec_digest"].length > 0,
    "missing factory.spec_digest label",
  );
  const createdMs = Number(labels["factory.created_at_ms"]);
  assert.ok(Number.isSafeInteger(createdMs) && createdMs > 0, "invalid factory.created_at_ms label");
  if (expected.runId !== undefined) {
    assert.equal(labels["factory.run_id"], expected.runId, "factory.run_id label mismatch");
  }
  if (expected.assignmentId !== undefined) {
    assert.equal(labels["factory.assignment_id"], expected.assignmentId, "factory.assignment_id label mismatch");
  }
  if (expected.profileClass !== undefined) {
    assert.equal(labels["factory.profile_class"], expected.profileClass, "factory.profile_class label mismatch");
  }
  if (expected.resourceId !== undefined) {
    assert.equal(labels["factory.resource_id"], expected.resourceId, "factory.resource_id label mismatch");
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
} & (
  | { readonly authMode?: "native_isolated"; readonly outputScanner?: OutputScanner }
  | { readonly authMode: "token_in_sandbox_exception"; readonly outputScanner: OutputScanner }
);

function makeSandboxSpec(fixture: ConformanceRuntime, overrides: SandboxSpecOverrides): SandboxCreateSpec {
  const base = {
    operationId: overrides.operationId,
    scope: {
      kind: "sandbox" as const,
      projectId: overrides.projectId ?? "proj-alpha",
      runId: overrides.runId ?? "run-1",
      assignmentId: overrides.assignmentId ?? "asgn-1",
    },
    provider: fixture.sandboxProvider,
    profileClass: fixture.sandboxProfileClass,
    image: fixture.sandboxImage,
    workspace: overrides.workspace ?? ("isolated_clone" as const),
    networkId: overrides.networkId,
    env: overrides.env ?? {},
    ...(overrides.oneshotCommand !== undefined ? { oneshotCommand: overrides.oneshotCommand } : {}),
  };
  if (overrides.authMode === "token_in_sandbox_exception") {
    return {
      ...base,
      authMode: "token_in_sandbox_exception",
      outputScanner: overrides.outputScanner,
    };
  }
  return {
    ...base,
    authMode: "native_isolated",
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
      assert.equal(caps.port, "container-runtime");
      assert.match(caps.connector, /^[a-z][a-z0-9-]*$/);
      assert.ok(caps.isolation === "oci_container" || caps.isolation === "microvm");
      assert.equal(typeof caps.isolatedGateway, "boolean");
      assert.equal(typeof caps.selectivePathUnmask, "boolean");
      assert.equal(typeof caps.seccomp, "boolean");
      assert.equal(typeof caps.appArmor, "boolean");
      assert.equal(typeof caps.exec, "boolean");
      assert.equal(typeof caps.resourceContainers, "boolean");

      const health = await runtime.health();
      assert.equal(health.status, "ok", `expected healthy runtime, got ${JSON.stringify(health)}`);
      assert.ok(health.engineVersion.length > 0, "engineVersion must be non-empty");
      assert.ok(health.apiVersion.length > 0, "apiVersion must be non-empty");
      assert.ok(
        health.security.cgroupVersion === "1" ||
          health.security.cgroupVersion === "2" ||
          health.security.cgroupVersion === "unknown",
      );
      assert.ok(
        health.security.appArmorSource === "absent" ||
          health.security.appArmorSource === "policy_folder" ||
          health.security.appArmorSource === "probe_container",
      );
      if (caps.isolatedGateway) {
        assert.equal(health.security.isolatedGateway, true, "health must confirm isolatedGateway capability");
      }
      if (caps.seccomp) {
        assert.equal(health.security.seccomp, true, "health must confirm seccomp capability");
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
      assert.equal(net.scope.kind, "sandbox-network");

      const info = value(await runtime.inspectNetwork(net.id, scope));
      assert.equal(info.id, net.id);
      assert.equal(info.internal, true, "rule network-readback-internal: sandbox network must read back internal=true");
      assert.equal(
        runtime.capabilities().isolatedGateway,
        true,
        "rule network-readback-isolated-gateway: connector creating sandbox networks must declare isolatedGateway=true",
      );
      const netHealth = await runtime.health();
      assert.equal(netHealth.status, "ok");
      assert.equal(
        netHealth.security.isolatedGateway,
        true,
        "rule network-readback-isolated-gateway: health must report isolatedGateway=true when sandbox networks are created",
      );
      assert.equal(
        info.isolatedGateway,
        true,
        "rule network-readback-isolated-gateway: sandbox network must read back isolatedGateway=true",
      );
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
      assert.ok(
        typeof fixture.authorizedProxyContainerId === "string" && fixture.authorizedProxyContainerId.length > 0,
        "rule required-harness-hook: fixture.authorizedProxyContainerId is required",
      );
      value(
        await runtime.connectNetwork(net.id, scope, {
          role: "proxy",
          containerId: fixture.authorizedProxyContainerId,
        }),
      );

      value(await runtime.start(sbx.id, sbx.scope));
      value(await runtime.stop(sbx.id, sbx.scope));
      const stoppedInfo = value(await runtime.inspect(sbx.id, sbx.scope));
      assert.equal(stoppedInfo.state, "exited");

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
      assert.equal(
        inUseError.kind,
        "network_in_use",
        "rule network-in-use-stopped-attachment: stopped container must block unforced network removal",
      );

      value(await runtime.disconnectNetwork(net.id, scope, { role: "managed", containerId: sbx.id, scope: sbx.scope }));
      value(await runtime.remove(sbx.id, sbx.scope));
      value(await runtime.removeNetwork(net.id, scope, { force: false }));

      assert.equal(failure(await runtime.inspectNetwork(net.id, scope)).kind, "not_found");
      assert.equal(failure(await runtime.removeNetwork(net.id, scope)).kind, "not_found");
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

      assert.equal(value(await runtime.reconcileNetwork("op-net-absent", netScope)), null);

      const net1 = value(await runtime.createNetwork({ operationId: "op-net-rec", scope: netScope }));
      const netRetrySame = await runtime.createNetwork({ operationId: "op-net-rec", scope: netScope });
      if (netRetrySame.ok) {
        assert.equal(
          netRetrySame.value.id,
          net1.id,
          "rule no-duplicate-network-create: retry with same operationId must not create a second network",
        );
      } else {
        assert.equal(netRetrySame.error.kind, "conflict");
      }
      const netRetryDifferent = failure(
        await runtime.createNetwork({ operationId: "op-net-other", scope: netScope }),
        "no-duplicate-network-create",
      );
      assert.equal(netRetryDifferent.kind, "conflict");

      const invAfterNet = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox-network" }));
      assert.equal(
        invAfterNet.networks.length,
        1,
        "rule no-duplicate-network-create: network retry must not leave duplicate managed networks",
      );

      const reconciledNet = value(await runtime.reconcileNetwork("op-net-rec", netScope));
      assert.ok(
        reconciledNet !== null,
        "rule reconcile-finds-existing: reconcileNetwork must find existing network by operationId",
      );
      assert.equal(reconciledNet.id, net1.id);
      assert.equal(
        failure(await runtime.reconcileNetwork("op-net-wrong", netScope), "reconcile-mismatch-conflict").kind,
        "conflict",
        "rule reconcile-mismatch-conflict: reconcileNetwork with mismatched operationId must return conflict, not absence",
      );

      const sbxSpec = makeSandboxSpec(fixture, {
        operationId: "op-sbx-rec",
        projectId: "proj-alpha",
        runId: "run-rec",
        assignmentId: "asgn-rec",
        networkId: net1.id,
      });
      assert.equal(value(await runtime.reconcileContainer("op-sbx-absent", sbxSpec.scope)), null);

      const sbx1 = value(await runtime.createSandbox(sbxSpec));
      const sbxRetrySame = await runtime.createSandbox(sbxSpec);
      if (sbxRetrySame.ok) {
        assert.equal(
          sbxRetrySame.value.id,
          sbx1.id,
          "rule no-duplicate-sandbox-create: retry with same operationId must not create a second container",
        );
      } else {
        assert.equal(sbxRetrySame.error.kind, "conflict");
      }
      const sbxRetryDifferent = failure(
        await runtime.createSandbox({ ...sbxSpec, operationId: "op-sbx-other" }),
        "no-duplicate-sandbox-create",
      );
      assert.equal(sbxRetryDifferent.kind, "conflict");

      const invAfterSbx = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      assert.equal(
        invAfterSbx.containers.length,
        1,
        "rule no-duplicate-sandbox-create: sandbox retry must not leave duplicate managed containers",
      );

      const reconciledSbx = value(await runtime.reconcileContainer("op-sbx-rec", sbxSpec.scope));
      assert.ok(
        reconciledSbx !== null,
        "rule reconcile-finds-existing: reconcileContainer must find existing container by operationId",
      );
      assert.equal(reconciledSbx.id, sbx1.id);
      assert.equal(
        failure(await runtime.reconcileContainer("op-sbx-wrong", sbxSpec.scope), "reconcile-mismatch-conflict").kind,
        "conflict",
        "rule reconcile-mismatch-conflict: reconcileContainer with mismatched operationId must return conflict, not absence",
      );

      value(await runtime.start(sbx1.id, sbx1.scope));
      const reconciledRunning = value(await runtime.reconcileContainer("op-sbx-rec", sbxSpec.scope));
      assert.ok(
        reconciledRunning !== null,
        "rule reconcile-finds-running-container: reconcileContainer must find a running container by operationId",
      );
      assert.equal(
        reconciledRunning.id,
        sbx1.id,
        "rule reconcile-finds-running-container: reconcileContainer must return the running container handle",
      );

      const invRunning = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      assert.equal(
        invRunning.containers.some((c) => c.id === sbx1.id),
        true,
        "rule list-managed-includes-running: listManaged must include running containers",
      );

      // Scopes whose hyphen-joined names collide are distinct owners for both networks and containers.
      const colNetScopeA: NetworkScope = { kind: "sandbox-network", projectId: "proj-a", runId: "b-c" };
      const colNetScopeB: NetworkScope = { kind: "sandbox-network", projectId: "proj-a-b", runId: "c" };
      const colNetA = value(await runtime.createNetwork({ operationId: "op-net-col", scope: colNetScopeA }));
      assert.equal(
        value(await runtime.reconcileNetwork("op-net-col", colNetScopeB)),
        null,
        "rule reconcile-network-scope-collision: colliding joined network scope must not reconcile to another owner",
      );
      assert.equal(
        failure(await runtime.inspectNetwork(colNetA.id, colNetScopeB), "reconcile-network-scope-collision").kind,
        "policy_violation",
        "rule reconcile-network-scope-collision: colliding joined network scope must be refused on inspectNetwork",
      );
      const colNetB = value(await runtime.createNetwork({ operationId: "op-net-col-b", scope: colNetScopeB }));
      assert.notEqual(colNetB.id, colNetA.id);
      assert.equal(value(await runtime.reconcileNetwork("op-net-col", colNetScopeA))?.id, colNetA.id);
      assert.equal(value(await runtime.reconcileNetwork("op-net-col-b", colNetScopeB))?.id, colNetB.id);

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
        assert.equal(
          value(await runtime.reconcileContainer("op-sbx-col", collidingScope)),
          null,
          "rule reconcile-container-scope-collision: colliding joined sandbox scope must not reconcile to another owner",
        );
        assert.equal(
          failure(await runtime.inspect(colSbxA.id, collidingScope), "reconcile-container-scope-collision").kind,
          "policy_violation",
          "rule reconcile-container-scope-collision: colliding joined sandbox scope must be refused on inspect",
        );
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
      assert.notEqual(colSbxB.id, colSbxA.id);
      assert.equal(value(await runtime.reconcileContainer("op-sbx-col", colSbxA.scope))?.id, colSbxA.id);
      assert.equal(value(await runtime.reconcileContainer("op-sbx-col-b", colSbxB.scope))?.id, colSbxB.id);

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
      assert.equal(
        value(await runtime.reconcileContainer("op-res-col", collidingResScope)),
        null,
        "rule reconcile-container-scope-collision: colliding joined resource scope must not reconcile to another owner",
      );
      assert.equal(
        failure(await runtime.inspect(colResA.id, collidingResScope), "reconcile-container-scope-collision").kind,
        "policy_violation",
      );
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
      assert.equal(
        typeof fixture.expectedSandboxMounts,
        "function",
        "rule required-harness-hook: fixture.expectedSandboxMounts is required",
      );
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
      assert.equal(createdInfo.state, "created");
      assert.equal(createdInfo.imageId, sbx.imageId);
      assert.ok(createdInfo.imageId.length > 0);
      assertOwnershipLabels(createdInfo.labels, {
        kind: "sandbox",
        projectId: "proj-alpha",
        runId: "run-life",
        assignmentId: "asgn-life",
        profileClass: fixture.sandboxProfileClass,
        operationId: "op-sbx-life",
      });
      const lifeHome = createdInfo.mounts.find((m) => m.target === "/home/sandbox");
      assert.ok(noWsHome !== undefined && lifeHome !== undefined, "sandbox must mount /home/sandbox");
      assert.notEqual(
        lifeHome.source,
        noWsHome.source,
        "rule sandbox-home-per-assignment: each assignment must have a distinct /home/sandbox mount source",
      );
      assertExactSandboxMounts(
        createdInfo.mounts,
        fixture.expectedSandboxMounts(sbxSpec.scope, "isolated_clone"),
        "isolated_clone",
      );

      value(await runtime.start(sbx.id, sbx.scope));
      const runningInfo = value(await runtime.inspect(sbx.id, sbx.scope));
      assert.equal(runningInfo.state, "running");
      assert.ok(
        typeof runningInfo.networkIps[net.id] === "string" && runningInfo.networkIps[net.id] !== "",
        "networkIps must be keyed by network ID",
      );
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
      assert.equal(stdoutText, "hello-stdout");
      assert.equal(stderrText, "");
      assert.equal(echoExit.exitCode, 0);
      assert.equal(echoExit.oomKilledDuringExec, false);

      const errHandle = value(
        await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echoStderr("hello-stderr") }),
      );
      const [errOut, errErr] = await Promise.all([collectText(errHandle.stdout), collectText(errHandle.stderr)]);
      assert.equal(errOut, "");
      assert.equal(errErr, "hello-stderr");
      assert.equal(value(await errHandle.wait()).exitCode, 0);

      const hardeningProbe = value(
        await runtime.exec(sbx.id, sbx.scope, {
          argv: requireCommand(fixture.commands.verifyHardening, "verifyHardening"),
        }),
      );
      await Promise.all([collectText(hardeningProbe.stdout), collectText(hardeningProbe.stderr)]);
      assert.equal(
        value(await hardeningProbe.wait()).exitCode,
        0,
        "rule hardening-probe-passes: inside-sandbox hardening verification must exit 0",
      );

      const dnsProbe = value(
        await runtime.exec(sbx.id, sbx.scope, {
          argv: requireCommand(fixture.commands.probeUpstreamDns, "probeUpstreamDns"),
        }),
      );
      await Promise.all([collectText(dnsProbe.stdout), collectText(dnsProbe.stderr)]);
      assert.equal(
        value(await dnsProbe.wait()).exitCode,
        0,
        "rule upstream-dns-blocked: upstream DNS probe inside sandbox must fail to resolve and exit 0",
      );

      const unforcedRemoveErr = failure(
        await runtime.remove(sbx.id, sbx.scope, { force: false }),
        "unforced-remove-running-refused",
      );
      assert.equal(
        unforcedRemoveErr.kind,
        "invalid_state",
        "rule unforced-remove-running-refused: unforced remove of a running container must return invalid_state",
      );
      assert.equal(
        value(await runtime.inspect(sbx.id, sbx.scope)).state,
        "running",
        "rule unforced-remove-running-refused: failed unforced remove must preserve the running container",
      );

      value(await runtime.stop(sbx.id, sbx.scope));
      assert.equal(value(await runtime.inspect(sbx.id, sbx.scope)).state, "exited");
      value(await runtime.remove(sbx.id, sbx.scope));
      assert.equal(failure(await runtime.inspect(sbx.id, sbx.scope)).kind, "not_found");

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
      assert.equal(
        mismatchErr.kind,
        "readback_mismatch",
        "rule readback-mismatch-refused: read-back mismatch must fail with readback_mismatch",
      );
      const remaining = value(await runtime.listManaged({ projectId: "proj-alpha", kind: "sandbox" }));
      assert.equal(
        remaining.containers.length,
        0,
        "rule readback-mismatch-cleanup: readback_mismatch must remove the misconfigured container",
      );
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
      assert.equal(
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-host", resourceId: "res-host", networkId: "host" }),
          ),
        ).kind,
        "policy_violation",
      );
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
        assert.equal(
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
          "policy_violation",
          `rule ${entry.rule}: resource container must refuse Unix socket mount (${entry.suffix})`,
        );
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
        assert.equal(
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
          "invalid_spec",
          `rule ${entry.rule}: invalid ${entry.suffix} limit must return invalid_spec`,
        );
      }
      assert.equal(
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-snet", resourceId: "res-snet", networkId: sbxNet.id }),
          ),
        ).kind,
        "policy_violation",
      );
      assert.equal(
        failure(
          await runtime.createResource(
            makeResourceSpec(fixture, { operationId: "op-res-other", resourceId: "res-other", networkId: otherNet.id }),
          ),
        ).kind,
        "policy_violation",
      );

      // Full valid resource lifecycle including logs() synchronized through the fixture's readiness hook.
      assert.equal(
        typeof fixture.commands.resourceEmitLog,
        "function",
        "rule required-command-hook: fixture.commands.resourceEmitLog is required",
      );
      assert.equal(
        typeof fixture.waitForResourceLogReady,
        "function",
        "rule required-harness-hook: fixture.waitForResourceLogReady is required",
      );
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
        assert.ok(entry.stream === "stdout" || entry.stream === "stderr");
        logText += decoder.decode(entry.chunk, { stream: true });
      }
      logText += decoder.decode();
      assert.ok(
        logText.includes(logMarker),
        `rule resource-logs-emits-marker: resource container logs() must yield expected marker "${logMarker}", got ${JSON.stringify(logText)}`,
      );

      value(await runtime.stop(res.id, res.scope));
      value(await runtime.remove(res.id, res.scope));
      assert.equal(failure(await runtime.inspect(res.id, res.scope)).kind, "not_found");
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
      assert.ok(
        typeof exit.exitCode === "number" && Number.isSafeInteger(exit.exitCode) && exit.exitCode >= 0,
        "rule exited-requires-exit-code: stop must record a confirmed non-negative integer exit code",
      );
      const afterStop = value(await runtime.inspect(sbx.id, sbx.scope));
      assert.equal(afterStop.state, "exited");
      assert.ok(
        typeof afterStop.exit.exitCode === "number" &&
          Number.isSafeInteger(afterStop.exit.exitCode) &&
          afterStop.exit.exitCode >= 0,
        "rule exited-requires-exit-code: exited container inspect must report a confirmed non-negative integer exit code",
      );
      const execAfterStop = failure(
        await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo("after-stop") }),
        "exec-after-stop-refused",
      );
      assert.equal(
        execAfterStop.kind,
        "invalid_state",
        "rule exec-after-stop-refused: exec after confirmed stop must return invalid_state",
      );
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
      assert.equal(
        startError.kind,
        "start_failed",
        "rule instant-exit-start-failed: immediate exit during start must return start_failed",
      );
      if (startError.kind === "start_failed") {
        assert.notEqual(startError.exit.exitCode, 0);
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
      assert.equal(logError.kind, "unsupported", "rule sandbox-logs-unsupported: sandbox logs must return unsupported");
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
      assert.equal(oomResult.oomKilledDuringExec, true);
      assert.equal(value(await runtime.inspect(sbx.id, sbx.scope)).exit.oomKillSeen, true);

      const afterExec = value(await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.echo("after-oom") }));
      await Promise.all([collectText(afterExec.stdout), collectText(afterExec.stderr)]);
      assert.equal(value(await afterExec.wait()).oomKilledDuringExec, null);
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
      assert.equal(value(await mutate.wait()).exitCode, 0);

      const readBack = value(await runtime.exec(sbx.id, sbx.scope, { argv: fixture.commands.readHarnessConfig }));
      const content = await collectText(readBack.stdout);
      await collectText(readBack.stderr);
      assert.equal(value(await readBack.wait()).exitCode, 0);
      assert.equal(
        content.includes(marker),
        false,
        "rule harness-config-restored: next exec must restore harness config before running",
      );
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
      assert.equal(
        unconfirmed.kind,
        "termination_unconfirmed",
        "rule termination-unconfirmed-refused: unconfirmed termination must fail with termination_unconfirmed",
      );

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
      assert.equal(cancelled.terminated, true);
      const afterInfo = value(await runtime.inspect(sbxConfirmed.id, sbxConfirmed.scope));
      assert.notEqual(
        afterInfo.state,
        "running",
        "rule cancel-exec-stops-sandbox: sandbox exec cancellation must confirm container is not running",
      );
    },
  },
  // Why: token-in-sandbox mode requires an OutputScanner that blocks raw, stderr and split-chunk secrets and fails closed on scan_unavailable.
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

      // Mandatory scanner under token_in_sandbox_exception (runtime enforcement even if caller bypasses TypeScript).
      const missingScannerSpec = {
        ...makeSandboxSpec(fixture, {
          operationId: "op-sbx-noscanner",
          projectId: "proj-alpha",
          runId: "run-scan",
          assignmentId: "asgn-noscanner",
          networkId: net.id,
        }),
        authMode: "token_in_sandbox_exception",
      } as unknown as SandboxCreateSpec;
      assert.equal(
        failure(await runtime.createSandbox(missingScannerSpec), "output-scanner-required").kind,
        "policy_violation",
        "rule output-scanner-required: token_in_sandbox_exception without OutputScanner must be refused",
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
            authMode: "token_in_sandbox_exception",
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
      assert.equal(singleOut, "", "single-chunk blocked exec must yield zero bytes on stdout");
      assert.equal(singleErrOut, "", "single-chunk blocked exec must yield zero bytes on stderr");
      const singleErr = failure(await execSingle.wait());
      assert.equal(singleErr.kind, "output_secret_blocked");
      assert.notEqual(value(await runtime.inspect(sbxSingle.id, sbxSingle.scope)).state, "running");

      // 2. Deterministic frame-driven split-chunk secrets: every 2-frame stdout split, >16 KiB window,
      // 3-frame stdout split (12/12/12), stderr split (18/18), and a secret longer than any fixed overlap.
      assert.equal(
        typeof fixture.commands.emitFrames,
        "function",
        "rule required-command-hook: fixture.commands.emitFrames is required",
      );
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
              authMode: "token_in_sandbox_exception",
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
        assert.equal(
          failure(await execSplit.wait(), item.rule).kind,
          "output_secret_blocked",
          `rule ${item.rule}: split-chunk secret (${item.id}) must be blocked`,
        );
        assertNoLeak(splitOut, `split-chunk (${item.id}) exec stdout`, leakRule);
        assertNoLeak(splitErrOut, `split-chunk (${item.id}) exec stderr`, leakRule);
        assert.equal(
          splitOut.includes(item.secret),
          false,
          `rule ${leakRule}: split-chunk (${item.id}) leaked secret on stdout`,
        );
        assert.equal(
          splitErrOut.includes(item.secret),
          false,
          `rule ${leakRule}: split-chunk (${item.id}) leaked secret on stderr`,
        );
        if (!item.allowSafePrefix) {
          assert.equal(
            splitOut,
            "",
            `rule ${zeroBytesRule}: blocked split-chunk secret (${item.id}) must yield zero bytes on stdout`,
          );
        } else {
          assert.equal(
            splitOut.includes(item.secret.slice(0, 8)),
            false,
            `rule ${zeroBytesRule}: blocked over-window split must not yield secret prefix`,
          );
        }
        assert.equal(
          splitErrOut,
          "",
          `rule ${zeroBytesRule}: blocked split-chunk secret (${item.id}) must yield zero bytes on stderr`,
        );
        assert.notEqual(value(await runtime.inspect(sbxSplit.id, sbxSplit.scope)).state, "running");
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
            authMode: "token_in_sandbox_exception",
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
      assert.equal(
        rotatedOut,
        "",
        "rule scanner-uses-exec-override: exec with replacement scanner must yield zero bytes on stdout",
      );
      assert.equal(
        rotatedErrOut,
        "",
        "rule scanner-uses-exec-override: exec with replacement scanner must yield zero bytes on stderr",
      );
      assert.equal(
        failure(await execRotated.wait(), "scanner-uses-exec-override").kind,
        "output_secret_blocked",
        "rule scanner-uses-exec-override: ExecSpec.outputScanner must block the rotated secret",
      );
      assert.notEqual(value(await runtime.inspect(sbxRotated.id, sbxRotated.scope)).state, "running");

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
            authMode: "token_in_sandbox_exception",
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
      assert.equal(value(await execCleanOver.wait()).exitCode, 0);
      assert.equal(cleanOverOut, `${overWindowPrefix}clean-tail`);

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
            authMode: "token_in_sandbox_exception",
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
      assert.equal(
        stderrStdout,
        "",
        "rule scanner-zero-bytes-on-blocked-stderr: blocked stderr secret must yield zero bytes on stdout",
      );
      assert.equal(
        stderrOut,
        "",
        "rule scanner-zero-bytes-on-blocked-stderr: blocked stderr secret must yield zero bytes on stderr",
      );
      assert.equal(failure(await execStderr.wait()).kind, "output_secret_blocked");
      assert.notEqual(value(await runtime.inspect(sbxStderr.id, sbxStderr.scope)).state, "running");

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
            authMode: "token_in_sandbox_exception",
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
      assert.equal(
        unavailOut,
        "",
        "rule scanner-fail-closed-unavailable: scan_unavailable must not yield unscanned bytes on stdout",
      );
      assert.equal(
        unavailErrOut,
        "",
        "rule scanner-fail-closed-unavailable: scan_unavailable must not yield unscanned bytes on stderr",
      );
      const unavailErr = failure(await execUnavail.wait(), "scanner-fail-closed-unavailable");
      assert.equal(
        unavailErr.kind,
        "scan_unavailable",
        "rule scanner-fail-closed-unavailable: unavailable scanner must fail closed with scan_unavailable",
      );
      assert.equal(
        unavailErr.reason,
        SCAN_UNAVAILABLE_REASON,
        "rule scanner-unavailable-reason-fixed: scan_unavailable must use the port's fixed text, never the scanner's reason",
      );
      for (const rendering of renderings(unavailErr)) {
        assertNoLeak(rendering, "scan_unavailable error", "scanner-unavailable-reason-fixed");
      }
      assert.notEqual(value(await runtime.inspect(sbxUnavail.id, sbxUnavail.scope)).state, "running");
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
        assert.equal(
          failure(await runtime.inspect(sbxAlpha.id, wrong), "ownership-scope-inspect").kind,
          "policy_violation",
          "rule ownership-scope-inspect: inspect with mismatched scope must return policy_violation",
        );
        assert.equal(failure(await runtime.start(sbxAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(
          failure(await runtime.exec(sbxAlpha.id, wrong, { argv: fixture.commands.echo("x") })).kind,
          "policy_violation",
        );
        assert.equal(failure(await runtime.wait(sbxAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(failure(await runtime.stop(sbxAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(
          failure(await runtime.remove(sbxAlpha.id, wrong, { force: true }), "ownership-scope-remove").kind,
          "policy_violation",
          "rule ownership-scope-remove: remove with mismatched scope must return policy_violation",
        );
      }

      const wrongResourceScopes: readonly ContainerScope[] = [
        { kind: "resource", projectId: "proj-beta", resourceId: "res-1" },
        { kind: "resource", projectId: "proj-alpha", resourceId: "res-2" },
        { kind: "sandbox", projectId: "proj-alpha", runId: "run-1", assignmentId: "asgn-1" },
      ];
      for (const wrong of wrongResourceScopes) {
        assert.equal(failure(await runtime.inspect(resAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(failure(await runtime.start(resAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(
          failure(await runtime.exec(resAlpha.id, wrong, { argv: fixture.commands.echo("x") })).kind,
          "policy_violation",
        );
        assert.equal(failure(await runtime.wait(resAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(failure(await runtime.stop(resAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(
          failure(await runtime.remove(resAlpha.id, wrong, { force: true }), "ownership-scope-resource-remove").kind,
          "policy_violation",
          "rule ownership-scope-resource-remove: resource remove with mismatched scope must return policy_violation",
        );
        assert.equal(failure(await runtime.logs(resAlpha.id, wrong)).kind, "policy_violation");
      }

      assert.equal(
        typeof fixture.createUnmanagedContainer,
        "function",
        "rule required-harness-hook: fixture.createUnmanagedContainer is required",
      );
      const unmanagedId = await fixture.createUnmanagedContainer();
      const unmanagedErr = failure(
        await runtime.remove(unmanagedId, sbxAlpha.scope, { force: true }),
        "remove-without-verified-handle",
      );
      assert.ok(
        unmanagedErr.kind === "policy_violation" || unmanagedErr.kind === "not_found",
        "rule remove-without-verified-handle: removing an unmanaged container without a verified handle must be refused",
      );

      // The real owners' containers must remain untouched after every refused call.
      assert.equal(value(await runtime.inspect(sbxAlpha.id, sbxAlpha.scope)).state, "running");
      assert.equal(value(await runtime.inspect(resAlpha.id, resAlpha.scope)).state, "running");

      const wrongNetworkScopes: readonly NetworkScope[] = [
        { kind: "sandbox-network", projectId: "proj-beta", runId: "run-1" },
        { kind: "sandbox-network", projectId: "proj-alpha", runId: "run-2" },
        { kind: "resource-network", projectId: "proj-alpha" },
      ];
      for (const wrong of wrongNetworkScopes) {
        assert.equal(failure(await runtime.inspectNetwork(netAlpha.id, wrong)).kind, "policy_violation");
        assert.equal(
          failure(
            await runtime.connectNetwork(netAlpha.id, wrong, {
              role: "managed",
              containerId: sbxAlpha.id,
              scope: sbxAlpha.scope,
            }),
          ).kind,
          "policy_violation",
        );
        assert.equal(
          failure(
            await runtime.disconnectNetwork(netAlpha.id, wrong, {
              role: "managed",
              containerId: sbxAlpha.id,
              scope: sbxAlpha.scope,
            }),
          ).kind,
          "policy_violation",
        );
        assert.equal(
          failure(await runtime.removeNetwork(netAlpha.id, wrong, { force: true })).kind,
          "policy_violation",
        );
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
        assert.equal(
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
          "policy_violation",
          `rule ownership-scope-create-sandbox: ${entry.reason} must be refused`,
        );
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
        assert.equal(
          failure(await runtime.connectNetwork(entry.networkId, entry.networkScope, entry.target), entry.connectRule)
            .kind,
          "policy_violation",
          `rule ${entry.connectRule}: connectNetwork must refuse ${entry.label}`,
        );
        assert.equal(
          failure(
            await runtime.disconnectNetwork(entry.networkId, entry.networkScope, entry.target),
            entry.disconnectRule,
          ).kind,
          "policy_violation",
          `rule ${entry.disconnectRule}: disconnectNetwork must refuse ${entry.label}`,
        );
      }

      // The real owner's network must still exist.
      assert.equal(value(await runtime.inspectNetwork(netAlpha.id, netAlphaScope)).id, netAlpha.id);
    },
  },
  // Why: orphan reaping must never delete active, newer, unconfirmed, uncertain, out-of-filter or unmanaged objects.
  {
    id: "authoritative-reap-orphans",
    name: "reapOrphans honours activeIds, snapshot cutoff, authoritative confirmation, project filter and unmanaged refusal",
    async run(open) {
      const fixture = await open();
      const { runtime } = fixture;
      assert.equal(
        typeof fixture.createUnmanagedContainer,
        "function",
        "rule required-harness-hook: fixture.createUnmanagedContainer is required",
      );
      assert.equal(
        typeof fixture.advanceClock,
        "function",
        "rule required-harness-hook: fixture.advanceClock is required",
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
      assert.equal(
        invBeforeNewer.containers.some((c) => c.id === unmanagedId),
        false,
        "unmanaged container must not appear in listManaged",
      );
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
      assert.ok(newerEntry !== undefined);
      assert.ok(
        newerEntry.createdAtMs > maxBeforeMs,
        "fixture.advanceClock must advance creation timestamps past prior objects",
      );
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

      assert.equal(confirmedIds.includes(cActive.id), false, "activeIds must not be sent to confirmOrphan");
      assert.equal(
        confirmedIds.includes(netA.id),
        false,
        "rule reap-preserves-active-network: active network must not be sent to confirmOrphan",
      );
      assert.equal(
        confirmedIds.includes(cNewer.id),
        false,
        "rule reap-cutoff-inclusive: objects created at or after snapshotTakenAtMs must not be confirmed",
      );
      assert.equal(
        confirmedIds.includes(cOtherProject.id),
        false,
        "rule reap-respects-project-filter: other project must not be confirmed",
      );
      assert.equal(
        confirmedIds.includes(netB.id),
        false,
        "rule reap-respects-project-filter: other project network must not be confirmed",
      );
      assert.deepEqual(
        report.removedContainers,
        [cOrphan.id],
        "rule reap-keeps-uncertain: reapOrphans must remove only confirmed orphans",
      );
      assert.equal(
        report.removedNetworks.includes(netA.id),
        false,
        "rule reap-preserves-active-network: active network must not be removed",
      );
      assert.equal(
        report.removedNetworks.includes(netB.id),
        false,
        "rule reap-respects-project-filter: other project network must not be removed",
      );
      assert.equal(
        report.removedContainers.includes(unmanagedId),
        false,
        "reapOrphans must never remove unmanaged containers",
      );
      assert.equal(
        report.skippedNewer.includes(cNewer.id),
        true,
        "rule reap-cutoff-inclusive: objects created exactly at snapshotTakenAtMs must appear in skippedNewer",
      );
      assert.equal(report.skippedUnconfirmed.includes(cKeep.id), true);
      assert.equal(report.skippedUnconfirmed.includes(cUncertain.id), true);
      assert.equal(report.skippedUnconfirmed.includes(cThrows.id), true);

      assert.equal(failure(await runtime.inspect(cOrphan.id, cOrphan.scope)).kind, "not_found");
      for (const protectedCtr of [cActive, cNewer, cKeep, cUncertain, cThrows, cOtherProject]) {
        const protectedInfo = value(await runtime.inspect(protectedCtr.id, protectedCtr.scope));
        assert.equal(protectedInfo.id, protectedCtr.id);
        assert.equal(
          protectedInfo.state,
          "running",
          `rule reap-never-stops-unconfirmed: protected container ${protectedCtr.id} must remain running after reapOrphans`,
        );
      }
      assert.equal(
        value(await runtime.inspectNetwork(netA.id, netAScope)).id,
        netA.id,
        "rule reap-preserves-active-network: active network must survive reapOrphans",
      );
      assert.equal(
        value(await runtime.inspectNetwork(netB.id, netBScope)).id,
        netB.id,
        "rule reap-respects-project-filter: other project network must survive reapOrphans",
      );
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
      assert.notEqual(
        uncommittedError.kind,
        "not_found",
        "rule unknown-outcome-not-absence: unknown create outcome must never be reported as absence",
      );
      assert.ok(
        UNCERTAIN_OUTCOME_ERRORS.has(uncommittedError.kind),
        `rule unknown-outcome-uncertainty-error: unknown create outcome must return timeout, io or unavailable, got ${uncommittedError.kind}`,
      );
      assert.equal(
        value(await runtime.reconcileContainer(specNotCommitted.operationId, specNotCommitted.scope)),
        null,
        "rule unknown-outcome-uncommitted-reconcile-absent: uncommitted lost reply must reconcile to null",
      );
      const retried = value(await runtime.createSandbox(specNotCommitted));
      assert.equal(value(await runtime.inspect(retried.id, retried.scope)).state, "created");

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
      assert.notEqual(
        committedError.kind,
        "not_found",
        "rule unknown-outcome-not-absence: committed unknown create outcome must never be reported as absence",
      );
      assert.ok(
        UNCERTAIN_OUTCOME_ERRORS.has(committedError.kind),
        `rule unknown-outcome-uncertainty-error: committed unknown create outcome must return timeout, io or unavailable, got ${committedError.kind}`,
      );
      const recovered = value(await runtime.reconcileContainer(specCommitted.operationId, specCommitted.scope));
      assert.ok(
        recovered !== null,
        "rule unknown-outcome-committed-reconcile-recovers: committed lost reply must be recovered by reconcileContainer",
      );
      assert.equal(value(await runtime.inspect(recovered.id, recovered.scope)).id, recovered.id);
      assert.equal(
        failure(await runtime.reconcileContainer("op-sbx-unk-other", specCommitted.scope)).kind,
        "conflict",
        "committed lost reply must conflict when reconciled with a different operationId",
      );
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
        assert.equal(
          failure(badEnvRes, "redaction-forbidden-env-refused").kind,
          "policy_violation",
          "rule redaction-forbidden-env-refused: forbidden CODEX_API_KEY must be refused with policy_violation",
        );

        // 2. Authorized token_in_sandbox_exception with OutputScanner.
        const env: Record<string, string> =
          fixture.sandboxProfileClass === "sandbox-claude" ? { CLAUDE_CODE_OAUTH_TOKEN: CANARY } : {};
        const sbxRes = await runtime.createSandbox(
          makeSandboxSpec(fixture, {
            operationId: "op-sbx-red",
            projectId: "proj-alpha",
            runId: "run-red",
            assignmentId: "asgn-red",
            networkId: net.id,
            authMode: "token_in_sandbox_exception",
            env,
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
              authMode: "token_in_sandbox_exception",
              env,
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
