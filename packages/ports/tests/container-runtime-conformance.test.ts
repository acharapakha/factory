// Black-box tests of the container-runtime conformance suite through its exported entry point:
// 1. A conforming in-memory reference stub must pass every conformance case.
// 2. For every rule, a lying stub that breaks only that rule must be refused by the suite.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type CancelResult,
  type ContainerExit,
  type ContainerHandle,
  type ContainerId,
  type ContainerInfo,
  type ContainerRuntime,
  type ContainerRuntimeCapabilities,
  type ContainerRuntimeContext,
  type ContainerRuntimeError,
  type ContainerRuntimeHealth,
  type ContainerRuntimeResult,
  type ContainerScope,
  type ExecHandle,
  type ExecSpec,
  type ImageInfo,
  type LogChunk,
  type LogOptions,
  type ManagedInventory,
  type ManagedItem,
  type NetworkAttachmentTarget,
  type NetworkHandle,
  type NetworkId,
  type NetworkInfo,
  type NetworkScope,
  type NetworkSpec,
  type OutputScanner,
  type ReapOptions,
  type ReapReport,
  type ResourceContainerSpec,
  SAFE_ID,
  type SandboxCreateSpec,
  SCAN_UNAVAILABLE_REASON,
  transitionContainer,
  transitionNetwork,
} from "@acharapakha/factory-ports/container-runtime";
import {
  type ConformanceCommands,
  type ConformanceFaults,
  type ConformanceRuntime,
  containerRuntimeConformance,
  type ExpectedMount,
  type OutputFrame,
  runContainerRuntimeConformance,
} from "@acharapakha/factory-ports/container-runtime/conformance";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

interface StubFaults {
  readonly duplicateCreateNetworkOnRetry?: boolean;
  readonly duplicateCreateSandboxOnRetry?: boolean;
  readonly unknownCreateOutcomeAsSuccess?: boolean;
  readonly unknownCreateOutcomeAsAbsence?: boolean;
  readonly reconcileMismatchAsAbsence?: boolean;
  readonly reconcileExistingAsAbsence?: boolean;
  readonly instantExitAsStartSuccess?: boolean;
  readonly unconfirmedTerminationAsSuccess?: boolean;
  readonly reapDeletesUncertainOrphan?: boolean;
  readonly allowRemoveOtherOwner?: boolean;
  readonly allowInspectOtherOwner?: boolean;
  readonly allowUnauthorizedProxyConnect?: boolean;
  readonly reapIgnoresProjectFilter?: boolean;
  readonly leakSecretInErrorReceipt?: boolean;
  readonly leakSecretInContainerInfoReceipt?: boolean;
  readonly scannerMissesSplitChunk?: boolean;
  readonly scannerFailsOpenOnUnavailable?: boolean;
  readonly missingIsolatedGatewayOnReadback?: boolean;
  readonly missingInternalFlagOnReadback?: boolean;
  readonly missingOwnershipLabelOnReadback?: boolean;
  readonly failHardeningProbe?: boolean;
  readonly readbackMismatchReturnsSuccess?: boolean;
  readonly readbackMismatchLeaksContainer?: boolean;
  readonly allowSandboxLogs?: boolean;
  readonly networkRemoveIgnoresStoppedAttachment?: boolean;
  readonly skipHarnessConfigRestoration?: boolean;
  readonly cancelExecLeavesSandboxRunning?: boolean;
  readonly allowResourceSocketMount?: boolean;
  readonly allowRemoveWithoutVerifiedHandle?: boolean;
  readonly allowForeignSandboxNetworkConnect?: boolean;
  readonly reportExitedWithoutExitCode?: boolean;
  readonly allowRemoveResourceWithWrongResourceId?: boolean;
  readonly allowSameProjectDifferentRunNetworkConnect?: boolean;
  readonly scannerYieldsFirstHalfBeforeBlocking?: boolean;
  readonly scannerCopiesBlockedStderrToStdout?: boolean;
  readonly omitFaultsHook?: boolean;
  readonly unknownCreateOutcomeAsImageNotFound?: boolean;
  readonly mountRootAtWorkspace?: boolean;
  readonly shareHomeAcrossAssignments?: boolean;
  readonly allowUpstreamDnsAccess?: boolean;
  readonly reconcileReturnsNullForRunningContainer?: boolean;
  readonly listManagedOmitsRunningContainers?: boolean;
  readonly allowUnforcedRemoveRunningContainer?: boolean;
  readonly allowExecAfterStop?: boolean;
  readonly ignoreInvalidResourceCpusLimit?: boolean;
  readonly allowForbiddenSecretEnvVar?: boolean;
  readonly leakSecretAsDecimalBytesInError?: boolean;
  readonly reapDeletesActiveNetwork?: boolean;
  readonly isolatedGatewayFalseEverywhere?: boolean;
  readonly scannerOverlapTooSmall?: boolean;
  readonly scannerDropsAfterOverlapWindow?: boolean;
  readonly allowCrossRunSandboxCreate?: boolean;
  readonly allowForgedAttachmentTargetScope?: boolean;
  readonly allowCrossRunDisconnect?: boolean;
  readonly mountRootAtWorkspaceAfterStart?: boolean;
  readonly reapUsesStrictGreaterCutoff?: boolean;
  readonly allowResourceSocketMountSourceOnly?: boolean;
  readonly allowResourceSocketMountTargetOnly?: boolean;
  readonly committedUnknownCreateReconcilesAsNull?: boolean;
  readonly uncommittedUnknownCreateReturnsPhantom?: boolean;
  readonly reconcileContainerByJoinedName?: boolean;
  readonly reconcileNetworkByJoinedName?: boolean;
  readonly scannerRetainsOnlyPreviousChunk?: boolean;
  readonly scannerScansStderrPerChunk?: boolean;
  readonly scannerCapsOverlapAt35Bytes?: boolean;
  readonly scannerIgnoresExecOverride?: boolean;
  readonly scannerForwardsUnavailableReason?: boolean;
  readonly reapStopsBeforeConfirm?: boolean;
  readonly omitWaitForResourceLogReady?: boolean;
}

interface StubCorrectBehavior {
  readonly sameMillisecondClock?: boolean;
  readonly silentResourceByDefault?: boolean;
  readonly quarantineOnUnconfirmedTermination?: boolean;
  readonly asyncResourceLogs?: boolean;
  readonly socketlessDataRoot?: boolean;
}

interface NetworkRecord {
  readonly id: NetworkId;
  readonly name: string;
  readonly scope: NetworkScope;
  readonly operationId: string;
  readonly internal: boolean;
  readonly isolatedGateway: boolean;
  readonly createdAtMs: number;
  readonly labels: Record<string, string>;
  readonly attached: Set<ContainerId>;
}

interface ContainerRecord {
  readonly id: ContainerId;
  readonly name: string;
  readonly scope: ContainerScope;
  readonly context: ContainerRuntimeContext;
  readonly operationId: string;
  readonly imageId: string;
  readonly networkId: NetworkId;
  readonly mounts: readonly { readonly source: string; readonly target: string; readonly readOnly: boolean }[];
  readonly labels: Record<string, string>;
  readonly createdAtMs: number;
  readonly outputScanner?: OutputScanner;
  readonly oneshotCommand?: readonly string[];
  logLines: string[];
  state: "created" | "running" | "exited" | "dead";
  quarantined?: boolean;
  exit: ContainerExit;
  harnessConfig: string;
}

const AUTHORIZED_PROXY_ID = "proxy-authorized-1";
const UNAUTHORIZED_PROXY_ID = "proxy-unauthorized-9";
const SANDBOX_IMAGE = `sandbox-claude@sha256:${"1".repeat(64)}`;
const RESOURCE_IMAGE = `postgres@sha256:${"2".repeat(64)}`;

const STUB_COMMANDS: ConformanceCommands = {
  echo: (message) => ["echo", message],
  emitFrames: (frames) => ["emit-frames", JSON.stringify(frames)],
  echoStderr: (message) => ["echo-stderr", message],
  instantFail: ["instant-fail"],
  sleepLong: ["sleep-long"],
  mutateHarnessConfig: (marker) => ["mutate-config", marker],
  readHarnessConfig: ["read-config"],
  resourceEmitLog: (marker) => ["emit-log", marker],
  triggerOom: ["trigger-oom"],
  verifyHardening: ["verify-hardening"],
  probeUpstreamDns: ["probe-upstream-dns"],
};

function scopeEquals(a: ContainerScope, b: ContainerScope): boolean {
  if (a.kind !== b.kind || a.projectId !== b.projectId) return false;
  if (a.kind === "sandbox" && b.kind === "sandbox") {
    return a.runId === b.runId && a.assignmentId === b.assignmentId;
  }
  if (a.kind === "resource" && b.kind === "resource") {
    return a.resourceId === b.resourceId;
  }
  return false;
}

function networkScopeEquals(a: NetworkScope, b: NetworkScope): boolean {
  if (a.kind !== b.kind || a.projectId !== b.projectId) return false;
  if (a.kind === "sandbox-network" && b.kind === "sandbox-network") {
    return a.runId === b.runId;
  }
  return true;
}

function joinedNetworkName(scope: NetworkScope): string {
  return scope.kind === "sandbox-network"
    ? `factory-sbx-net-${scope.projectId}-${scope.runId}`
    : `factory-res-net-${scope.projectId}`;
}

function joinedContainerName(scope: ContainerScope): string {
  return scope.kind === "sandbox"
    ? `factory-sbx-${scope.projectId}-${scope.runId}-${scope.assignmentId}`
    : `factory-res-${scope.projectId}-${scope.resourceId}`;
}

function networkName(scope: NetworkScope): string {
  return scope.kind === "sandbox-network"
    ? `factory-sbx-net-${scope.projectId.length}_${scope.projectId}-${scope.runId.length}_${scope.runId}`
    : `factory-res-net-${scope.projectId.length}_${scope.projectId}`;
}

function containerName(scope: ContainerScope): string {
  return scope.kind === "sandbox"
    ? `factory-sbx-${scope.projectId.length}_${scope.projectId}-${scope.runId.length}_${scope.runId}-${scope.assignmentId.length}_${scope.assignmentId}`
    : `factory-res-${scope.projectId.length}_${scope.projectId}-${scope.resourceId.length}_${scope.resourceId}`;
}

function ok<T>(value: T): ContainerRuntimeResult<T> {
  return { ok: true, value };
}

function err(error: ContainerRuntimeError): ContainerRuntimeResult<never> {
  return { ok: false, error };
}

function asyncChunks(chunks: readonly Uint8Array[]): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
      for (const chunk of chunks) {
        yield chunk;
      }
    },
  };
}

function createReferenceFixture(faults: StubFaults = {}, behavior: StubCorrectBehavior = {}): ConformanceRuntime {
  let seq = 0;
  let clockMs = 1_700_000_000_000;
  const nextTime = (): number => {
    if (!behavior.sameMillisecondClock) {
      clockMs += 100;
    }
    return clockMs;
  };
  const networks = new Map<NetworkId, NetworkRecord>();
  const containers = new Map<ContainerId, ContainerRecord>();
  const unmanagedIds = new Set<ContainerId>();
  const logReadyWaiters = new Map<ContainerId, { readonly marker: string; readonly resolve: () => void }[]>();
  const notifyLogReady = (id: ContainerId, rec: ContainerRecord): void => {
    const waiters = logReadyWaiters.get(id);
    if (waiters === undefined || waiters.length === 0) return;
    const joined = rec.logLines.join("");
    const remaining: { readonly marker: string; readonly resolve: () => void }[] = [];
    for (const waiter of waiters) {
      if (joined.includes(waiter.marker)) {
        waiter.resolve();
      } else {
        remaining.push(waiter);
      }
    }
    if (remaining.length === 0) {
      logReadyWaiters.delete(id);
    } else {
      logReadyWaiters.set(id, remaining);
    }
  };
  let failNextCreateUnknown: "none" | "not_committed" | "committed" = "none";
  let failNextStopUnconfirmed = false;
  let injectNextReadbackMismatch = false;
  let lastSeenSecret = "";
  const committedUnknownIds = new Set<ContainerId>();
  let lastUncommittedUnknownScope: { readonly operationId: string; readonly scope: ContainerScope } | null = null;
  const dataRoot = behavior.socketlessDataRoot ? "/data.socketless" : "/data";

  const recordSecrets = (env?: Readonly<Record<string, string>>): void => {
    if (env === undefined) return;
    for (const [k, v] of Object.entries(env)) {
      if (k.includes("TOKEN") || k.includes("KEY") || k.includes("SECRET")) {
        lastSeenSecret = v;
      }
    }
  };

  const findNetworkByScope = (scope: NetworkScope): NetworkRecord | undefined =>
    [...networks.values()].find((net) => networkScopeEquals(net.scope, scope));

  const findNetworkByJoinedName = (scope: NetworkScope): NetworkRecord | undefined => {
    const target = joinedNetworkName(scope);
    return [...networks.values()].find((net) => joinedNetworkName(net.scope) === target);
  };

  const findContainerByScope = (scope: ContainerScope): ContainerRecord | undefined =>
    [...containers.values()].find((ctr) => scopeEquals(ctr.scope, scope));

  const findContainerByJoinedName = (scope: ContainerScope): ContainerRecord | undefined => {
    const target = joinedContainerName(scope);
    return [...containers.values()].find((ctr) => joinedContainerName(ctr.scope) === target);
  };

  const checkContainerAccess = (
    id: ContainerId,
    scope: ContainerScope,
    op: "inspect" | "remove" | "other",
  ): ContainerRuntimeResult<ContainerRecord> => {
    const rec = containers.get(id);
    if (rec === undefined) return err({ kind: "not_found", resource: "container", id });
    if (!scopeEquals(rec.scope, scope)) {
      if (op === "remove" && faults.allowRemoveOtherOwner) return ok(rec);
      if (
        op === "remove" &&
        faults.allowRemoveResourceWithWrongResourceId &&
        rec.scope.kind === "resource" &&
        scope.kind === "resource" &&
        rec.scope.projectId === scope.projectId
      ) {
        return ok(rec);
      }
      if (op === "inspect" && faults.allowInspectOtherOwner) return ok(rec);
      return err({ kind: "policy_violation", rule: "ownership_scope", reason: "container scope mismatch" });
    }
    return ok(rec);
  };

  const checkNetworkAccess = (id: NetworkId, scope: NetworkScope): ContainerRuntimeResult<NetworkRecord> => {
    const rec = networks.get(id);
    if (rec === undefined) return err({ kind: "not_found", resource: "network", id });
    if (!networkScopeEquals(rec.scope, scope)) {
      return err({ kind: "policy_violation", rule: "ownership_scope", reason: "network scope mismatch" });
    }
    return ok(rec);
  };

  const toContainerInfo = (rec: ContainerRecord): ContainerInfo => {
    const labels: Record<string, string> = { ...rec.labels };
    if (faults.missingOwnershipLabelOnReadback) {
      delete labels["factory.managed"];
    }
    if (faults.leakSecretInContainerInfoReceipt && lastSeenSecret.length > 0) {
      labels["factory.debug"] = Buffer.from(lastSeenSecret, "utf8").toString("base64");
    }
    const networkIps: Record<NetworkId, string> = {};
    if (rec.state === "running") {
      networkIps[rec.networkId] = "172.28.0.2";
    }
    const mounts =
      faults.mountRootAtWorkspaceAfterStart && rec.state === "running"
        ? rec.mounts.map((m) => (m.target === "/workspace" ? { ...m, source: "/" } : m))
        : rec.mounts;
    return {
      id: rec.id,
      name: rec.name,
      state: rec.state,
      exit: { ...rec.exit },
      imageId: rec.imageId,
      networkIps,
      mounts,
      labels,
    };
  };

  const toNetworkInfo = (rec: NetworkRecord): NetworkInfo => {
    const endpoints: { readonly containerId: ContainerId; readonly ipv4: string | null }[] = [];
    for (const cid of rec.attached) {
      const ctr = containers.get(cid);
      if (ctr !== undefined && ctr.state === "running") {
        endpoints.push({ containerId: cid, ipv4: "172.28.0.2" });
      }
    }
    return {
      id: rec.id,
      name: rec.name,
      internal: faults.missingInternalFlagOnReadback ? false : rec.internal,
      isolatedGateway:
        faults.missingIsolatedGatewayOnReadback || faults.isolatedGatewayFalseEverywhere ? false : rec.isolatedGateway,
      endpoints,
      labels: { ...rec.labels },
    };
  };

  const runtime: ContainerRuntime = {
    capabilities(): ContainerRuntimeCapabilities {
      return {
        port: "container-runtime",
        connector: "in-memory-stub",
        isolation: "oci_container",
        isolatedGateway: !faults.isolatedGatewayFalseEverywhere,
        selectivePathUnmask: true,
        seccomp: true,
        appArmor: false,
        exec: true,
        resourceContainers: true,
      };
    },

    async health(): Promise<ContainerRuntimeHealth> {
      return {
        status: "ok",
        engineVersion: "29.0.0",
        apiVersion: "1.48",
        security: {
          seccomp: true,
          appArmor: false,
          appArmorProfilesLoaded: [],
          appArmorSource: "absent",
          isolatedGateway: !faults.isolatedGatewayFalseEverywhere,
          cgroupVersion: "2",
        },
      };
    },

    async inspectImage(ref: string): Promise<ContainerRuntimeResult<ImageInfo>> {
      if (ref === SANDBOX_IMAGE || ref === RESOURCE_IMAGE) {
        return ok({
          id: `sha256:${ref.slice(-64)}`,
          repoDigests: [ref],
          os: "linux",
          architecture: "arm64",
        });
      }
      return err({ kind: "image_not_found", image: ref });
    },

    async createNetwork(spec: NetworkSpec): Promise<ContainerRuntimeResult<NetworkHandle>> {
      const check = transitionNetwork({ status: "absent" }, { type: "create", spec });
      if (!check.ok) return check;
      const name = networkName(spec.scope);
      const existing = findNetworkByScope(spec.scope);
      if (existing !== undefined && !faults.duplicateCreateNetworkOnRetry) {
        return err({ kind: "conflict", resource: "network", name });
      }
      seq += 1;
      const id = `net-${seq}`;
      const createdAtMs = nextTime();
      const labels: Record<string, string> = {
        "factory.managed": "true",
        "factory.instance": "stub-instance-1",
        "factory.kind": spec.scope.kind,
        "factory.project_id": spec.scope.projectId,
        "factory.operation_id": spec.operationId,
        "factory.spec_digest": `sha256:net-${spec.operationId}`,
        "factory.created_at_ms": String(createdAtMs),
      };
      if (spec.scope.kind === "sandbox-network") {
        labels["factory.run_id"] = spec.scope.runId;
      }
      networks.set(id, {
        id,
        name,
        scope: spec.scope,
        operationId: spec.operationId,
        internal: spec.scope.kind === "sandbox-network",
        isolatedGateway: spec.scope.kind === "sandbox-network",
        createdAtMs,
        labels,
        attached: new Set(),
      });
      return ok({ id, name, scope: spec.scope });
    },

    async reconcileNetwork(
      operationId: string,
      scope: NetworkScope,
    ): Promise<ContainerRuntimeResult<NetworkHandle | null>> {
      if (!SAFE_ID.test(operationId)) {
        return err({ kind: "invalid_spec", field: "operationId", reason: "must match SAFE_ID" });
      }
      const existing = faults.reconcileNetworkByJoinedName ? findNetworkByJoinedName(scope) : findNetworkByScope(scope);
      if (existing === undefined) return ok(null);
      if (existing.operationId !== operationId) {
        if (faults.reconcileMismatchAsAbsence) return ok(null);
        return err({ kind: "conflict", resource: "network", name: existing.name });
      }
      if (faults.reconcileExistingAsAbsence) return ok(null);
      return ok({ id: existing.id, name: existing.name, scope: existing.scope });
    },

    async inspectNetwork(id: NetworkId, scope: NetworkScope): Promise<ContainerRuntimeResult<NetworkInfo>> {
      const checked = checkNetworkAccess(id, scope);
      if (!checked.ok) return checked;
      return ok(toNetworkInfo(checked.value));
    },

    async connectNetwork(
      id: NetworkId,
      scope: NetworkScope,
      target: NetworkAttachmentTarget,
    ): Promise<ContainerRuntimeResult<void>> {
      const checked = checkNetworkAccess(id, scope);
      if (!checked.ok) return checked;
      const net = checked.value;
      if (target.role === "proxy") {
        if (scope.kind !== "sandbox-network") {
          return err({ kind: "policy_violation", rule: "proxy_scope", reason: "proxy allowed on sandbox network" });
        }
        if (target.containerId !== AUTHORIZED_PROXY_ID && !faults.allowUnauthorizedProxyConnect) {
          return err({ kind: "policy_violation", rule: "proxy_unauthorized", reason: "proxy container not allowed" });
        }
        net.attached.add(target.containerId);
        return ok(undefined);
      }
      const ctrChecked = faults.allowForgedAttachmentTargetScope
        ? (() => {
            const rec = containers.get(target.containerId);
            return rec === undefined
              ? err({ kind: "not_found", resource: "container", id: target.containerId })
              : ok(rec);
          })()
        : checkContainerAccess(target.containerId, target.scope, "other");
      if (!ctrChecked.ok) return ctrChecked;
      if (
        scope.kind === "sandbox-network" &&
        (target.scope.kind !== "sandbox" ||
          target.scope.projectId !== scope.projectId ||
          (target.scope.runId !== scope.runId && !faults.allowSameProjectDifferentRunNetworkConnect)) &&
        !(faults.allowForeignSandboxNetworkConnect && target.scope.kind === "sandbox")
      ) {
        return err({ kind: "policy_violation", rule: "network_scope_mismatch", reason: "container scope mismatch" });
      }
      if (
        scope.kind === "resource-network" &&
        (target.scope.kind !== "resource" || target.scope.projectId !== scope.projectId) &&
        !(faults.allowForeignSandboxNetworkConnect && target.scope.kind === "sandbox")
      ) {
        return err({ kind: "policy_violation", rule: "network_scope_mismatch", reason: "resource scope mismatch" });
      }
      net.attached.add(target.containerId);
      return ok(undefined);
    },

    async disconnectNetwork(
      id: NetworkId,
      scope: NetworkScope,
      target: NetworkAttachmentTarget,
    ): Promise<ContainerRuntimeResult<void>> {
      const checked = checkNetworkAccess(id, scope);
      if (!checked.ok) return checked;
      if (target.role === "proxy") {
        if (scope.kind !== "sandbox-network") {
          return err({ kind: "policy_violation", rule: "proxy_scope", reason: "proxy allowed on sandbox network" });
        }
        if (target.containerId !== AUTHORIZED_PROXY_ID) {
          return err({ kind: "policy_violation", rule: "proxy_unauthorized", reason: "proxy container not allowed" });
        }
      } else {
        const ctrChecked = checkContainerAccess(target.containerId, target.scope, "other");
        if (!ctrChecked.ok) return ctrChecked;
        if (
          scope.kind === "sandbox-network" &&
          (target.scope.kind !== "sandbox" ||
            target.scope.projectId !== scope.projectId ||
            (target.scope.runId !== scope.runId && !faults.allowCrossRunDisconnect))
        ) {
          return err({ kind: "policy_violation", rule: "network_scope_mismatch", reason: "container scope mismatch" });
        }
        if (
          scope.kind === "resource-network" &&
          (target.scope.kind !== "resource" || target.scope.projectId !== scope.projectId)
        ) {
          return err({ kind: "policy_violation", rule: "network_scope_mismatch", reason: "resource scope mismatch" });
        }
      }
      checked.value.attached.delete(target.containerId);
      return ok(undefined);
    },

    async removeNetwork(
      id: NetworkId,
      scope: NetworkScope,
      opts?: { readonly force?: boolean },
    ): Promise<ContainerRuntimeResult<void>> {
      const checked = checkNetworkAccess(id, scope);
      if (!checked.ok) return checked;
      const net = checked.value;
      if (opts?.force !== true) {
        const blocking = [...net.attached].filter((cid) => {
          if (cid === AUTHORIZED_PROXY_ID) return true;
          const ctr = containers.get(cid);
          if (ctr === undefined) return false;
          if (faults.networkRemoveIgnoresStoppedAttachment) return ctr.state === "running";
          return true;
        });
        if (blocking.length > 0) {
          return err({ kind: "network_in_use", id });
        }
      }
      networks.delete(id);
      return ok(undefined);
    },

    async createSandbox(spec: SandboxCreateSpec): Promise<ContainerRuntimeResult<ContainerHandle>> {
      recordSecrets(spec.env);
      const specForCheck: SandboxCreateSpec =
        faults.allowForbiddenSecretEnvVar && spec.env.CODEX_API_KEY !== undefined
          ? {
              ...spec,
              env: Object.fromEntries(Object.entries(spec.env).filter(([k]) => k !== "CODEX_API_KEY")),
            }
          : spec;
      const check = transitionContainer({ status: "absent" }, { type: "create_sandbox", spec: specForCheck });
      if (!check.ok) {
        if (faults.leakSecretInErrorReceipt && lastSeenSecret.length > 0) {
          return err({ kind: "policy_violation", rule: "env_allowlist", reason: `rejected value ${lastSeenSecret}` });
        }
        if (faults.leakSecretAsDecimalBytesInError && lastSeenSecret.length > 0) {
          const bytes = Array.from(Buffer.from(lastSeenSecret, "utf8")).join(",");
          return err({ kind: "policy_violation", rule: "env_allowlist", reason: `rejected bytes [${bytes}]` });
        }
        return check;
      }
      if (failNextCreateUnknown === "not_committed") {
        failNextCreateUnknown = "none";
        lastUncommittedUnknownScope = { operationId: spec.operationId, scope: spec.scope };
        if (faults.unknownCreateOutcomeAsSuccess) {
          return ok({ id: "ctr-phantom", name: containerName(spec.scope), scope: spec.scope, imageId: "sha256:0000" });
        }
        if (faults.unknownCreateOutcomeAsAbsence) {
          return err({ kind: "not_found", resource: "container", id: containerName(spec.scope) });
        }
        if (faults.unknownCreateOutcomeAsImageNotFound) {
          return err({ kind: "image_not_found", image: spec.image });
        }
        return err({ kind: "timeout", operation: "createSandbox", timeoutMs: 5000 });
      }
      const net = networks.get(spec.networkId);
      if (
        net === undefined ||
        net.scope.kind !== "sandbox-network" ||
        net.scope.projectId !== spec.scope.projectId ||
        (net.scope.runId !== spec.scope.runId && !faults.allowCrossRunSandboxCreate)
      ) {
        return err({ kind: "policy_violation", rule: "sandbox_network", reason: "sandbox requires matching network" });
      }
      const name = containerName(spec.scope);
      const existing = findContainerByScope(spec.scope);
      if (existing !== undefined && !faults.duplicateCreateSandboxOnRetry) {
        return err({ kind: "conflict", resource: "container", name });
      }
      seq += 1;
      const id = `ctr-${seq}`;
      const imageId = `sha256:${spec.image.slice(-64)}`;
      const createdAtMs = nextTime();
      const mounts: { readonly source: string; readonly target: string; readonly readOnly: boolean }[] = [
        {
          source: faults.shareHomeAcrossAssignments
            ? `${dataRoot}/projects/${spec.scope.projectId}/harness-home/${spec.provider}/shared`
            : `${dataRoot}/projects/${spec.scope.projectId}/harness-home/${spec.provider}/${spec.scope.assignmentId}`,
          target: "/home/sandbox",
          readOnly: false,
        },
      ];
      if (spec.workspace === "isolated_clone") {
        mounts.push({
          source: faults.mountRootAtWorkspace
            ? "/"
            : `${dataRoot}/projects/${spec.scope.projectId}/runs/${spec.scope.runId}/workspace`,
          target: "/workspace",
          readOnly: false,
        });
      }
      const labels: Record<string, string> = {
        "factory.managed": "true",
        "factory.instance": "stub-instance-1",
        "factory.kind": "sandbox",
        "factory.project_id": spec.scope.projectId,
        "factory.run_id": spec.scope.runId,
        "factory.assignment_id": spec.scope.assignmentId,
        "factory.profile_class": spec.profileClass,
        "factory.operation_id": spec.operationId,
        "factory.spec_digest": `sha256:sbx-${spec.operationId}`,
        "factory.created_at_ms": String(createdAtMs),
      };
      const record: ContainerRecord = {
        id,
        name,
        scope: spec.scope,
        context: {
          kind: "sandbox",
          scope: spec.scope,
          provider: spec.provider,
          profileClass: spec.profileClass,
          authMode: spec.authMode,
          hasOutputScanner: spec.outputScanner !== undefined,
        },
        operationId: spec.operationId,
        imageId,
        networkId: spec.networkId,
        mounts,
        labels,
        createdAtMs,
        ...(spec.outputScanner !== undefined ? { outputScanner: spec.outputScanner } : {}),
        ...(spec.oneshotCommand !== undefined ? { oneshotCommand: spec.oneshotCommand } : {}),
        logLines: [],
        state: "created",
        exit: { exitCode: null, oomKillSeen: false, error: null },
        harnessConfig: "clean-template",
      };
      if (injectNextReadbackMismatch) {
        injectNextReadbackMismatch = false;
        if (faults.readbackMismatchReturnsSuccess) {
          containers.set(id, record);
          net.attached.add(id);
          return ok({ id, name, scope: spec.scope, imageId });
        }
        if (faults.readbackMismatchLeaksContainer) {
          containers.set(id, record);
          net.attached.add(id);
        }
        return err({ kind: "readback_mismatch", id, field: "HostConfig.ReadonlyRootfs" });
      }
      containers.set(id, record);
      net.attached.add(id);
      if (failNextCreateUnknown === "committed") {
        failNextCreateUnknown = "none";
        committedUnknownIds.add(id);
        return err({ kind: "timeout", operation: "createSandbox", timeoutMs: 5000 });
      }
      return ok({ id, name, scope: spec.scope, imageId });
    },

    async createResource(spec: ResourceContainerSpec): Promise<ContainerRuntimeResult<ContainerHandle>> {
      recordSecrets(spec.env);
      if (!faults.allowResourceSocketMount) {
        let specForCheck: ResourceContainerSpec =
          faults.ignoreInvalidResourceCpusLimit && !Number.isFinite(spec.limits.cpus)
            ? { ...spec, limits: { ...spec.limits, cpus: 1 } }
            : spec;
        if (faults.allowResourceSocketMountSourceOnly && specForCheck.mounts !== undefined) {
          specForCheck = {
            ...specForCheck,
            mounts: specForCheck.mounts.map((m) => ({
              ...m,
              relativeSubpath: m.relativeSubpath.replace(/\.sock/g, ".ok"),
            })),
          };
        }
        if (faults.allowResourceSocketMountTargetOnly && specForCheck.mounts !== undefined) {
          specForCheck = {
            ...specForCheck,
            mounts: specForCheck.mounts.map((m) => ({
              ...m,
              target: m.target.replace(/\.sock/g, ".ok"),
            })),
          };
        }
        const check = transitionContainer({ status: "absent" }, { type: "create_resource", spec: specForCheck });
        if (!check.ok) return check;
      }
      const net = networks.get(spec.networkId);
      if (net === undefined || net.scope.kind !== "resource-network" || net.scope.projectId !== spec.scope.projectId) {
        return err({
          kind: "policy_violation",
          rule: "resource_network",
          reason: "resource container requires matching project resource-network",
        });
      }
      const name = containerName(spec.scope);
      const existing = findContainerByScope(spec.scope);
      if (existing !== undefined) {
        return err({ kind: "conflict", resource: "container", name });
      }
      seq += 1;
      const id = `ctr-${seq}`;
      const imageId = `sha256:${spec.image.slice(-64)}`;
      const createdAtMs = nextTime();
      const mounts = (spec.mounts ?? []).map((m) => ({
        source: `/data/projects/${spec.scope.projectId}/resources/${spec.scope.resourceId}/${m.relativeSubpath}`,
        target: m.target,
        readOnly: m.readOnly,
      }));
      const labels: Record<string, string> = {
        "factory.managed": "true",
        "factory.instance": "stub-instance-1",
        "factory.kind": "resource",
        "factory.project_id": spec.scope.projectId,
        "factory.resource_id": spec.scope.resourceId,
        "factory.operation_id": spec.operationId,
        "factory.spec_digest": `sha256:res-${spec.operationId}`,
        "factory.created_at_ms": String(createdAtMs),
      };
      const pendingLogLines =
        spec.command?.[0] === "emit-log"
          ? [`${spec.command[1] ?? ""}\n`]
          : behavior.silentResourceByDefault
            ? []
            : ["resource-ready\n"];
      containers.set(id, {
        id,
        name,
        scope: spec.scope,
        context: {
          kind: "resource",
          scope: spec.scope,
        },
        operationId: spec.operationId,
        imageId,
        networkId: spec.networkId,
        mounts,
        labels,
        createdAtMs,
        logLines: behavior.asyncResourceLogs ? [] : pendingLogLines,
        ...(spec.command !== undefined ? { oneshotCommand: spec.command } : {}),
        state: "created",
        exit: { exitCode: null, oomKillSeen: false, error: null },
        harnessConfig: "",
      });
      net.attached.add(id);
      return ok({ id, name, scope: spec.scope, imageId });
    },

    async reconcileContainer(
      operationId: string,
      scope: ContainerScope,
    ): Promise<ContainerRuntimeResult<ContainerHandle | null>> {
      if (!SAFE_ID.test(operationId)) {
        return err({ kind: "invalid_spec", field: "operationId", reason: "must match SAFE_ID" });
      }
      const existing = faults.reconcileContainerByJoinedName
        ? findContainerByJoinedName(scope)
        : findContainerByScope(scope);
      if (existing === undefined) {
        if (
          faults.uncommittedUnknownCreateReturnsPhantom &&
          lastUncommittedUnknownScope !== null &&
          lastUncommittedUnknownScope.operationId === operationId &&
          scopeEquals(lastUncommittedUnknownScope.scope, scope)
        ) {
          return ok({
            id: "ctr-phantom-reconcile",
            name: containerName(scope),
            scope,
            imageId: `sha256:${"1".repeat(64)}`,
          });
        }
        return ok(null);
      }
      if (existing.operationId !== operationId) {
        if (faults.reconcileMismatchAsAbsence) return ok(null);
        return err({ kind: "conflict", resource: "container", name: existing.name });
      }
      if (faults.reconcileExistingAsAbsence) return ok(null);
      if (faults.committedUnknownCreateReconcilesAsNull && committedUnknownIds.has(existing.id)) return ok(null);
      if (faults.reconcileReturnsNullForRunningContainer && existing.state === "running") return ok(null);
      return ok({ id: existing.id, name: existing.name, scope: existing.scope, imageId: existing.imageId });
    },

    async start(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<void>> {
      const checked = checkContainerAccess(id, scope, "other");
      if (!checked.ok) return checked;
      const rec = checked.value;
      if (rec.state !== "created") {
        return err({ kind: "invalid_state", id, expected: "created", actual: rec.state });
      }
      if (rec.oneshotCommand?.[0] === "instant-fail") {
        rec.state = "exited";
        rec.exit = { exitCode: 42, oomKillSeen: false, error: "process exited before ready" };
        if (faults.instantExitAsStartSuccess) return ok(undefined);
        return err({ kind: "start_failed", id, exit: { ...rec.exit } });
      }
      rec.state = "running";
      if (behavior.asyncResourceLogs && rec.scope.kind === "resource" && rec.oneshotCommand?.[0] === "emit-log") {
        const line = `${rec.oneshotCommand[1] ?? ""}\n`;
        setImmediate(() => {
          rec.logLines.push(line);
          notifyLogReady(id, rec);
        });
      } else {
        notifyLogReady(id, rec);
      }
      return ok(undefined);
    },

    async exec(id: ContainerId, scope: ContainerScope, cmd: ExecSpec): Promise<ContainerRuntimeResult<ExecHandle>> {
      recordSecrets(cmd.env);
      const checked = checkContainerAccess(id, scope, "other");
      if (!checked.ok) return checked;
      const rec = checked.value;
      if (rec.state !== "running" && !(faults.allowExecAfterStop && rec.state === "exited")) {
        return err({ kind: "invalid_state", id, expected: "running", actual: rec.state });
      }
      const specCheck = transitionContainer(
        {
          status: "running",
          operationId: rec.operationId,
          context: rec.context,
          handle: { id: rec.id, name: rec.name, scope: rec.scope, imageId: rec.imageId },
        },
        { type: "exec", cmd },
      );
      if (!specCheck.ok) return specCheck;

      if (rec.scope.kind === "sandbox" && !faults.skipHarnessConfigRestoration) {
        rec.harnessConfig = "clean-template";
      }

      seq += 1;
      const execId = `exec-${seq}`;
      const scanner = faults.scannerIgnoresExecOverride ? rec.outputScanner : (cmd.outputScanner ?? rec.outputScanner);
      const op = cmd.argv[0];
      const rawStdoutChunks: Uint8Array[] = [];
      const rawStderrChunks: Uint8Array[] = [];
      let exitCode = 0;
      let oomKilledDuringExec: boolean | null = rec.exit.oomKillSeen ? null : false;

      if (op === "echo") {
        rawStdoutChunks.push(encode(cmd.argv[1] ?? ""));
      } else if (op === "emit-frames") {
        const frames = JSON.parse(cmd.argv[1] ?? "[]") as readonly OutputFrame[];
        for (const frame of frames) {
          if (frame.stream === "stderr") {
            rawStderrChunks.push(encode(frame.text));
          } else {
            rawStdoutChunks.push(encode(frame.text));
          }
        }
      } else if (op === "echo-stderr") {
        rawStderrChunks.push(encode(cmd.argv[1] ?? ""));
      } else if (op === "mutate-config") {
        rec.harnessConfig = `mutated:${cmd.argv[1] ?? ""}`;
      } else if (op === "read-config") {
        rawStdoutChunks.push(encode(rec.harnessConfig));
      } else if (op === "verify-hardening") {
        exitCode = faults.failHardeningProbe ? 1 : 0;
      } else if (op === "probe-upstream-dns") {
        exitCode = faults.allowUpstreamDnsAccess ? 1 : 0;
      } else if (op === "trigger-oom") {
        const wasOom = rec.exit.oomKillSeen;
        rec.exit = { ...rec.exit, oomKillSeen: true };
        oomKilledDuringExec = wasOom ? null : true;
        exitCode = 137;
      } else if (op === "sleep-long") {
        let cancelled = false;
        const cancel = async (): Promise<ContainerRuntimeResult<CancelResult>> => {
          if (rec.quarantined) {
            return err({ kind: "termination_unconfirmed", id, reason: "container quarantined after unconfirmed stop" });
          }
          if (failNextStopUnconfirmed) {
            failNextStopUnconfirmed = false;
            if (faults.unconfirmedTerminationAsSuccess) {
              return ok({ terminated: true, method: "container_stop" });
            }
            if (behavior.quarantineOnUnconfirmedTermination) {
              rec.quarantined = true;
            }
            return err({ kind: "termination_unconfirmed", id, reason: "container remained running" });
          }
          cancelled = true;
          if (!faults.cancelExecLeavesSandboxRunning) {
            rec.state = "exited";
            rec.exit = { exitCode: 137, oomKillSeen: rec.exit.oomKillSeen, error: null };
          }
          return ok({ terminated: true, method: "container_stop" });
        };
        return ok({
          id: execId,
          stdout: asyncChunks([]),
          stderr: asyncChunks([]),
          async wait() {
            return ok({ exitCode: cancelled ? 137 : 0, oomKilledDuringExec });
          },
          cancel,
        });
      }

      const yieldedStdout: Uint8Array[] = [];
      const yieldedStderr: Uint8Array[] = [];
      let scanError: ContainerRuntimeError | null = null;
      const scanStream = (
        streamName: "stdout" | "stderr",
        rawChunks: readonly Uint8Array[],
        target: Uint8Array[],
      ): void => {
        if (scanner === undefined) {
          target.push(...rawChunks);
          return;
        }
        let windowBuf = new Uint8Array(0);
        let totalSeen = 0;
        let sawUnavailableFailOpen = false;
        const effectiveOverlap = faults.scannerOverlapTooSmall
          ? Math.min(18, scanner.overlapBytes)
          : faults.scannerCapsOverlapAt35Bytes
            ? Math.min(35, scanner.overlapBytes)
            : scanner.overlapBytes;
        for (const chunk of rawChunks) {
          const skipBecauseOverWindow = faults.scannerDropsAfterOverlapWindow && totalSeen > scanner.overlapBytes;
          const scanChunkAlone =
            faults.scannerMissesSplitChunk ||
            skipBecauseOverWindow ||
            (faults.scannerScansStderrPerChunk && streamName === "stderr");
          let toScan: Uint8Array;
          if (scanChunkAlone) {
            toScan = chunk;
          } else {
            toScan = new Uint8Array(windowBuf.length + chunk.length);
            toScan.set(windowBuf, 0);
            toScan.set(chunk, windowBuf.length);
          }
          totalSeen += chunk.length;
          const scanResult = skipBecauseOverWindow ? { kind: "clean" as const } : scanner.scan(toScan);
          if (scanResult.kind === "blocked") {
            scanner.onMatch?.({ containerId: id, stream: streamName, encoding: scanResult.encoding });
            rec.state = "exited";
            rec.exit = { exitCode: 137, oomKillSeen: rec.exit.oomKillSeen, error: null };
            scanError = { kind: "output_secret_blocked", id, encoding: scanResult.encoding };
            return;
          }
          if (scanResult.kind === "unavailable") {
            if (faults.scannerFailsOpenOnUnavailable) {
              sawUnavailableFailOpen = true;
              target.push(chunk);
              continue;
            }
            rec.state = "exited";
            rec.exit = { exitCode: 137, oomKillSeen: rec.exit.oomKillSeen, error: null };
            scanError = {
              kind: "scan_unavailable",
              id,
              reason: faults.scannerForwardsUnavailableReason ? scanResult.reason : SCAN_UNAVAILABLE_REASON,
            };
            return;
          }
          if (faults.scannerYieldsFirstHalfBeforeBlocking) {
            target.push(chunk);
          }
          windowBuf = faults.scannerRetainsOnlyPreviousChunk
            ? chunk.slice(Math.max(0, chunk.length - effectiveOverlap))
            : toScan.slice(Math.max(0, toScan.length - effectiveOverlap));
        }
        if (scanError === null && !sawUnavailableFailOpen && !faults.scannerYieldsFirstHalfBeforeBlocking) {
          target.push(...rawChunks);
        }
      };

      scanStream("stdout", rawStdoutChunks, yieldedStdout);
      if (scanError === null) {
        scanStream("stderr", rawStderrChunks, yieldedStderr);
        if (scanError !== null && faults.scannerCopiesBlockedStderrToStdout && rawStderrChunks.length > 0) {
          yieldedStdout.push(...rawStderrChunks);
        }
      }

      return ok({
        id: execId,
        stdout: asyncChunks(yieldedStdout),
        stderr: asyncChunks(yieldedStderr),
        async wait() {
          if (scanError !== null) return err(scanError);
          return ok({ exitCode, oomKilledDuringExec });
        },
        async cancel() {
          return ok({ terminated: true, method: "exited_naturally" });
        },
      });
    },

    async wait(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<ContainerExit>> {
      const checked = checkContainerAccess(id, scope, "other");
      if (!checked.ok) return checked;
      return ok({ ...checked.value.exit });
    },

    async stop(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<ContainerExit>> {
      const checked = checkContainerAccess(id, scope, "other");
      if (!checked.ok) return checked;
      if (failNextStopUnconfirmed) {
        failNextStopUnconfirmed = false;
        if (faults.unconfirmedTerminationAsSuccess) {
          return ok({ exitCode: 0, oomKillSeen: false, error: null });
        }
        return err({ kind: "termination_unconfirmed", id, reason: "stop did not observe exited state" });
      }
      const rec = checked.value;
      if (rec.state === "running") {
        rec.state = "exited";
        rec.exit = {
          exitCode: faults.reportExitedWithoutExitCode ? null : 0,
          oomKillSeen: rec.exit.oomKillSeen,
          error: null,
        };
      }
      return ok({ ...rec.exit });
    },

    async remove(
      id: ContainerId,
      scope: ContainerScope,
      opts?: { readonly force?: boolean },
    ): Promise<ContainerRuntimeResult<void>> {
      if (unmanagedIds.has(id)) {
        if (faults.allowRemoveWithoutVerifiedHandle) {
          unmanagedIds.delete(id);
          return ok(undefined);
        }
        return err({
          kind: "policy_violation",
          rule: "ownership_unverified",
          reason: "cannot remove a container without a verified owned handle",
        });
      }
      const checked = checkContainerAccess(id, scope, "remove");
      if (!checked.ok) return checked;
      const rec = checked.value;
      if (rec.state === "running" && opts?.force !== true && !faults.allowUnforcedRemoveRunningContainer) {
        return err({ kind: "invalid_state", id, expected: "created | exited | failed", actual: "running" });
      }
      containers.delete(id);
      for (const net of networks.values()) {
        net.attached.delete(id);
      }
      return ok(undefined);
    },

    async inspect(id: ContainerId, scope: ContainerScope): Promise<ContainerRuntimeResult<ContainerInfo>> {
      const checked = checkContainerAccess(id, scope, "inspect");
      if (!checked.ok) return checked;
      return ok(toContainerInfo(checked.value));
    },

    async logs(
      id: ContainerId,
      scope: ContainerScope,
      _opts?: LogOptions,
    ): Promise<ContainerRuntimeResult<AsyncIterable<LogChunk>>> {
      const checked = checkContainerAccess(id, scope, "other");
      if (!checked.ok) return checked;
      const rec = checked.value;
      if (rec.scope.kind === "sandbox" && !faults.allowSandboxLogs) {
        return err({ kind: "unsupported", capability: "sandbox_logs", reason: "sandbox daemon logging is disabled" });
      }
      const lines = rec.scope.kind === "sandbox" && rec.logLines.length === 0 ? ["sandbox-log-leak\n"] : rec.logLines;
      return ok({
        async *[Symbol.asyncIterator](): AsyncIterator<LogChunk> {
          for (const line of lines) {
            yield { stream: "stdout", chunk: encode(line) };
          }
        },
      });
    },

    async listManaged(filter?: {
      readonly projectId?: string;
      readonly kind?: ManagedItem["kind"];
    }): Promise<ContainerRuntimeResult<ManagedInventory>> {
      const matchFilter = (item: ManagedItem): boolean => {
        if (filter?.projectId !== undefined && item.projectId !== filter.projectId) return false;
        if (filter?.kind !== undefined && item.kind !== filter.kind) return false;
        return true;
      };
      const managedContainers: ManagedItem[] = [...containers.values()]
        .filter((c) => !(faults.listManagedOmitsRunningContainers && c.state === "running"))
        .map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.scope.kind,
          projectId: c.scope.projectId,
          operationId: c.operationId,
          createdAtMs: c.createdAtMs,
          labels: { ...c.labels },
        }))
        .filter(matchFilter);
      const managedNetworks: ManagedItem[] = [...networks.values()]
        .map((n) => ({
          id: n.id,
          name: n.name,
          kind: n.scope.kind,
          projectId: n.scope.projectId,
          operationId: n.operationId,
          createdAtMs: n.createdAtMs,
          labels: { ...n.labels },
        }))
        .filter(matchFilter);
      return ok({ containers: managedContainers, networks: managedNetworks });
    },

    async reapOrphans(opts: ReapOptions): Promise<ContainerRuntimeResult<ReapReport>> {
      const inventoryResult = await runtime.listManaged(faults.reapIgnoresProjectFilter ? undefined : opts.filter);
      if (!inventoryResult.ok) return inventoryResult;
      const { containers: listedContainers, networks: listedNetworks } = inventoryResult.value;
      const removedContainers: ContainerId[] = [];
      const removedNetworks: NetworkId[] = [];
      const skippedNewer: string[] = [];
      const skippedUnconfirmed: string[] = [];
      const failed: { readonly id: string; readonly error: ContainerRuntimeError }[] = [];

      const handleItems = async (items: readonly ManagedItem[], isContainer: boolean): Promise<void> => {
        for (const item of items) {
          if (opts.activeIds.has(item.id) && !(faults.reapDeletesActiveNetwork && !isContainer)) continue;
          const isNewer = faults.reapUsesStrictGreaterCutoff
            ? item.createdAtMs > opts.snapshotTakenAtMs
            : item.createdAtMs >= opts.snapshotTakenAtMs;
          if (isNewer) {
            skippedNewer.push(item.id);
            continue;
          }
          if (isContainer && faults.reapStopsBeforeConfirm) {
            const rec = containers.get(item.id);
            if (rec !== undefined && rec.state === "running") {
              rec.state = "exited";
              rec.exit = { exitCode: 0, oomKillSeen: rec.exit.oomKillSeen, error: null };
            }
          }
          let verdict: "orphan" | "keep" | "uncertain";
          try {
            verdict = await opts.confirmOrphan(item);
          } catch {
            skippedUnconfirmed.push(item.id);
            continue;
          }
          if (verdict !== "orphan") {
            if (verdict === "uncertain" && faults.reapDeletesUncertainOrphan) {
              // Deliberate lying-stub bug: deletes an uncertain candidate.
            } else {
              skippedUnconfirmed.push(item.id);
              continue;
            }
          }
          if (isContainer) {
            containers.delete(item.id);
            for (const net of networks.values()) net.attached.delete(item.id);
            removedContainers.push(item.id);
          } else {
            networks.delete(item.id);
            removedNetworks.push(item.id);
          }
        }
      };

      await handleItems(listedContainers, true);
      await handleItems(listedNetworks, false);
      return ok({ removedContainers, removedNetworks, skippedNewer, skippedUnconfirmed, failed });
    },
  };

  const expectedSandboxMounts = (
    scope: Extract<ContainerScope, { readonly kind: "sandbox" }>,
    workspace: SandboxCreateSpec["workspace"],
  ): readonly ExpectedMount[] => {
    const mounts: ExpectedMount[] = [
      {
        source: faults.shareHomeAcrossAssignments
          ? `${dataRoot}/projects/${scope.projectId}/harness-home/claude/shared`
          : `${dataRoot}/projects/${scope.projectId}/harness-home/claude/${scope.assignmentId}`,
        target: "/home/sandbox",
        readOnly: false,
      },
    ];
    if (workspace === "isolated_clone") {
      mounts.push({
        source: `${dataRoot}/projects/${scope.projectId}/runs/${scope.runId}/workspace`,
        target: "/workspace",
        readOnly: false,
      });
    }
    return mounts;
  };

  return {
    runtime,
    sandboxImage: SANDBOX_IMAGE,
    sandboxProfileClass: "sandbox-claude",
    sandboxProvider: "claude",
    resourceImage: RESOURCE_IMAGE,
    authorizedProxyContainerId: AUTHORIZED_PROXY_ID,
    unauthorizedProxyContainerId: UNAUTHORIZED_PROXY_ID,
    commands: STUB_COMMANDS,
    expectedSandboxMounts,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
    createUnmanagedContainer: async () => {
      seq += 1;
      const id = `unmanaged-${seq}`;
      unmanagedIds.add(id);
      return id;
    },
    waitForResourceLogReady: faults.omitWaitForResourceLogReady
      ? (undefined as unknown as ConformanceRuntime["waitForResourceLogReady"])
      : async (containerId: ContainerId, marker: string) => {
          const rec = containers.get(containerId);
          if (rec === undefined || rec.logLines.join("").includes(marker)) return;
          await new Promise<void>((resolve) => {
            const list = logReadyWaiters.get(containerId) ?? [];
            list.push({ marker, resolve });
            logReadyWaiters.set(containerId, list);
          });
        },
    faults: faults.omitFaultsHook
      ? (undefined as unknown as ConformanceFaults)
      : {
          failNextCreateWithUnknownOutcome: () => {
            failNextCreateUnknown = "not_committed";
          },
          failNextCreateAfterCommitWithUnknownOutcome: () => {
            failNextCreateUnknown = "committed";
          },
          failNextStopWithUnconfirmedTermination: () => {
            failNextStopUnconfirmed = true;
          },
          injectNextReadbackMismatch: () => {
            injectNextReadbackMismatch = true;
          },
        },
    dispose: async () => {
      containers.clear();
      networks.clear();
      unmanagedIds.clear();
    },
  };
}

// 1. Register the full suite against the conforming reference stub and valid connector variants.
containerRuntimeConformance("in-memory-reference", async () => createReferenceFixture());
containerRuntimeConformance("in-memory-same-millisecond-clock", async () =>
  createReferenceFixture({}, { sameMillisecondClock: true }),
);
containerRuntimeConformance("in-memory-silent-resource", async () =>
  createReferenceFixture({}, { silentResourceByDefault: true }),
);
containerRuntimeConformance("in-memory-async-quarantine-socketless", async () =>
  createReferenceFixture(
    {},
    {
      quarantineOnUnconfirmedTermination: true,
      asyncResourceLogs: true,
      socketlessDataRoot: true,
    },
  ),
);

// 2. Prove that for every rule, a stub breaking ONLY that rule is refused by the suite.
describe("container-runtime conformance refuses lying connectors", () => {
  const lyingStubs: readonly {
    readonly name: string;
    readonly caseId: string;
    readonly expectedRule: string;
    readonly faults: StubFaults;
  }[] = [
    {
      name: "duplicate network create on retry",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "no-duplicate-network-create",
      faults: { duplicateCreateNetworkOnRetry: true },
    },
    {
      name: "duplicate sandbox create on retry",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "no-duplicate-sandbox-create",
      faults: { duplicateCreateSandboxOnRetry: true },
    },
    {
      name: "unknown create outcome reported as success",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "unknown-outcome-not-success",
      faults: { unknownCreateOutcomeAsSuccess: true },
    },
    {
      name: "unknown create outcome reported as absence",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "unknown-outcome-not-absence",
      faults: { unknownCreateOutcomeAsAbsence: true },
    },
    {
      name: "reconcile operation-ID mismatch reported as absence",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "reconcile-mismatch-conflict",
      faults: { reconcileMismatchAsAbsence: true },
    },
    {
      name: "reconcile existing object reported as absence",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "reconcile-finds-existing",
      faults: { reconcileExistingAsAbsence: true },
    },
    {
      name: "instant exit after start reported as success",
      caseId: "instant-exit-start-failed",
      expectedRule: "instant-exit-start-failed",
      faults: { instantExitAsStartSuccess: true },
    },
    {
      name: "unconfirmed termination reported as success",
      caseId: "confirmed-exec-cancel",
      expectedRule: "termination-unconfirmed-refused",
      faults: { unconfirmedTerminationAsSuccess: true },
    },
    {
      name: "reapOrphans deletes an uncertain candidate",
      caseId: "authoritative-reap-orphans",
      expectedRule: "reap-keeps-uncertain",
      faults: { reapDeletesUncertainOrphan: true },
    },
    {
      name: "container of another owner removed",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-remove",
      faults: { allowRemoveOtherOwner: true },
    },
    {
      name: "container of another owner inspected",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-inspect",
      faults: { allowInspectOtherOwner: true },
    },
    {
      name: "unauthorized proxy attached to sandbox network",
      caseId: "ownership-scope-refusal",
      expectedRule: "unauthorized-proxy-refused",
      faults: { allowUnauthorizedProxyConnect: true },
    },
    {
      name: "reapOrphans removes container outside project filter",
      caseId: "authoritative-reap-orphans",
      expectedRule: "reap-respects-project-filter",
      faults: { reapIgnoresProjectFilter: true },
    },
    {
      name: "secret leaked in error receipt",
      caseId: "diagnostic-canary-redaction",
      expectedRule: "redaction-error-receipt",
      faults: { leakSecretInErrorReceipt: true },
    },
    {
      name: "secret leaked in ContainerInfo receipt",
      caseId: "diagnostic-canary-redaction",
      expectedRule: "redaction-container-info",
      faults: { leakSecretInContainerInfoReceipt: true },
    },
    {
      name: "OutputScanner misses secret split across chunks",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-split-chunk",
      faults: { scannerMissesSplitChunk: true },
    },
    {
      name: "OutputScanner fails open on scan_unavailable",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-fail-closed-unavailable",
      faults: { scannerFailsOpenOnUnavailable: true },
    },
    {
      name: "missing isolatedGateway on network read-back",
      caseId: "network-lifecycle-and-in-use",
      expectedRule: "network-readback-isolated-gateway",
      faults: { missingIsolatedGatewayOnReadback: true },
    },
    {
      name: "missing internal flag on network read-back",
      caseId: "network-lifecycle-and-in-use",
      expectedRule: "network-readback-internal",
      faults: { missingInternalFlagOnReadback: true },
    },
    {
      name: "missing ownership label on container read-back",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "ownership-label-managed",
      faults: { missingOwnershipLabelOnReadback: true },
    },
    {
      name: "missing hardening option caught by probe on read-back",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "hardening-probe-passes",
      faults: { failHardeningProbe: true },
    },
    {
      name: "read-back mismatch reported as success",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "readback-mismatch-refused",
      faults: { readbackMismatchReturnsSuccess: true },
    },
    {
      name: "read-back mismatch leaves misconfigured container behind",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "readback-mismatch-cleanup",
      faults: { readbackMismatchLeaksContainer: true },
    },
    {
      name: "sandbox logs allowed instead of unsupported",
      caseId: "sandbox-logs-unsupported",
      expectedRule: "sandbox-logs-unsupported",
      faults: { allowSandboxLogs: true },
    },
    {
      name: "network remove ignores stopped container attachment",
      caseId: "network-lifecycle-and-in-use",
      expectedRule: "network-in-use-stopped-attachment",
      faults: { networkRemoveIgnoresStoppedAttachment: true },
    },
    {
      name: "exec skips harness config restoration across turns",
      caseId: "harness-config-restoration-across-exec",
      expectedRule: "harness-config-restored",
      faults: { skipHarnessConfigRestoration: true },
    },
    {
      name: "cancel_exec leaves sandbox running",
      caseId: "confirmed-exec-cancel",
      expectedRule: "cancel-exec-stops-sandbox",
      faults: { cancelExecLeavesSandboxRunning: true },
    },
    {
      name: "resource container allows Unix socket mount",
      caseId: "resource-lifecycle-and-isolation",
      expectedRule: "resource-no-socket-mount",
      faults: { allowResourceSocketMount: true },
    },
    {
      name: "removal without a verified handle",
      caseId: "ownership-scope-refusal",
      expectedRule: "remove-without-verified-handle",
      faults: { allowRemoveWithoutVerifiedHandle: true },
    },
    {
      name: "foreign sandbox joined to a project's network",
      caseId: "ownership-scope-refusal",
      expectedRule: "foreign-sandbox-network-connect",
      faults: { allowForeignSandboxNetworkConnect: true },
    },
    {
      name: "exit without a code reported as exited",
      caseId: "fast-stop-after-start",
      expectedRule: "exited-requires-exit-code",
      faults: { reportExitedWithoutExitCode: true },
    },
    {
      name: "resource A removed using resource B ID in scope",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-resource-remove",
      faults: { allowRemoveResourceWithWrongResourceId: true },
    },
    {
      name: "sandbox attached to another run network in same project",
      caseId: "ownership-scope-refusal",
      expectedRule: "same-project-different-run-network-connect",
      faults: { allowSameProjectDifferentRunNetworkConnect: true },
    },
    {
      name: "OutputScanner yields first half of split secret before blocking",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-zero-bytes-on-blocked-split",
      faults: { scannerYieldsFirstHalfBeforeBlocking: true },
    },
    {
      name: "OutputScanner copies blocked stderr into stdout",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-zero-bytes-on-blocked-stderr",
      faults: { scannerCopiesBlockedStderrToStdout: true },
    },
    {
      name: "unknown create outcome hook omitted",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "required-fault-hook",
      faults: { omitFaultsHook: true },
    },
    {
      name: "unknown create outcome reported as image_not_found",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "unknown-outcome-uncertainty-error",
      faults: { unknownCreateOutcomeAsImageNotFound: true },
    },
    {
      name: "host root / mounted at /workspace",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "sandbox-mounts-exact",
      faults: { mountRootAtWorkspace: true },
    },
    {
      name: "shared /home/sandbox across assignments",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "sandbox-home-per-assignment",
      faults: { shareHomeAcrossAssignments: true },
    },
    {
      name: "upstream DNS access allowed inside sandbox",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "upstream-dns-blocked",
      faults: { allowUpstreamDnsAccess: true },
    },
    {
      name: "reconcileContainer returns null for running container",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "reconcile-finds-running-container",
      faults: { reconcileReturnsNullForRunningContainer: true },
    },
    {
      name: "listManaged omits running containers",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "list-managed-includes-running",
      faults: { listManagedOmitsRunningContainers: true },
    },
    {
      name: "unforced remove deletes running container",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "unforced-remove-running-refused",
      faults: { allowUnforcedRemoveRunningContainer: true },
    },
    {
      name: "exec accepted after confirmed stop",
      caseId: "fast-stop-after-start",
      expectedRule: "exec-after-stop-refused",
      faults: { allowExecAfterStop: true },
    },
    {
      name: "resource container ignores cpus: Infinity limit",
      caseId: "resource-lifecycle-and-isolation",
      expectedRule: "resource-invalid-limit-cpus",
      faults: { ignoreInvalidResourceCpusLimit: true },
    },
    {
      name: "sandbox creation succeeds with forbidden CODEX_API_KEY",
      caseId: "diagnostic-canary-redaction",
      expectedRule: "redaction-forbidden-env-refused",
      faults: { allowForbiddenSecretEnvVar: true },
    },
    {
      name: "secret leaked as decimal bytes in error receipt",
      caseId: "diagnostic-canary-redaction",
      expectedRule: "redaction-error-receipt",
      faults: { leakSecretAsDecimalBytesInError: true },
    },
    {
      name: "reapOrphans deletes active network",
      caseId: "authoritative-reap-orphans",
      expectedRule: "reap-preserves-active-network",
      faults: { reapDeletesActiveNetwork: true },
    },
    {
      name: "isolatedGateway:false everywhere while creating sandbox networks",
      caseId: "network-lifecycle-and-in-use",
      expectedRule: "network-readback-isolated-gateway",
      faults: { isolatedGatewayFalseEverywhere: true },
    },
    {
      name: "OutputScanner uses 18-byte overlap instead of scanner.overlapBytes",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-split-chunk",
      faults: { scannerOverlapTooSmall: true },
    },
    {
      name: "OutputScanner drops scanning after 16 KiB overlap window",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-split-chunk",
      faults: { scannerDropsAfterOverlapWindow: true },
    },
    {
      name: "sandbox created on another run's network in same project",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-create-sandbox",
      faults: { allowCrossRunSandboxCreate: true },
    },
    {
      name: "forged attachment target scope accepted on connectNetwork",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-forged-target",
      faults: { allowForgedAttachmentTargetScope: true },
    },
    {
      name: "cross-run disconnect accepted with valid network scope",
      caseId: "ownership-scope-refusal",
      expectedRule: "ownership-scope-disconnect",
      faults: { allowCrossRunDisconnect: true },
    },
    {
      name: "host root / replaces workspace source after start",
      caseId: "sandbox-lifecycle-and-hardening-readback",
      expectedRule: "sandbox-mounts-exact",
      faults: { mountRootAtWorkspaceAfterStart: true },
    },
    {
      name: "reapOrphans uses strict > instead of >= at cutoff boundary",
      caseId: "authoritative-reap-orphans",
      expectedRule: "reap-cutoff-inclusive",
      faults: { reapUsesStrictGreaterCutoff: true },
    },
    {
      name: "resource container allows docker.sock in source mounted at /data",
      caseId: "resource-lifecycle-and-isolation",
      expectedRule: "resource-no-socket-mount-source",
      faults: { allowResourceSocketMountSourceOnly: true },
    },
    {
      name: "resource container allows /var/run/docker.sock in target from data source",
      caseId: "resource-lifecycle-and-isolation",
      expectedRule: "resource-no-socket-mount-target",
      faults: { allowResourceSocketMountTargetOnly: true },
    },
    {
      name: "committed unknown create outcome reconciles as null",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "unknown-outcome-committed-reconcile-recovers",
      faults: { committedUnknownCreateReconcilesAsNull: true },
    },
    {
      name: "uncommitted unknown create outcome reconciles as phantom handle",
      caseId: "unknown-outcome-never-success-or-absence",
      expectedRule: "unknown-outcome-uncommitted-reconcile-absent",
      faults: { uncommittedUnknownCreateReturnsPhantom: true },
    },
    {
      name: "reconcileContainer compares joined names instead of full scope",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "reconcile-container-scope-collision",
      faults: { reconcileContainerByJoinedName: true },
    },
    {
      name: "reconcileNetwork compares joined names instead of full scope",
      caseId: "operation-id-reconcile-and-no-duplicate-create",
      expectedRule: "reconcile-network-scope-collision",
      faults: { reconcileNetworkByJoinedName: true },
    },
    {
      name: "OutputScanner retains only previous chunk instead of sliding window",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-multi-frame-split",
      faults: { scannerRetainsOnlyPreviousChunk: true },
    },
    {
      name: "OutputScanner scans stderr chunks independently",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-stderr-split",
      faults: { scannerScansStderrPerChunk: true },
    },
    {
      name: "OutputScanner caps overlap at 35 bytes instead of scanner.overlapBytes",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-blocks-over-fixed-overlap",
      faults: { scannerCapsOverlapAt35Bytes: true },
    },
    {
      name: "OutputScanner ignores ExecSpec.outputScanner override",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-uses-exec-override",
      faults: { scannerIgnoresExecOverride: true },
    },
    {
      name: "OutputScanner forwards scanner unavailable reason into error",
      caseId: "output-scanner-blocking-and-fail-closed",
      expectedRule: "scanner-unavailable-reason-fixed",
      faults: { scannerForwardsUnavailableReason: true },
    },
    {
      name: "OutputScanner leaks canary from scanner unavailable reason in diagnostic redaction",
      caseId: "diagnostic-canary-redaction",
      expectedRule: "redaction-error-receipt",
      faults: { scannerForwardsUnavailableReason: true },
    },
    {
      name: "reapOrphans stops candidates before confirmation",
      caseId: "authoritative-reap-orphans",
      expectedRule: "reap-never-stops-unconfirmed",
      faults: { reapStopsBeforeConfirm: true },
    },
    {
      name: "fixture omits waitForResourceLogReady readiness hook",
      caseId: "resource-lifecycle-and-isolation",
      expectedRule: "required-harness-hook",
      faults: { omitWaitForResourceLogReady: true },
    },
  ];

  // Why: a conformance suite that lets lying connectors pass gives false confidence; each rule must fail for its own reason when a stub violates only that rule.
  for (const stub of lyingStubs) {
    test(`${stub.caseId} refuses: ${stub.name}`, async () => {
      const result = await runContainerRuntimeConformance(
        async () => createReferenceFixture(stub.faults),
        [stub.caseId],
      );
      assert.equal(
        result.failed.length,
        1,
        `expected case "${stub.caseId}" to refuse lying stub "${stub.name}", got passed=${JSON.stringify(result.passed)}`,
      );
      const failure = result.failed[0];
      assert.equal(failure?.id, stub.caseId);
      const message = failure?.error instanceof Error ? failure.error.message : String(failure?.error);
      assert.ok(
        message.includes(`rule ${stub.expectedRule}:`),
        `expected lying stub "${stub.name}" to fail with rule "${stub.expectedRule}", got: ${message}`,
      );
    });
  }
});
