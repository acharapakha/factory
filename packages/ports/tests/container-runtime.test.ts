// Black-box tests of the container-runtime port's identifier grammar and pure lifecycle machines
// through its exported entry point.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type ConfirmedContainerExit,
  type ContainerEvent,
  type ContainerHandle,
  type ContainerRuntimeError,
  type ContainerRuntimeResult,
  type ContainerState,
  type ContainerStatus,
  type ImageClassPolicy,
  type NetworkAttachmentTarget,
  type NetworkEvent,
  type NetworkHandle,
  type NetworkSpec,
  type NetworkState,
  type NetworkStatus,
  type OutputScanner,
  type ResourceContainerSpec,
  SAFE_ID,
  type SandboxCreateSpec,
  transitionContainer,
  transitionNetwork,
} from "@acharapakha/factory-ports/container-runtime";

function succeeded<T>(result: ContainerRuntimeResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failed<T>(result: ContainerRuntimeResult<T>): ContainerRuntimeError {
  if (result.ok) assert.fail(`expected failure, got ${JSON.stringify(result.value)}`);
  return result.error;
}

function asRuntimeInput<T>(value: unknown): T {
  return value as T;
}

const SHA256_A = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SHA256_B = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

const absentNetwork: NetworkState = { status: "absent" };
const removedNetwork: NetworkState = { status: "removed" };

const sandboxNetworkSpec: NetworkSpec = {
  operationId: "op-net-1",
  scope: { kind: "sandbox-network", projectId: "proj-1", runId: "run-1" },
};

const sandboxNetworkHandle: NetworkHandle = {
  id: "net-1",
  name: "sandbox-run-run-1",
  scope: sandboxNetworkSpec.scope,
};

const resourceNetworkSpec: NetworkSpec = {
  operationId: "op-res-net-1",
  scope: { kind: "resource-network", projectId: "proj-a" },
};

const resourceNetworkHandle: NetworkHandle = {
  id: "net-res-a",
  name: "resource-proj-a",
  scope: resourceNetworkSpec.scope,
};

const managedSandboxTarget: NetworkAttachmentTarget = {
  role: "managed",
  containerId: "ctr-1",
  scope: { kind: "sandbox", projectId: "proj-1", runId: "run-1", assignmentId: "asgn-1" },
};

const proxyTarget: NetworkAttachmentTarget = {
  role: "proxy",
  containerId: "ctr-proxy",
};

const ioServerError: ContainerRuntimeError = { kind: "io", statusCode: 500, message: "engine error" };
const timeoutError: ContainerRuntimeError = { kind: "timeout", operation: "create", timeoutMs: 5000 };
const resetError: ContainerRuntimeError = { kind: "io", statusCode: null, message: "socket reset ECONNRESET" };
const conflictError: ContainerRuntimeError = { kind: "conflict", resource: "container", name: "sbx-1" };

const cleanScanner: OutputScanner = {
  overlapBytes: 16_384,
  scan: () => ({ kind: "clean" }),
};

const baseSandboxSpec: SandboxCreateSpec = {
  operationId: "op-sbx-1",
  scope: { kind: "sandbox", projectId: "proj-1", runId: "run-1", assignmentId: "asgn-1" },
  provider: "claude",
  profileClass: "sandbox-claude",
  image: `sandbox-claude@sha256:${SHA256_A}`,
  authMode: "native_isolated",
  workspace: "isolated_clone",
  networkId: "net-1",
  env: { FACTORY_GATEWAY_URL: "http://10.0.0.2:8080" },
};

const sandboxHandle: ContainerHandle = {
  id: "ctr-1",
  name: "sbx-run-1",
  scope: baseSandboxSpec.scope,
  imageId: `sha256:${SHA256_A}`,
};

const baseResourceSpec: ResourceContainerSpec = {
  operationId: "op-res-1",
  scope: { kind: "resource", projectId: "proj-1", resourceId: "postgres-1" },
  image: `postgres@sha256:${SHA256_A}`,
  networkId: "net-res-1",
  mounts: [{ relativeSubpath: "data/pg", target: "/var/lib/postgresql/data", readOnly: false }],
  loopbackPorts: [{ containerPort: 5432, hostPort: 15432 }],
  limits: { pids: 256, memoryBytes: 1024 * 1024 * 1024, cpus: 1, shmBytes: 64 * 1024 * 1024 },
};

const resourceHandle: ContainerHandle = {
  id: "ctr-res-1",
  name: "res-proj-1-postgres-1",
  scope: baseResourceSpec.scope,
  imageId: `sha256:${SHA256_A}`,
};

const absentContainer: ContainerState = { status: "absent" };
const removedContainer: ContainerState = { status: "removed" };

const normalExit: ConfirmedContainerExit = { exitCode: 0, oomKillSeen: false, error: null };
const killedExit: ConfirmedContainerExit = { exitCode: 137, oomKillSeen: true, error: null };

function createActiveSandboxNetwork(proxyContainerId?: string): NetworkState {
  const creating = succeeded(
    transitionNetwork(absentNetwork, {
      type: "create",
      spec: sandboxNetworkSpec,
      ...(proxyContainerId !== undefined ? { proxyContainerId } : {}),
    }),
  );
  return succeeded(transitionNetwork(creating, { type: "created", handle: sandboxNetworkHandle }));
}

function createRunningSandbox(spec: SandboxCreateSpec = baseSandboxSpec): ContainerState {
  const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec }));
  const handle: ContainerHandle = { ...sandboxHandle, scope: spec.scope };
  const created = succeeded(transitionContainer(creating, { type: "created", handle }));
  const starting = succeeded(transitionContainer(created, { type: "start" }));
  return succeeded(transitionContainer(starting, { type: "started" }));
}

function createRunningResource(spec: ResourceContainerSpec = baseResourceSpec): ContainerState {
  const creating = succeeded(transitionContainer(absentContainer, { type: "create_resource", spec }));
  const handle: ContainerHandle = { ...resourceHandle, scope: spec.scope };
  const created = succeeded(transitionContainer(creating, { type: "created", handle }));
  const starting = succeeded(transitionContainer(created, { type: "start" }));
  return succeeded(transitionContainer(starting, { type: "started" }));
}

describe("transitionNetwork", () => {
  // Why: callers track a network from creation through endpoint attachment and removal; each valid event must advance the state in order and keep active across valid attachments.
  test("advances absent -> creating -> active -> removing -> removed and preserves active on valid connect and disconnect", () => {
    const creating = succeeded(
      transitionNetwork(absentNetwork, {
        type: "create",
        spec: sandboxNetworkSpec,
        proxyContainerId: proxyTarget.containerId,
      }),
    );
    assert.equal(creating.status, "creating");

    const active = succeeded(transitionNetwork(creating, { type: "created", handle: sandboxNetworkHandle }));
    assert.equal(active.status, "active");

    assert.equal(
      succeeded(transitionNetwork(active, { type: "connect", target: managedSandboxTarget })).status,
      "active",
    );
    assert.equal(succeeded(transitionNetwork(active, { type: "connect", target: proxyTarget })).status, "active");
    assert.equal(
      succeeded(transitionNetwork(active, { type: "disconnect", target: managedSandboxTarget, force: false })).status,
      "active",
    );
    assert.equal(
      succeeded(transitionNetwork(active, { type: "disconnect", target: proxyTarget, force: true })).status,
      "active",
    );

    const removing = succeeded(transitionNetwork(active, { type: "remove", force: false }));
    assert.equal(removing.status, "removing");

    const removed = succeeded(transitionNetwork(removing, { type: "removed" }));
    assert.equal(removed.status, "removed");
  });

  // Why: a network must retain its scope and enforce full target ownership and configured sandbox proxy checks on both connect and disconnect.
  test("enforces network scope and configured proxy on connect and disconnect", () => {
    const resCreating = succeeded(transitionNetwork(absentNetwork, { type: "create", spec: resourceNetworkSpec }));
    const resActive = succeeded(transitionNetwork(resCreating, { type: "created", handle: resourceNetworkHandle }));

    const projASandbox: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-a-sbx",
      scope: { kind: "sandbox", projectId: "proj-a", runId: "run-a", assignmentId: "asgn-a" },
    };
    const projBSandbox: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-b-sbx",
      scope: { kind: "sandbox", projectId: "proj-b", runId: "run-b", assignmentId: "asgn-b" },
    };
    const projBResource: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-b-res",
      scope: { kind: "resource", projectId: "proj-b", resourceId: "db-b" },
    };
    const projAResource: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-a-res",
      scope: { kind: "resource", projectId: "proj-a", resourceId: "db-a" },
    };

    for (const forbidden of [projASandbox, projBSandbox, projBResource, proxyTarget]) {
      assert.equal(
        failed(transitionNetwork(resActive, { type: "connect", target: forbidden })).kind,
        "policy_violation",
      );
      assert.equal(
        failed(transitionNetwork(resActive, { type: "disconnect", target: forbidden, force: true })).kind,
        "policy_violation",
      );
    }
    assert.equal(succeeded(transitionNetwork(resActive, { type: "connect", target: projAResource })).status, "active");
    assert.equal(
      succeeded(transitionNetwork(resActive, { type: "disconnect", target: projAResource, force: false })).status,
      "active",
    );

    // Sandbox network without configured proxy rejects any proxy; with configured proxy rejects a different proxy ID or mismatched run.
    const sbxNoProxy = createActiveSandboxNetwork();
    assert.equal(
      failed(transitionNetwork(sbxNoProxy, { type: "connect", target: proxyTarget })).kind,
      "policy_violation",
    );

    const sbxWithProxy = createActiveSandboxNetwork("ctr-proxy");
    const wrongProxy: NetworkAttachmentTarget = { role: "proxy", containerId: "ctr-other-proxy" };
    const otherRunSandbox: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-other-run",
      scope: { kind: "sandbox", projectId: "proj-1", runId: "run-2", assignmentId: "asgn-1" },
    };
    assert.equal(
      failed(transitionNetwork(sbxWithProxy, { type: "connect", target: wrongProxy })).kind,
      "policy_violation",
    );
    assert.equal(
      failed(transitionNetwork(sbxWithProxy, { type: "disconnect", target: wrongProxy, force: false })).kind,
      "policy_violation",
    );
    assert.equal(
      failed(transitionNetwork(sbxWithProxy, { type: "connect", target: otherRunSandbox })).kind,
      "policy_violation",
    );
    assert.equal(
      failed(transitionNetwork(sbxWithProxy, { type: "disconnect", target: otherRunSandbox, force: false })).kind,
      "policy_violation",
    );

    // Configuring a proxy on a resource network is rejected at creation.
    assert.equal(
      failed(
        transitionNetwork(absentNetwork, {
          type: "create",
          spec: resourceNetworkSpec,
          proxyContainerId: "ctr-proxy",
        }),
      ).kind,
      "policy_violation",
    );
  });

  // Why: transport timeouts and resets must transition to uncertain (never failed), definitive errors must transition to failed, and contradictory flags must be refused.
  test("derives uncertain vs failed from error kind, refuses contradictory flags, and resolves uncertain via reconcile", () => {
    const creating = succeeded(transitionNetwork(absentNetwork, { type: "create", spec: sandboxNetworkSpec }));
    const active = succeeded(transitionNetwork(creating, { type: "created", handle: sandboxNetworkHandle }));
    const removing = succeeded(transitionNetwork(active, { type: "remove", force: false }));

    for (const inFlight of [creating, removing]) {
      assert.equal(succeeded(transitionNetwork(inFlight, { type: "fail", error: timeoutError })).status, "uncertain");
      assert.equal(
        succeeded(transitionNetwork(inFlight, { type: "fail", error: resetError, uncertain: true })).status,
        "uncertain",
      );
      assert.equal(succeeded(transitionNetwork(inFlight, { type: "fail", error: ioServerError })).status, "failed");
      assert.equal(
        succeeded(transitionNetwork(inFlight, { type: "fail", error: ioServerError, uncertain: false })).status,
        "failed",
      );
      assert.equal(
        failed(transitionNetwork(inFlight, { type: "fail", error: timeoutError, uncertain: false })).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(transitionNetwork(inFlight, { type: "fail", error: resetError, uncertain: false })).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(transitionNetwork(inFlight, { type: "fail", error: ioServerError, uncertain: true })).kind,
        "invalid_spec",
      );
    }

    const uncertain = succeeded(transitionNetwork(creating, { type: "fail", error: timeoutError }));
    assert.equal(succeeded(transitionNetwork(uncertain, { type: "reconcile", observed: "absent" })).status, "absent");
    assert.equal(succeeded(transitionNetwork(uncertain, { type: "reconcile", observed: "failed" })).status, "failed");
    assert.equal(
      succeeded(transitionNetwork(uncertain, { type: "reconcile", observed: "active", handle: sandboxNetworkHandle }))
        .status,
      "active",
    );
    assert.equal(
      failed(transitionNetwork(uncertain, { type: "reconcile", observed: "active", handle: resourceNetworkHandle }))
        .kind,
      "policy_violation",
    );
  });

  // Why: removing an absent or already-removed network reports not_found to cleanup callers, while every unlisted state/event pair fails closed as invalid_state.
  test("returns not_found when removing absent or removed, and invalid_state on unlisted transitions", () => {
    for (const gone of [absentNetwork, removedNetwork]) {
      const error = failed(transitionNetwork(gone, { type: "remove", force: true }));
      assert.equal(error.kind, "not_found");
      if (error.kind === "not_found") assert.equal(error.resource, "network");
    }

    const creating = succeeded(transitionNetwork(absentNetwork, { type: "create", spec: sandboxNetworkSpec }));
    const active = succeeded(transitionNetwork(creating, { type: "created", handle: sandboxNetworkHandle }));
    const removing = succeeded(transitionNetwork(active, { type: "remove", force: false }));
    const failedNet = succeeded(transitionNetwork(creating, { type: "fail", error: ioServerError, uncertain: false }));

    const unlisted: readonly (readonly [NetworkState, NetworkEvent])[] = [
      [absentNetwork, { type: "connect", target: proxyTarget }],
      [absentNetwork, { type: "created", handle: sandboxNetworkHandle }],
      [creating, { type: "remove", force: true }],
      [active, { type: "create", spec: sandboxNetworkSpec }],
      [active, { type: "reconcile", observed: "active", handle: sandboxNetworkHandle }],
      [removing, { type: "disconnect", target: proxyTarget, force: true }],
      [removedNetwork, { type: "create", spec: sandboxNetworkSpec }],
      [failedNet, { type: "connect", target: proxyTarget }],
      [failedNet, { type: "remove", force: false }],
    ];
    for (const [state, event] of unlisted) {
      const error = failed(transitionNetwork(state, event));
      assert.equal(error.kind, "invalid_state", `${state.status} + ${event.type}`);
      if (error.kind === "invalid_state") assert.equal(error.actual, state.status);
    }
  });

  // Why: network names and labels are built from unbranded strings; unsafe identifiers, empty target IDs and non-boolean force flags must fail closed with invalid_spec.
  test("rejects unsafe identifiers, empty IDs and malformed force values with invalid_spec", () => {
    const unsafeIds = ["", "../escape", "a/b", ".hidden", "-dash", `a\0b`, "x".repeat(129)];
    for (const bad of unsafeIds) {
      assert.equal(SAFE_ID.test(bad), false, bad);
      assert.equal(
        failed(
          transitionNetwork(absentNetwork, {
            type: "create",
            spec: { operationId: bad, scope: sandboxNetworkSpec.scope },
          }),
        ).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(
          transitionNetwork(absentNetwork, {
            type: "create",
            spec: { operationId: "op-1", scope: { kind: "resource-network", projectId: bad } },
          }),
        ).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(
          transitionNetwork(absentNetwork, {
            type: "create",
            spec: { operationId: "op-1", scope: { kind: "sandbox-network", projectId: "proj-1", runId: bad } },
          }),
        ).kind,
        "invalid_spec",
      );
    }

    const creating = succeeded(transitionNetwork(absentNetwork, { type: "create", spec: sandboxNetworkSpec }));
    const active = createActiveSandboxNetwork("ctr-proxy");
    assert.equal(
      failed(transitionNetwork(creating, { type: "created", handle: { ...sandboxNetworkHandle, id: "   " } })).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(transitionNetwork(active, { type: "connect", target: { role: "proxy", containerId: "" } })).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionNetwork(active, {
          type: "disconnect",
          target: {
            role: "managed",
            containerId: "ctr-1",
            scope: { kind: "resource", projectId: "proj-1", resourceId: "../bad" },
          },
          force: false,
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(transitionNetwork(active, asRuntimeInput<NetworkEvent>({ type: "remove", force: "false" }))).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionNetwork(
          active,
          asRuntimeInput<NetworkEvent>({ type: "disconnect", target: managedSandboxTarget, force: "false" }),
        ),
      ).kind,
      "invalid_spec",
    );
  });

  // Why: a failed network removal must never orphan an existing network; network_in_use restores active so callers can disconnect and retry, and failed/uncertain states with a handle retain ownership for retry and reconciliation.
  test("restores active on network_in_use and retains network handle across failed removal and reconciliation", () => {
    const active = createActiveSandboxNetwork("ctr-proxy");
    const removing = succeeded(transitionNetwork(active, { type: "remove", force: false }));

    // network_in_use leaves the network in place and restores active with its proxy intact.
    const restored = succeeded(
      transitionNetwork(removing, { type: "fail", error: { kind: "network_in_use", id: sandboxNetworkHandle.id } }),
    );
    assert.equal(restored.status, "active");
    assert.equal(
      succeeded(transitionNetwork(restored, { type: "disconnect", target: proxyTarget, force: false })).status,
      "active",
    );
    assert.equal(succeeded(transitionNetwork(restored, { type: "remove", force: false })).status, "removing");

    // Other definitive removal failures retain handle and allow retry removal and reconciliation.
    const failedOwned = succeeded(transitionNetwork(removing, { type: "fail", error: ioServerError }));
    assert.equal(failedOwned.status, "failed");
    if (failedOwned.status === "failed") {
      assert.deepEqual(failedOwned.handle, sandboxNetworkHandle);
    }
    assert.equal(succeeded(transitionNetwork(failedOwned, { type: "remove", force: true })).status, "removing");
    assert.equal(
      succeeded(transitionNetwork(failedOwned, { type: "reconcile", observed: "active", handle: sandboxNetworkHandle }))
        .status,
      "active",
    );
    assert.equal(
      succeeded(transitionNetwork(failedOwned, { type: "reconcile", observed: "absent" })).status,
      "removed",
    );

    // Removal timeout -> uncertain -> reconcile(failed) retains the verified handle for retry and reconciliation.
    const uncertainOwned = succeeded(transitionNetwork(removing, { type: "fail", error: timeoutError }));
    const reconciledFailed = succeeded(transitionNetwork(uncertainOwned, { type: "reconcile", observed: "failed" }));
    assert.equal(reconciledFailed.status, "failed");
    if (reconciledFailed.status === "failed") {
      assert.deepEqual(reconciledFailed.handle, sandboxNetworkHandle);
    }
    assert.equal(succeeded(transitionNetwork(reconciledFailed, { type: "remove", force: true })).status, "removing");
    assert.equal(
      succeeded(
        transitionNetwork(reconciledFailed, { type: "reconcile", observed: "active", handle: sandboxNetworkHandle }),
      ).status,
      "active",
    );
    assert.equal(
      succeeded(transitionNetwork(uncertainOwned, { type: "reconcile", observed: "absent" })).status,
      "removed",
    );
  });
});

describe("transitionContainer", () => {
  // Why: callers drive sandboxes and resources from creation through startup, exec, wait, stop and removal; idempotent stop on created/exited and wait on exited must preserve state.
  test("advances sandbox and resource lifecycles and keeps idempotent stop and wait transitions", () => {
    assert.equal(
      succeeded(transitionContainer(absentContainer, { type: "create_resource", spec: baseResourceSpec })).status,
      "creating",
    );

    const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }));
    assert.equal(creating.status, "creating");

    const created = succeeded(transitionContainer(creating, { type: "created", handle: sandboxHandle }));
    assert.equal(created.status, "created");
    assert.equal(succeeded(transitionContainer(created, { type: "stop", timeoutMs: 5000 })).status, "created");

    const starting = succeeded(transitionContainer(created, { type: "start" }));
    assert.equal(starting.status, "starting");

    const running = succeeded(transitionContainer(starting, { type: "started" }));
    assert.equal(running.status, "running");
    assert.equal(
      succeeded(transitionContainer(running, { type: "exec", cmd: { argv: ["node", "--version"] } })).status,
      "running",
    );
    assert.equal(succeeded(transitionContainer(running, { type: "wait" })).status, "running");

    const stopping = succeeded(transitionContainer(running, { type: "stop", timeoutMs: 5000 }));
    assert.equal(stopping.status, "stopping");

    const exited = succeeded(transitionContainer(stopping, { type: "exited", exit: normalExit }));
    assert.equal(exited.status, "exited");
    assert.equal(succeeded(transitionContainer(exited, { type: "wait" })).status, "exited");
    assert.equal(succeeded(transitionContainer(exited, { type: "stop", timeoutMs: 0 })).status, "exited");

    const removing = succeeded(transitionContainer(exited, { type: "remove", force: false }));
    assert.equal(removing.status, "removing");
    assert.equal(succeeded(transitionContainer(removing, { type: "removed" })).status, "removed");
  });

  // Why: a process exiting before readiness, exiting spontaneously, or cancelling a sandbox exec reaches exited, whereas a cleanly exited confirm_only exec on a resource keeps the container running.
  test("handles starting -> exited, spontaneous exit, sandbox cancel escalation and resource clean confirm_only cancel", () => {
    const creatingSbx = succeeded(
      transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }),
    );
    const createdSbx = succeeded(transitionContainer(creatingSbx, { type: "created", handle: sandboxHandle }));
    const startingSbx = succeeded(transitionContainer(createdSbx, { type: "start" }));
    const runningSbx = succeeded(transitionContainer(startingSbx, { type: "started" }));

    assert.equal(succeeded(transitionContainer(startingSbx, { type: "exited", exit: killedExit })).status, "exited");
    assert.equal(succeeded(transitionContainer(runningSbx, { type: "exited", exit: killedExit })).status, "exited");

    // Sandbox cancel_exec always escalates to stopping even when confirm_only and exited_naturally are passed.
    const stoppingSbx = succeeded(
      transitionContainer(runningSbx, {
        type: "cancel_exec",
        execId: "exec-1",
        cancelPolicy: "confirm_only",
        outcome: "exited_naturally",
      }),
    );
    assert.equal(stoppingSbx.status, "stopping");
    assert.equal(succeeded(transitionContainer(stoppingSbx, { type: "exited", exit: killedExit })).status, "exited");

    // Resource cancel_exec stays running when confirm_only exec exits naturally, allowing subsequent execs; otherwise stops.
    const runningRes = createRunningResource();
    const stillRunning = succeeded(
      transitionContainer(runningRes, {
        type: "cancel_exec",
        execId: "exec-res-1",
        cancelPolicy: "confirm_only",
        outcome: "exited_naturally",
      }),
    );
    assert.equal(stillRunning.status, "running");
    assert.equal(
      succeeded(transitionContainer(stillRunning, { type: "exec", cmd: { argv: ["pg_isready"] } })).status,
      "running",
    );
    assert.equal(
      succeeded(
        transitionContainer(runningRes, {
          type: "cancel_exec",
          execId: "exec-res-2",
          cancelPolicy: "confirm_only",
          outcome: "stop_container",
        }),
      ).status,
      "stopping",
    );
    assert.equal(
      succeeded(transitionContainer(runningRes, { type: "cancel_exec", execId: "exec-res-3" })).status,
      "stopping",
    );
  });

  // Why: unforced remove must refuse running, stopping or uncertain containers, forced remove tears down owned states, and no removal is ever permitted without a verified owned handle.
  test("enforces force=false vs force=true and verified ownership handle rules on removal", () => {
    const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }));
    const created = succeeded(transitionContainer(creating, { type: "created", handle: sandboxHandle }));
    const starting = succeeded(transitionContainer(created, { type: "start" }));
    const running = succeeded(transitionContainer(starting, { type: "started" }));
    const stopping = succeeded(transitionContainer(running, { type: "stop", timeoutMs: 5000 }));
    const exited = succeeded(transitionContainer(stopping, { type: "exited", exit: normalExit }));
    const failedOwned = succeeded(
      transitionContainer(starting, {
        type: "fail",
        error: { kind: "start_failed", id: sandboxHandle.id, exit: killedExit },
        uncertain: false,
      }),
    );
    const uncertainOwned = succeeded(transitionContainer(starting, { type: "fail", error: timeoutError }));

    for (const quiet of [created, exited, failedOwned]) {
      assert.equal(
        succeeded(transitionContainer(quiet, { type: "remove", force: false })).status,
        "removing",
        quiet.status,
      );
    }
    for (const liveOrUnknown of [running, stopping, uncertainOwned]) {
      assert.equal(
        failed(transitionContainer(liveOrUnknown, { type: "remove", force: false })).kind,
        "invalid_state",
        liveOrUnknown.status,
      );
    }
    for (const forceRemovable of [running, stopping, created, exited, failedOwned, uncertainOwned]) {
      assert.equal(
        succeeded(transitionContainer(forceRemovable, { type: "remove", force: true })).status,
        "removing",
        forceRemovable.status,
      );
    }

    // Create name conflict -> failed (no handle) refuses both unforced and forced removal.
    const conflictFailed = succeeded(
      transitionContainer(creating, { type: "fail", error: conflictError, uncertain: false }),
    );
    assert.equal(conflictFailed.status, "failed");
    assert.equal(
      failed(transitionContainer(conflictFailed, { type: "remove", force: false })).kind,
      "policy_violation",
    );
    assert.equal(failed(transitionContainer(conflictFailed, { type: "remove", force: true })).kind, "policy_violation");

    // Create timeout -> uncertain (no handle) refuses forced removal until reconcile supplies a verified owned handle.
    const createUncertain = succeeded(transitionContainer(creating, { type: "fail", error: timeoutError }));
    assert.equal(createUncertain.status, "uncertain");
    assert.equal(
      failed(transitionContainer(createUncertain, { type: "remove", force: true })).kind,
      "policy_violation",
    );
    const reconciled = succeeded(
      transitionContainer(createUncertain, { type: "reconcile", observed: "created", handle: sandboxHandle }),
    );
    assert.equal(succeeded(transitionContainer(reconciled, { type: "remove", force: false })).status, "removing");

    // Mismatched handle on remove is refused with policy_violation.
    const wrongHandle: ContainerHandle = { ...sandboxHandle, id: "ctr-foreign" };
    assert.equal(
      failed(transitionContainer(created, { type: "remove", force: false, handle: wrongHandle })).kind,
      "policy_violation",
    );
  });

  // Why: transport timeouts and resets always enter uncertain, definitive errors enter failed, contradictory flags are refused, and uncertain resolves via reconcile with ownership verification.
  test("derives uncertain vs failed from error kind, refuses contradictory flags, and resolves uncertain via reconcile", () => {
    const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }));
    const validating: ContainerState = {
      status: "validating",
      operationId: baseSandboxSpec.operationId,
      context: creating.status === "creating" ? creating.context : assert.fail("expected creating"),
    };
    const created = succeeded(transitionContainer(validating, { type: "created", handle: sandboxHandle }));
    assert.equal(created.status, "created");

    const starting = succeeded(transitionContainer(created, { type: "start" }));
    const running = succeeded(transitionContainer(starting, { type: "started" }));
    const stopping = succeeded(transitionContainer(running, { type: "stop", timeoutMs: 5000 }));
    const removing = succeeded(transitionContainer(created, { type: "remove", force: false }));

    for (const inFlight of [validating, creating, starting, stopping, removing]) {
      assert.equal(
        succeeded(transitionContainer(inFlight, { type: "fail", error: timeoutError })).status,
        "uncertain",
        inFlight.status,
      );
      assert.equal(
        succeeded(transitionContainer(inFlight, { type: "fail", error: resetError, uncertain: true })).status,
        "uncertain",
        inFlight.status,
      );
      assert.equal(
        succeeded(transitionContainer(inFlight, { type: "fail", error: ioServerError, uncertain: false })).status,
        "failed",
        inFlight.status,
      );
      assert.equal(
        failed(transitionContainer(inFlight, { type: "fail", error: timeoutError, uncertain: false })).kind,
        "invalid_spec",
        inFlight.status,
      );
      assert.equal(
        failed(transitionContainer(inFlight, { type: "fail", error: resetError, uncertain: false })).kind,
        "invalid_spec",
        inFlight.status,
      );
      assert.equal(
        failed(transitionContainer(inFlight, { type: "fail", error: conflictError, uncertain: true })).kind,
        "invalid_spec",
        inFlight.status,
      );
    }

    const uncertain = succeeded(transitionContainer(creating, { type: "fail", error: timeoutError }));
    assert.equal(succeeded(transitionContainer(uncertain, { type: "reconcile", observed: "absent" })).status, "absent");
    assert.equal(succeeded(transitionContainer(uncertain, { type: "reconcile", observed: "failed" })).status, "failed");
    for (const observed of ["created", "running"] as const) {
      assert.equal(
        succeeded(transitionContainer(uncertain, { type: "reconcile", observed, handle: sandboxHandle })).status,
        observed,
      );
    }
    const reconciledExited = succeeded(
      transitionContainer(uncertain, {
        type: "reconcile",
        observed: "exited",
        handle: sandboxHandle,
        exit: normalExit,
      }),
    );
    assert.equal(reconciledExited.status, "exited");
    if (reconciledExited.status === "exited") {
      assert.deepEqual(reconciledExited.exit, normalExit);
    }
    assert.equal(
      failed(
        transitionContainer(
          uncertain,
          asRuntimeInput<ContainerEvent>({ type: "reconcile", observed: "exited", handle: sandboxHandle }),
        ),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(
          uncertain,
          asRuntimeInput<ContainerEvent>({
            type: "reconcile",
            observed: "exited",
            handle: sandboxHandle,
            exit: { exitCode: null, oomKillSeen: false, error: null },
          }),
        ),
      ).kind,
      "invalid_spec",
    );
    const uncertainStarting = succeeded(transitionContainer(starting, { type: "fail", error: timeoutError }));
    assert.equal(
      failed(
        transitionContainer(
          uncertainStarting,
          asRuntimeInput<ContainerEvent>({ type: "reconcile", observed: "exited", handle: sandboxHandle }),
        ),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(
          asRuntimeInput<ContainerState>({
            status: "exited",
            operationId: baseSandboxSpec.operationId,
            context: creating.status === "creating" ? creating.context : assert.fail("expected creating"),
            handle: sandboxHandle,
          }),
          { type: "remove", force: false },
        ),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(transitionContainer(uncertain, { type: "reconcile", observed: "created", handle: resourceHandle })).kind,
      "policy_violation",
    );
  });

  // Why: out-of-order events such as exec on non-running containers, start after running, reconcile outside uncertain, or operations on removed containers must fail closed as invalid_state.
  test("rejects unlisted container state and event pairs with invalid_state", () => {
    const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }));
    const created = succeeded(transitionContainer(creating, { type: "created", handle: sandboxHandle }));
    const starting = succeeded(transitionContainer(created, { type: "start" }));
    const running = succeeded(transitionContainer(starting, { type: "started" }));
    const stopping = succeeded(transitionContainer(running, { type: "stop", timeoutMs: 5000 }));
    const exited = succeeded(transitionContainer(stopping, { type: "exited", exit: normalExit }));
    const removing = succeeded(transitionContainer(exited, { type: "remove", force: false }));
    const failedState = succeeded(transitionContainer(creating, { type: "fail", error: conflictError }));

    const unlisted: readonly (readonly [ContainerState, ContainerEvent])[] = [
      [absentContainer, { type: "start" }],
      [absentContainer, { type: "remove", force: true }],
      [creating, { type: "start" }],
      [created, { type: "exec", cmd: { argv: ["true"] } }],
      [created, { type: "wait" }],
      [starting, { type: "exec", cmd: { argv: ["true"] } }],
      [starting, { type: "remove", force: true }],
      [running, { type: "start" }],
      [running, { type: "reconcile", observed: "running", handle: sandboxHandle }],
      [stopping, { type: "exec", cmd: { argv: ["true"] } }],
      [exited, { type: "exec", cmd: { argv: ["true"] } }],
      [exited, { type: "start" }],
      [removing, { type: "remove", force: true }],
      [removedContainer, { type: "remove", force: true }],
      [removedContainer, { type: "create_sandbox", spec: baseSandboxSpec }],
      [failedState, { type: "start" }],
    ];
    for (const [state, event] of unlisted) {
      const error = failed(transitionContainer(state, event));
      assert.equal(error.kind, "invalid_state", `${state.status} + ${event.type}`);
      if (error.kind === "invalid_state") {
        assert.equal(error.actual, state.status);
        assert.match(
          error.expected,
          /^(absent|validating|creating|created|starting|running|stopping|exited|removing|uncertain)/,
        );
      }
    }
  });

  // Why: trust-boundary rules (closed specs, pinned images or explicit local_dev trust, mandatory OutputScanner, closed env allowlist on create and exec, no host network or socket mounts) must fail closed before any daemon call.
  test("enforces policy_violation and invalid_spec guards across create, image trust, env allowlist, exec and exit", () => {
    // Compile-time check: token_in_sandbox_exception requires outputScanner in SandboxCreateSpec.
    // @ts-expect-error outputScanner is mandatory in token_in_sandbox_exception mode
    const missingScannerSpec: SandboxCreateSpec = {
      ...baseSandboxSpec,
      authMode: "token_in_sandbox_exception",
    };
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: missingScannerSpec })).kind,
      "policy_violation",
    );

    const tokenClaudeSpec: SandboxCreateSpec = {
      ...baseSandboxSpec,
      authMode: "token_in_sandbox_exception",
      outputScanner: cleanScanner,
      env: { ...baseSandboxSpec.env, CLAUDE_CODE_OAUTH_TOKEN: "placeholder" },
    };
    const runningTokenClaude = createRunningSandbox(tokenClaudeSpec);
    assert.equal(runningTokenClaude.status, "running");
    assert.equal(
      succeeded(
        transitionContainer(runningTokenClaude, {
          type: "exec",
          cmd: { argv: ["claude", "--version"], env: { CLAUDE_CODE_OAUTH_TOKEN: "placeholder" } },
        }),
      ).status,
      "running",
    );

    // CLAUDE_CODE_OAUTH_TOKEN is forbidden for non-claude profiles and native_isolated mode.
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: {
            ...baseSandboxSpec,
            profileClass: "sandbox-codex",
            provider: "codex",
            authMode: "token_in_sandbox_exception",
            outputScanner: cleanScanner,
            env: { CLAUDE_CODE_OAUTH_TOKEN: "placeholder" },
          },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: {
            ...baseSandboxSpec,
            authMode: "native_isolated",
            env: { CLAUDE_CODE_OAUTH_TOKEN: "placeholder" },
          },
        }),
      ).kind,
      "policy_violation",
    );

    // Arbitrary credentials and non-allowlisted keys are refused in sandbox create and sandbox exec.
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, env: { OPENAI_API_KEY: "sk-secret" } },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, env: { NODE_EXTRA_CA_CERTS: "/etc/factory/ca/bundle.pem" } },
        }),
      ).kind,
      "policy_violation",
    );
    const runningNative = createRunningSandbox();
    assert.equal(
      failed(
        transitionContainer(runningNative, {
          type: "exec",
          cmd: { argv: ["node", "-v"], env: { CODEX_API_KEY: "sk-secret" } },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      failed(
        transitionContainer(runningNative, {
          type: "exec",
          cmd: { argv: ["node", "-v"], env: { OPENAI_API_KEY: "sk-secret" } },
        }),
      ).kind,
      "policy_violation",
    );
    // Resource exec allows non-sandbox env keys per port contract.
    const runningResource = createRunningResource();
    assert.equal(
      succeeded(
        transitionContainer(runningResource, {
          type: "exec",
          cmd: { argv: ["psql"], env: { PGDATABASE: "app" } },
        }),
      ).status,
      "running",
    );

    // Closed spec validation rejects structurally assignable excess fields on sandbox, resource and exec specs.
    const openSandbox = {
      ...baseSandboxSpec,
      privileged: true,
      mounts: [{ source: "/", target: "/host" }],
      labels: { "factory.secret": "leak" },
    };
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: openSandbox })).kind,
      "invalid_spec",
    );
    const openExec = { argv: ["node", "-v"], privileged: true };
    assert.equal(failed(transitionContainer(runningNative, { type: "exec", cmd: openExec })).kind, "invalid_spec");

    // Unpinned tags fail closed by default and pass only under explicit local_dev image trust.
    const unpinnedSandbox: SandboxCreateSpec = { ...baseSandboxSpec, image: "img:latest" };
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: unpinnedSandbox })).kind,
      "policy_violation",
    );
    const localDevPolicy: ImageClassPolicy = {
      mode: "local_dev",
      localTrustedImages: {
        "sandbox-base": { tag: "sandbox-base:dev", expectedImageId: `sha256:${SHA256_A}` },
        "sandbox-claude": { tag: "sandbox-claude:dev", expectedImageId: `sha256:${SHA256_A}` },
        "sandbox-codex": { tag: "sandbox-codex:dev", expectedImageId: `sha256:${SHA256_A}` },
        "sandbox-agy": { tag: "sandbox-agy:dev", expectedImageId: `sha256:${SHA256_B}` },
      },
    };
    assert.equal(
      succeeded(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, image: "sandbox-claude:dev" },
          imagePolicy: localDevPolicy,
        }),
      ).status,
      "creating",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: unpinnedSandbox,
          imagePolicy: localDevPolicy,
        }),
      ).kind,
      "policy_violation",
    );
    const manifestPolicy: ImageClassPolicy = {
      mode: "manifest",
      approvedDigests: {
        "sandbox-base": [`sandbox-base@sha256:${SHA256_A}`],
        "sandbox-claude": [`sandbox-claude@sha256:${SHA256_A}`],
        "sandbox-codex": [`sandbox-codex@sha256:${SHA256_A}`],
        "sandbox-agy": [`sandbox-agy@sha256:${SHA256_B}`],
      },
    };
    assert.equal(
      succeeded(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: baseSandboxSpec,
          imagePolicy: manifestPolicy,
        }),
      ).status,
      "creating",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, image: `sandbox-claude@sha256:${SHA256_B}` },
          imagePolicy: manifestPolicy,
        }),
      ).kind,
      "policy_violation",
    );

    // Every profile entry in imagePolicy (not only the requested profile) must be validated, refusing unknown fields anywhere.
    const dirtyLocalDevPolicy = asRuntimeInput<ImageClassPolicy>({
      mode: "local_dev",
      localTrustedImages: {
        ...localDevPolicy.localTrustedImages,
        "sandbox-codex": { tag: "sandbox-codex:dev", expectedImageId: `sha256:${SHA256_A}`, privileged: true },
      },
    });
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, image: "sandbox-claude:dev" },
          imagePolicy: dirtyLocalDevPolicy,
        }),
      ).kind,
      "invalid_spec",
    );
    const badUnusedLocalDevPolicy = asRuntimeInput<ImageClassPolicy>({
      mode: "local_dev",
      localTrustedImages: {
        ...localDevPolicy.localTrustedImages,
        "sandbox-agy": { tag: "sandbox-agy:dev", expectedImageId: "not-a-sha256" },
      },
    });
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, image: "sandbox-claude:dev" },
          imagePolicy: badUnusedLocalDevPolicy,
        }),
      ).kind,
      "invalid_spec",
    );
    const dirtyManifestPolicy = asRuntimeInput<ImageClassPolicy>({
      mode: "manifest",
      approvedDigests: {
        ...manifestPolicy.approvedDigests,
        "sandbox-codex": [{ token: "x" }],
      },
    });
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: baseSandboxSpec,
          imagePolicy: dirtyManifestPolicy,
        }),
      ).kind,
      "invalid_spec",
    );

    // Host network mode and *.sock mounts on resource containers are policy violations.
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_resource",
          spec: { ...baseResourceSpec, networkId: "host" },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_resource",
          spec: {
            ...baseResourceSpec,
            mounts: [{ relativeSubpath: "docker.sock", target: "/var/run/docker.sock", readOnly: false }],
          },
        }),
      ).kind,
      "policy_violation",
    );

    // Pure invalid_spec checks across create_sandbox, create_resource, created, exec, cancel_exec, stop, remove and exited.
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, operationId: "../bad" },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, limits: { pids: 0 } },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_resource",
          spec: {
            ...baseResourceSpec,
            mounts: [{ relativeSubpath: "../escape", target: "/data", readOnly: false }],
          },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_resource",
          spec: {
            ...baseResourceSpec,
            mounts: [{ relativeSubpath: "data", target: "/var/../etc", readOnly: false }],
          },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_resource",
          spec: { ...baseResourceSpec, loopbackPorts: [{ containerPort: 70_000 }] },
        }),
      ).kind,
      "invalid_spec",
    );
    const creatingSbx = succeeded(
      transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }),
    );
    assert.equal(
      failed(transitionContainer(creatingSbx, { type: "created", handle: { ...sandboxHandle, id: "" } })).kind,
      "invalid_spec",
    );
    assert.equal(failed(transitionContainer(runningNative, { type: "exec", cmd: { argv: [] } })).kind, "invalid_spec");
    assert.equal(failed(transitionContainer(runningNative, { type: "cancel_exec", execId: "" })).kind, "invalid_spec");
    assert.equal(failed(transitionContainer(runningNative, { type: "stop", timeoutMs: -1 })).kind, "invalid_spec");

    // Non-boolean force values must fail closed as invalid_spec and never bypass removal protections.
    const stoppingNative = succeeded(transitionContainer(runningNative, { type: "stop", timeoutMs: 1000 }));
    const uncertainNative = succeeded(transitionContainer(stoppingNative, { type: "fail", error: timeoutError }));
    const malformedRemove = asRuntimeInput<ContainerEvent>({ type: "remove", force: "false" });
    for (const state of [runningNative, stoppingNative, uncertainNative]) {
      assert.equal(failed(transitionContainer(state, malformedRemove)).kind, "invalid_spec", state.status);
    }

    // Unconfirmed exitCode: null or non-integer exit codes are refused on exited transitions.
    const startingNative = succeeded(
      transitionContainer(succeeded(transitionContainer(creatingSbx, { type: "created", handle: sandboxHandle })), {
        type: "start",
      }),
    );
    const unconfirmedExit = asRuntimeInput<ContainerEvent>({
      type: "exited",
      exit: { exitCode: null, oomKillSeen: false, error: null },
    });
    for (const state of [startingNative, runningNative, stoppingNative]) {
      assert.equal(failed(transitionContainer(state, unconfirmedExit)).kind, "invalid_spec", state.status);
    }
  });

  // Why: untrusted runtime values (null env, null scope, string argv, null state or event) must return typed invalid_spec errors and never throw exceptions.
  test("returns typed invalid_spec errors instead of throwing on malformed runtime inputs", () => {
    const runningNative = createRunningSandbox();

    const malformedCases: readonly (readonly [ContainerState, ContainerEvent])[] = [
      [
        absentContainer,
        { type: "create_sandbox", spec: asRuntimeInput<SandboxCreateSpec>({ ...baseSandboxSpec, env: null }) },
      ],
      [
        absentContainer,
        { type: "create_sandbox", spec: asRuntimeInput<SandboxCreateSpec>({ ...baseSandboxSpec, scope: null }) },
      ],
      [absentContainer, { type: "create_sandbox", spec: asRuntimeInput<SandboxCreateSpec>(null) }],
      [runningNative, asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: "sh" } })],
      [runningNative, asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: ["sh"], env: null } })],
      [runningNative, asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: ["sh"], workdir: 123 } })],
      [asRuntimeInput<ContainerState>(null), { type: "start" }],
      [runningNative, asRuntimeInput<ContainerEvent>(null)],
      [asRuntimeInput<ContainerState>({ status: "toString" }), { type: "start" }],
      [runningNative, asRuntimeInput<ContainerEvent>({ type: "constructor" })],
    ];
    for (const [state, event] of malformedCases) {
      assert.equal(failed(transitionContainer(state, event)).kind, "invalid_spec");
    }

    assert.equal(
      failed(transitionNetwork(asRuntimeInput<NetworkState>(null), { type: "remove", force: false })).kind,
      "invalid_spec",
    );
    assert.equal(failed(transitionNetwork(absentNetwork, asRuntimeInput<NetworkEvent>(null))).kind, "invalid_spec");
    assert.equal(
      failed(
        transitionNetwork(
          absentNetwork,
          asRuntimeInput<NetworkEvent>({ type: "create", spec: { operationId: "op-1", scope: null } }),
        ),
      ).kind,
      "invalid_spec",
    );
  });

  // Why: callers retaining references to input handles, scopes or states must not be able to mutate verified identity after a transition, and returned states must be deeply frozen.
  test("snapshots inputs into deeply frozen copies so caller mutation cannot alter verified handles or scopes", () => {
    const mutableContainerScope = {
      kind: "sandbox" as const,
      projectId: "proj-1",
      runId: "run-1",
      assignmentId: "asgn-1",
    };
    const mutableContainerHandle = {
      id: "ctr-owned",
      name: "sbx-run-1",
      scope: mutableContainerScope,
      imageId: `sha256:${SHA256_A}`,
    };
    const creatingCtr = succeeded(
      transitionContainer(absentContainer, {
        type: "create_sandbox",
        spec: { ...baseSandboxSpec, scope: mutableContainerScope },
      }),
    );
    const createdCtr = succeeded(transitionContainer(creatingCtr, { type: "created", handle: mutableContainerHandle }));
    // Mutating the caller's original handle after creation must not alter the state's verified handle.
    mutableContainerHandle.id = "ctr-foreign";
    mutableContainerScope.runId = "run-other";
    const removingCtr = succeeded(transitionContainer(createdCtr, { type: "remove", force: false }));
    assert.equal(removingCtr.status, "removing");
    if (removingCtr.status === "removing") {
      assert.equal(removingCtr.handle.id, "ctr-owned");
      assert.equal(removingCtr.handle.scope.kind === "sandbox" ? removingCtr.handle.scope.runId : "", "run-1");
      assert.equal(Object.isFrozen(removingCtr), true);
      assert.equal(Object.isFrozen(removingCtr.handle), true);
      assert.equal(Object.isFrozen(removingCtr.handle.scope), true);
    }

    // Mutating the caller's original network handle scope must not permit another run's attachment.
    const mutableNetScope = { kind: "sandbox-network" as const, projectId: "proj-1", runId: "run-1" };
    const mutableNetHandle = { id: "net-owned", name: "sandbox-run-1", scope: mutableNetScope };
    const creatingNet = succeeded(
      transitionNetwork(absentNetwork, {
        type: "create",
        spec: { operationId: "op-net-mut", scope: mutableNetScope },
      }),
    );
    const activeNet = succeeded(transitionNetwork(creatingNet, { type: "created", handle: mutableNetHandle }));
    mutableNetHandle.id = "net-foreign";
    mutableNetScope.runId = "run-2";
    const otherRunTarget: NetworkAttachmentTarget = {
      role: "managed",
      containerId: "ctr-other",
      scope: { kind: "sandbox", projectId: "proj-1", runId: "run-2", assignmentId: "asgn-1" },
    };
    assert.equal(
      failed(transitionNetwork(activeNet, { type: "connect", target: otherRunTarget })).kind,
      "policy_violation",
    );
    const removingNet = succeeded(transitionNetwork(activeNet, { type: "remove", force: false }));
    if (removingNet.status === "removing") {
      assert.equal(removingNet.handle.id, "net-owned");
      assert.equal(Object.isFrozen(removingNet.handle.scope), true);
    }
  });

  // Why: non-enumerable properties, accessor getters (throwing or not), symbol keys, extra fields on error variants and malformed nested error fields must return invalid_spec and never throw or survive in state.
  test("rejects non-enumerable properties, accessors, symbol keys and unvalidated error variants with invalid_spec", () => {
    // Non-enumerable privileged: true on sandbox spec must fail closed as invalid_spec.
    const hiddenPrivSpec = { ...baseSandboxSpec };
    Object.defineProperty(hiddenPrivSpec, "privileged", { value: true, enumerable: false });
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: hiddenPrivSpec })).kind,
      "invalid_spec",
    );

    // Throwing getter on env must return invalid_spec and never throw.
    const throwingEnvSpec = { ...baseSandboxSpec };
    Object.defineProperty(throwingEnvSpec, "env", {
      enumerable: true,
      get() {
        throw new Error("getter exploded");
      },
    });
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: throwingEnvSpec })).kind,
      "invalid_spec",
    );

    // Non-throwing accessor on spec must also return invalid_spec.
    const getterSpec = { ...baseSandboxSpec };
    Object.defineProperty(getterSpec, "networkId", {
      enumerable: true,
      get() {
        return "net-1";
      },
    });
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: getterSpec })).kind,
      "invalid_spec",
    );

    // Symbol key on spec must return invalid_spec.
    const symSpec = { ...baseSandboxSpec, [Symbol("hidden")]: true };
    assert.equal(
      failed(transitionContainer(absentContainer, { type: "create_sandbox", spec: symSpec })).kind,
      "invalid_spec",
    );

    // Extra field on error variant (e.g. conflict with extra token) must be rejected as invalid_spec and never stored in state.
    const creatingCtr = succeeded(
      transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }),
    );
    const leakyConflict = { ...conflictError, token: "secret-value" };
    assert.equal(
      failed(
        transitionContainer(creatingCtr, {
          type: "fail",
          error: asRuntimeInput<ContainerRuntimeError>(leakyConflict),
        }),
      ).kind,
      "invalid_spec",
    );

    // Malformed nested fields on error variants (e.g. start_failed with extra key in exit or bad conflict resource) must return invalid_spec.
    const badStartFailed = asRuntimeInput<ContainerRuntimeError>({
      kind: "start_failed",
      id: sandboxHandle.id,
      exit: { exitCode: -1, oomKillSeen: false, error: null },
    });
    assert.equal(
      failed(transitionContainer(creatingCtr, { type: "fail", error: badStartFailed })).kind,
      "invalid_spec",
    );
    const badConflict = asRuntimeInput<ContainerRuntimeError>({
      kind: "conflict",
      resource: "unknown",
      name: "sbx-1",
    });
    assert.equal(failed(transitionContainer(creatingCtr, { type: "fail", error: badConflict })).kind, "invalid_spec");

    // Non-enumerable property or throwing getter on network event must also return invalid_spec.
    const throwingNetSpec = { ...sandboxNetworkSpec };
    Object.defineProperty(throwingNetSpec, "scope", {
      enumerable: true,
      get() {
        throw new Error("net getter exploded");
      },
    });
    assert.equal(
      failed(transitionNetwork(absentNetwork, { type: "create", spec: throwingNetSpec })).kind,
      "invalid_spec",
    );

    // Hostile Proxy traps and malformed opaque fields (null scanner, bad stdin/signal) must return invalid_spec without throwing.
    const hostileProxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("proxy trap");
        },
      },
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: asRuntimeInput<SandboxCreateSpec>(hostileProxy),
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(absentContainer, {
          type: "create_sandbox",
          spec: asRuntimeInput<SandboxCreateSpec>({
            ...baseSandboxSpec,
            authMode: "token_in_sandbox_exception",
            outputScanner: null,
          }),
        }),
      ).kind,
      "invalid_spec",
    );
    const runningNative = createRunningSandbox();
    assert.equal(
      failed(
        transitionContainer(
          runningNative,
          asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: ["node", "-v"], stdin: "bad" } }),
        ),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer(
          runningNative,
          asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: ["node", "-v"], signal: 123 } }),
        ),
      ).kind,
      "invalid_spec",
    );
    // Fake AbortSignal look-alikes (plain objects or prototype-spoofed objects) must be rejected with invalid_spec.
    assert.equal(
      failed(
        transitionContainer(
          runningNative,
          asRuntimeInput<ContainerEvent>({
            type: "exec",
            cmd: { argv: ["node", "-v"], signal: { aborted: false, privileged: true } },
          }),
        ),
      ).kind,
      "invalid_spec",
    );
    const spoofedSignal = Object.defineProperty(Object.create(AbortSignal.prototype), "aborted", {
      value: false,
      enumerable: true,
    });
    assert.equal(
      failed(
        transitionContainer(
          runningNative,
          asRuntimeInput<ContainerEvent>({ type: "exec", cmd: { argv: ["node", "-v"], signal: spoofedSignal } }),
        ),
      ).kind,
      "invalid_spec",
    );
    // Valid Uint8Array stdin and real AbortSignal must pass exec validation.
    const abortController = new AbortController();
    assert.equal(
      succeeded(
        transitionContainer(runningNative, {
          type: "exec",
          cmd: { argv: ["node", "-v"], stdin: new Uint8Array([1, 2]), signal: abortController.signal },
        }),
      ).status,
      "running",
    );

    // Array proxies with throwing get/descriptor traps or self-revocation during ownKeys must never throw;
    // array length is read via its own descriptor rather than triggering [[Get]].
    let argvGetCalls = 0;
    const throwingGetArgv = new Proxy(["sh"], {
      get() {
        argvGetCalls++;
        throw new Error("boom");
      },
    });
    assert.equal(
      succeeded(transitionContainer(runningNative, { type: "exec", cmd: { argv: throwingGetArgv } })).status,
      "running",
    );
    assert.equal(argvGetCalls, 0);

    const revocableArgv = Proxy.revocable(["sh"], {
      ownKeys(target) {
        revocableArgv.revoke();
        return Reflect.ownKeys(target);
      },
    });
    assert.equal(
      failed(transitionContainer(runningNative, { type: "exec", cmd: { argv: revocableArgv.proxy } })).kind,
      "invalid_spec",
    );

    const throwingLengthDescArgv = new Proxy(["sh"], {
      getOwnPropertyDescriptor(target, prop) {
        if (prop === "length") throw new Error("length descriptor trap");
        return Reflect.getOwnPropertyDescriptor(target, prop);
      },
    });
    assert.equal(
      failed(transitionContainer(runningNative, { type: "exec", cmd: { argv: throwingLengthDescArgv } })).kind,
      "invalid_spec",
    );
  });

  // Why: reconciling an uncertain owned container as failed without supplying a handle must preserve the existing verified handle so callers can still remove or re-reconcile it.
  test("preserves owned container handle across failed reconciliation and allows removal and re-reconciliation", () => {
    const creating = succeeded(transitionContainer(absentContainer, { type: "create_sandbox", spec: baseSandboxSpec }));
    const created = succeeded(transitionContainer(creating, { type: "created", handle: sandboxHandle }));
    const starting = succeeded(transitionContainer(created, { type: "start" }));
    const uncertainOwned = succeeded(transitionContainer(starting, { type: "fail", error: timeoutError }));

    const failedOwned = succeeded(transitionContainer(uncertainOwned, { type: "reconcile", observed: "failed" }));
    assert.equal(failedOwned.status, "failed");
    if (failedOwned.status === "failed") {
      assert.deepEqual(failedOwned.handle, sandboxHandle);
    }
    assert.equal(succeeded(transitionContainer(failedOwned, { type: "remove", force: true })).status, "removing");
    assert.equal(succeeded(transitionContainer(failedOwned, { type: "remove", force: false })).status, "removing");
    assert.equal(
      succeeded(transitionContainer(failedOwned, { type: "reconcile", observed: "created", handle: sandboxHandle }))
        .status,
      "created",
    );
    assert.equal(
      succeeded(transitionContainer(failedOwned, { type: "reconcile", observed: "absent" })).status,
      "removed",
    );
    assert.equal(
      succeeded(transitionContainer(uncertainOwned, { type: "reconcile", observed: "absent" })).status,
      "removed",
    );
  });
});

// Why: walking all valid event sequences up to bounded depth and closing the reachable graph for both network and container machines proves a held handle or scope is never lost before confirmed removal and no non-final state is a dead end.
test("exhaustively proves ownership preservation and absence of non-final dead ends across both machines", () => {
  function verifyMachine<S extends { readonly status: string }, E extends { readonly type: string }>(opts: {
    readonly label: string;
    readonly initialStates: readonly S[];
    readonly events: readonly E[];
    readonly maxSequenceLength: number;
    readonly transition: (state: S, event: E) => ContainerRuntimeResult<S>;
    readonly getHandle: (state: S) => unknown;
    readonly getScope: (state: S) => unknown;
    readonly isFinal: (state: S) => boolean;
    readonly isConfirmedRemovalEvent: (event: E) => boolean;
    readonly checkState?: (state: S) => void;
  }): { readonly reachedStatuses: ReadonlySet<S["status"]>; readonly sequencesChecked: number } {
    const statesByKey = new Map<string, S>();
    const edges = new Map<string, Set<string>>();
    const reverseEdges = new Map<string, Set<string>>();
    let sequencesChecked = 0;

    function recordState(state: S): string {
      const key = JSON.stringify(state);
      if (!statesByKey.has(key)) {
        statesByKey.set(key, state);
        edges.set(key, new Set());
        reverseEdges.set(key, new Set());
      }
      return key;
    }

    function checkStep(prev: S, event: E, next: S): void {
      assert.equal(Object.isFrozen(next), true, `${opts.label}: next state must be frozen`);
      opts.checkState?.(next);

      const prevHandle = opts.getHandle(prev);
      const nextHandle = opts.getHandle(next);
      if (prevHandle !== undefined) {
        if (next.status === "removed") {
          assert.equal(
            opts.isConfirmedRemovalEvent(event),
            true,
            `${opts.label}: handle dropped to removed via unconfirmed event ${event.type}`,
          );
        } else {
          assert.deepEqual(
            nextHandle,
            prevHandle,
            `${opts.label}: handle lost or altered across ${prev.status} --${event.type}--> ${next.status}`,
          );
        }
      }

      const prevScope = opts.getScope(prev);
      const nextScope = opts.getScope(next);
      if (prevScope !== undefined && next.status !== "removed" && next.status !== "absent") {
        assert.deepEqual(
          nextScope,
          prevScope,
          `${opts.label}: scope lost or altered across ${prev.status} --${event.type}--> ${next.status}`,
        );
      }

      const fromKey = recordState(prev);
      const toKey = recordState(next);
      edges.get(fromKey)?.add(toKey);
      reverseEdges.get(toKey)?.add(fromKey);
    }

    // Walk all valid event sequences up to maxSequenceLength.
    function walkSequences(current: S, depth: number): void {
      sequencesChecked++;
      if (depth >= opts.maxSequenceLength) return;
      for (const event of opts.events) {
        const result = opts.transition(current, event);
        if (!result.ok) continue;
        checkStep(current, event, result.value);
        walkSequences(result.value, depth + 1);
      }
    }

    for (const initial of opts.initialStates) {
      recordState(initial);
      walkSequences(initial, 0);
    }

    // Close the full reachable state graph from all states seen so far.
    const queue = [...statesByKey.keys()];
    const expanded = new Set<string>();
    while (queue.length > 0) {
      const key = queue.shift() as string;
      if (expanded.has(key)) continue;
      expanded.add(key);
      const state = statesByKey.get(key) as S;
      for (const event of opts.events) {
        const result = opts.transition(state, event);
        if (!result.ok) continue;
        const nextKey = recordState(result.value);
        checkStep(state, event, result.value);
        if (!expanded.has(nextKey)) queue.push(nextKey);
      }
    }

    // Reverse BFS from final states and from confirmed-removed states.
    const canReachFinal = new Set<string>();
    const canReachRemoved = new Set<string>();
    const finalQueue: string[] = [];
    const removedQueue: string[] = [];
    for (const [key, state] of statesByKey) {
      if (opts.isFinal(state)) {
        canReachFinal.add(key);
        finalQueue.push(key);
      }
      if (state.status === "removed") {
        canReachRemoved.add(key);
        removedQueue.push(key);
      }
    }
    while (finalQueue.length > 0) {
      const cur = finalQueue.shift() as string;
      for (const prevKey of reverseEdges.get(cur) ?? []) {
        if (!canReachFinal.has(prevKey)) {
          canReachFinal.add(prevKey);
          finalQueue.push(prevKey);
        }
      }
    }
    while (removedQueue.length > 0) {
      const cur = removedQueue.shift() as string;
      for (const prevKey of reverseEdges.get(cur) ?? []) {
        if (!canReachRemoved.has(prevKey)) {
          canReachRemoved.add(prevKey);
          removedQueue.push(prevKey);
        }
      }
    }

    for (const [key, state] of statesByKey) {
      if (opts.isFinal(state)) continue;
      const outgoing = [...(edges.get(key) ?? [])].filter((targetKey) => targetKey !== key);
      assert.ok(outgoing.length > 0, `${opts.label}: non-final state is a dead end: ${key}`);
      assert.ok(canReachFinal.has(key), `${opts.label}: non-final state cannot reach a final state: ${key}`);
      if (opts.getHandle(state) !== undefined) {
        assert.ok(canReachRemoved.has(key), `${opts.label}: owned state cannot reach removed: ${key}`);
      }
    }

    const reachedStatuses = new Set<S["status"]>();
    for (const state of statesByKey.values()) {
      reachedStatuses.add(state.status);
    }

    return { reachedStatuses, sequencesChecked };
  }

  const competingSandboxNetworkHandle: NetworkHandle = {
    id: "net-competing",
    name: "sandbox-run-run-1-alt",
    scope: sandboxNetworkSpec.scope,
  };

  const networkEvents: readonly NetworkEvent[] = [
    { type: "create", spec: sandboxNetworkSpec, proxyContainerId: proxyTarget.containerId },
    { type: "created", handle: sandboxNetworkHandle },
    { type: "connect", target: managedSandboxTarget },
    { type: "connect", target: proxyTarget },
    { type: "disconnect", target: managedSandboxTarget, force: false },
    { type: "disconnect", target: proxyTarget, force: true },
    { type: "remove", force: false },
    { type: "remove", force: true },
    { type: "removed" },
    { type: "fail", error: { kind: "network_in_use", id: sandboxNetworkHandle.id } },
    { type: "fail", error: ioServerError },
    { type: "fail", error: timeoutError },
    { type: "reconcile", observed: "absent" },
    { type: "reconcile", observed: "active", handle: sandboxNetworkHandle },
    { type: "reconcile", observed: "active", handle: competingSandboxNetworkHandle },
    { type: "reconcile", observed: "failed" },
    { type: "reconcile", observed: "failed", handle: sandboxNetworkHandle },
    { type: "reconcile", observed: "failed", handle: competingSandboxNetworkHandle },
  ];

  const netStats = verifyMachine<NetworkState, NetworkEvent>({
    label: "network",
    initialStates: [absentNetwork],
    events: networkEvents,
    maxSequenceLength: 6,
    transition: transitionNetwork,
    getHandle: (s) => ("handle" in s ? s.handle : undefined),
    getScope: (s) => ("handle" in s && s.handle !== undefined ? s.handle.scope : "scope" in s ? s.scope : undefined),
    isFinal: (s) => s.status === "removed" || (s.status === "failed" && s.handle === undefined),
    isConfirmedRemovalEvent: (e) => e.type === "removed" || (e.type === "reconcile" && e.observed === "absent"),
  });
  assert.deepEqual(
    netStats.reachedStatuses,
    new Set<NetworkStatus>(["absent", "creating", "active", "removing", "removed", "uncertain", "failed"]),
  );

  const sandboxValidating: ContainerState = {
    status: "validating",
    operationId: baseSandboxSpec.operationId,
    context: {
      kind: "sandbox",
      scope: baseSandboxSpec.scope,
      provider: baseSandboxSpec.provider,
      profileClass: baseSandboxSpec.profileClass,
      authMode: baseSandboxSpec.authMode,
      hasOutputScanner: false,
    },
  };

  const competingSandboxHandle: ContainerHandle = {
    id: "ctr-competing",
    name: "sbx-run-1-alt",
    scope: baseSandboxSpec.scope,
    imageId: `sha256:${SHA256_A}`,
  };

  const sandboxEvents: readonly ContainerEvent[] = [
    { type: "create_sandbox", spec: baseSandboxSpec },
    { type: "created", handle: sandboxHandle },
    { type: "start" },
    { type: "started" },
    { type: "exec", cmd: { argv: ["node", "-v"] } },
    { type: "wait" },
    { type: "cancel_exec", execId: "exec-1", cancelPolicy: "confirm_only", outcome: "exited_naturally" },
    { type: "stop", timeoutMs: 1000 },
    { type: "exited", exit: normalExit },
    { type: "remove", force: false },
    { type: "remove", force: true },
    { type: "removed" },
    { type: "fail", error: conflictError },
    { type: "fail", error: ioServerError },
    { type: "fail", error: timeoutError },
    { type: "reconcile", observed: "absent" },
    { type: "reconcile", observed: "created", handle: sandboxHandle },
    { type: "reconcile", observed: "created", handle: competingSandboxHandle },
    { type: "reconcile", observed: "running", handle: sandboxHandle },
    { type: "reconcile", observed: "running", handle: competingSandboxHandle },
    { type: "reconcile", observed: "exited", handle: sandboxHandle, exit: normalExit },
    { type: "reconcile", observed: "exited", handle: competingSandboxHandle, exit: normalExit },
    { type: "reconcile", observed: "failed" },
    { type: "reconcile", observed: "failed", handle: sandboxHandle },
    { type: "reconcile", observed: "failed", handle: competingSandboxHandle },
  ];

  const sbxStats = verifyMachine<ContainerState, ContainerEvent>({
    label: "sandbox-container",
    initialStates: [absentContainer, sandboxValidating],
    events: sandboxEvents,
    maxSequenceLength: 5,
    transition: transitionContainer,
    getHandle: (s) => ("handle" in s ? s.handle : undefined),
    getScope: (s) => ("context" in s ? s.context.scope : undefined),
    isFinal: (s) => s.status === "removed" || (s.status === "failed" && s.handle === undefined),
    isConfirmedRemovalEvent: (e) => e.type === "removed" || (e.type === "reconcile" && e.observed === "absent"),
    checkState: (s) => {
      if (s.status === "exited") {
        assert.equal(typeof s.exit.exitCode, "number");
        assert.equal(Number.isSafeInteger(s.exit.exitCode), true);
      }
    },
  });
  assert.deepEqual(
    sbxStats.reachedStatuses,
    new Set<ContainerStatus>([
      "absent",
      "validating",
      "creating",
      "created",
      "starting",
      "running",
      "stopping",
      "exited",
      "removing",
      "removed",
      "uncertain",
      "failed",
    ]),
  );

  const competingResourceHandle: ContainerHandle = {
    id: "ctr-res-competing",
    name: "res-proj-1-postgres-1-alt",
    scope: baseResourceSpec.scope,
    imageId: `sha256:${SHA256_A}`,
  };

  const resourceEvents: readonly ContainerEvent[] = [
    { type: "create_resource", spec: baseResourceSpec },
    { type: "created", handle: resourceHandle },
    { type: "start" },
    { type: "started" },
    { type: "exec", cmd: { argv: ["pg_isready"] } },
    { type: "wait" },
    { type: "cancel_exec", execId: "exec-r1", cancelPolicy: "confirm_only", outcome: "exited_naturally" },
    { type: "stop", timeoutMs: 1000 },
    { type: "exited", exit: normalExit },
    { type: "remove", force: false },
    { type: "remove", force: true },
    { type: "removed" },
    { type: "fail", error: ioServerError },
    { type: "fail", error: timeoutError },
    { type: "reconcile", observed: "absent" },
    { type: "reconcile", observed: "created", handle: resourceHandle },
    { type: "reconcile", observed: "created", handle: competingResourceHandle },
    { type: "reconcile", observed: "running", handle: resourceHandle },
    { type: "reconcile", observed: "running", handle: competingResourceHandle },
    { type: "reconcile", observed: "exited", handle: resourceHandle, exit: normalExit },
    { type: "reconcile", observed: "exited", handle: competingResourceHandle, exit: normalExit },
    { type: "reconcile", observed: "failed" },
    { type: "reconcile", observed: "failed", handle: competingResourceHandle },
  ];

  const resStats = verifyMachine<ContainerState, ContainerEvent>({
    label: "resource-container",
    initialStates: [absentContainer],
    events: resourceEvents,
    maxSequenceLength: 5,
    transition: transitionContainer,
    getHandle: (s) => ("handle" in s ? s.handle : undefined),
    getScope: (s) => ("context" in s ? s.context.scope : undefined),
    isFinal: (s) => s.status === "removed" || (s.status === "failed" && s.handle === undefined),
    isConfirmedRemovalEvent: (e) => e.type === "removed" || (e.type === "reconcile" && e.observed === "absent"),
    checkState: (s) => {
      if (s.status === "exited") {
        assert.equal(typeof s.exit.exitCode, "number");
        assert.equal(Number.isSafeInteger(s.exit.exitCode), true);
      }
    },
  });
  assert.deepEqual(
    resStats.reachedStatuses,
    new Set<ContainerStatus>([
      "absent",
      "creating",
      "created",
      "starting",
      "running",
      "stopping",
      "exited",
      "removing",
      "removed",
      "uncertain",
      "failed",
    ]),
  );
});
