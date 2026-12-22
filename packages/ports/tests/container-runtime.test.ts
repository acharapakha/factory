// Black-box tests of the container-runtime port's identifier grammar and pure lifecycle machines
// through its exported entry point.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type ContainerEvent,
  type ContainerExit,
  type ContainerRuntimeError,
  type ContainerRuntimeResult,
  type ContainerState,
  type NetworkAttachmentTarget,
  type NetworkEvent,
  type NetworkSpec,
  type NetworkState,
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

const sandboxNetworkSpec: NetworkSpec = {
  operationId: "op-net-1",
  scope: { kind: "sandbox-network", projectId: "proj-1", runId: "run-1" },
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

const ioError: ContainerRuntimeError = { kind: "io", statusCode: 500, message: "engine error" };

describe("transitionNetwork", () => {
  // Why: callers track a network from creation through endpoint attachment and removal; each valid event must advance the state in order and keep active across attachments.
  test("advances absent -> creating -> active -> removing -> removed and preserves active on connect and disconnect", () => {
    const creating = succeeded(transitionNetwork("absent", { type: "create", spec: sandboxNetworkSpec }));
    assert.equal(creating, "creating");

    const active = succeeded(transitionNetwork(creating, { type: "created", id: "net-1" }));
    assert.equal(active, "active");

    assert.equal(succeeded(transitionNetwork(active, { type: "connect", target: managedSandboxTarget })), "active");
    assert.equal(succeeded(transitionNetwork(active, { type: "connect", target: proxyTarget })), "active");
    assert.equal(
      succeeded(transitionNetwork(active, { type: "disconnect", target: managedSandboxTarget, force: false })),
      "active",
    );

    const removing = succeeded(transitionNetwork(active, { type: "remove", force: false }));
    assert.equal(removing, "removing");

    const removed = succeeded(transitionNetwork(removing, { type: "removed" }));
    assert.equal(removed, "removed");
  });

  // Why: transport timeouts leave daemon state unknown until reconciled by operation ID, whereas definitive failures mark the network failed immediately.
  test("moves creating or removing to uncertain or failed on fail, and resolves uncertain via reconcile", () => {
    for (const inFlight of ["creating", "removing"] as const satisfies readonly NetworkState[]) {
      assert.equal(
        succeeded(transitionNetwork(inFlight, { type: "fail", error: ioError, uncertain: true })),
        "uncertain",
      );
      assert.equal(
        succeeded(transitionNetwork(inFlight, { type: "fail", error: ioError, uncertain: false })),
        "failed",
      );
    }

    for (const observed of ["absent", "active", "failed"] as const) {
      assert.equal(succeeded(transitionNetwork("uncertain", { type: "reconcile", observed })), observed);
    }
  });

  // Why: removing an absent or already-removed network reports not_found to cleanup callers, while every unlisted state/event pair fails closed as invalid_state.
  test("returns not_found when removing absent or removed, and invalid_state on unlisted transitions", () => {
    for (const gone of ["absent", "removed"] as const satisfies readonly NetworkState[]) {
      const error = failed(transitionNetwork(gone, { type: "remove", force: true }));
      assert.equal(error.kind, "not_found");
      if (error.kind === "not_found") assert.equal(error.resource, "network");
    }

    const unlisted: readonly (readonly [NetworkState, NetworkEvent])[] = [
      ["absent", { type: "connect", target: proxyTarget }],
      ["absent", { type: "created", id: "net-1" }],
      ["creating", { type: "remove", force: true }],
      ["active", { type: "create", spec: sandboxNetworkSpec }],
      ["active", { type: "reconcile", observed: "active" }],
      ["removing", { type: "disconnect", target: proxyTarget, force: true }],
      ["removed", { type: "create", spec: sandboxNetworkSpec }],
      ["failed", { type: "connect", target: proxyTarget }],
      ["failed", { type: "remove", force: false }],
    ];
    for (const [state, event] of unlisted) {
      const error = failed(transitionNetwork(state, event));
      assert.equal(error.kind, "invalid_state", `${state} + ${event.type}`);
      if (error.kind === "invalid_state") assert.equal(error.actual, state);
    }
  });

  // Why: network names and labels are built from unbranded strings; unsafe identifiers or empty target IDs must fail closed with invalid_spec before any transport call.
  test("rejects unsafe identifiers and empty IDs with invalid_spec", () => {
    const unsafeIds = ["", "../escape", "a/b", ".hidden", "-dash", `a\0b`, "x".repeat(129)];
    for (const bad of unsafeIds) {
      assert.equal(SAFE_ID.test(bad), false, bad);
      assert.equal(
        failed(
          transitionNetwork("absent", {
            type: "create",
            spec: { operationId: bad, scope: sandboxNetworkSpec.scope },
          }),
        ).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(
          transitionNetwork("absent", {
            type: "create",
            spec: { operationId: "op-1", scope: { kind: "resource-network", projectId: bad } },
          }),
        ).kind,
        "invalid_spec",
      );
      assert.equal(
        failed(
          transitionNetwork("absent", {
            type: "create",
            spec: { operationId: "op-1", scope: { kind: "sandbox-network", projectId: "proj-1", runId: bad } },
          }),
        ).kind,
        "invalid_spec",
      );
    }

    assert.equal(failed(transitionNetwork("creating", { type: "created", id: "   " })).kind, "invalid_spec");
    assert.equal(
      failed(transitionNetwork("active", { type: "connect", target: { role: "proxy", containerId: "" } })).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionNetwork("active", {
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
  });
});

const cleanScanner: OutputScanner = {
  overlapBytes: 16_384,
  scan: () => ({ kind: "clean" }),
};

const baseSandboxSpec: SandboxCreateSpec = {
  operationId: "op-sbx-1",
  scope: { kind: "sandbox", projectId: "proj-1", runId: "run-1", assignmentId: "asgn-1" },
  provider: "claude",
  profileClass: "sandbox-claude",
  image: "sandbox-claude@sha256:0123456789abcdef",
  authMode: "native_isolated",
  workspace: "isolated_clone",
  networkId: "net-1",
  env: { FACTORY_GATEWAY_URL: "http://10.0.0.2:8080" },
};

const baseResourceSpec: ResourceContainerSpec = {
  operationId: "op-res-1",
  scope: { kind: "resource", projectId: "proj-1", resourceId: "postgres-1" },
  image: "postgres@sha256:0123456789abcdef",
  networkId: "net-res-1",
  mounts: [{ relativeSubpath: "data/pg", target: "/var/lib/postgresql/data", readOnly: false }],
  loopbackPorts: [{ containerPort: 5432, hostPort: 15432 }],
  limits: { pids: 256, memoryBytes: 1024 * 1024 * 1024, cpus: 1, shmBytes: 64 * 1024 * 1024 },
};

const normalExit: ContainerExit = { exitCode: 0, oomKillSeen: false, error: null };
const killedExit: ContainerExit = { exitCode: 137, oomKillSeen: true, error: null };

describe("transitionContainer", () => {
  // Why: callers drive sandboxes and resources from creation through startup, exec, wait, stop and removal; idempotent stop on created/exited and wait on exited must preserve state.
  test("advances sandbox and resource lifecycles and keeps idempotent stop and wait transitions", () => {
    assert.equal(
      succeeded(transitionContainer("absent", { type: "create_resource", spec: baseResourceSpec })),
      "creating",
    );

    const creating = succeeded(transitionContainer("absent", { type: "create_sandbox", spec: baseSandboxSpec }));
    assert.equal(creating, "creating");

    const created = succeeded(transitionContainer(creating, { type: "created", id: "ctr-1" }));
    assert.equal(created, "created");
    assert.equal(succeeded(transitionContainer(created, { type: "stop", timeoutMs: 5000 })), "created");

    const starting = succeeded(transitionContainer(created, { type: "start" }));
    assert.equal(starting, "starting");

    const running = succeeded(transitionContainer(starting, { type: "started" }));
    assert.equal(running, "running");
    assert.equal(
      succeeded(transitionContainer(running, { type: "exec", cmd: { argv: ["node", "--version"] } })),
      "running",
    );
    assert.equal(succeeded(transitionContainer(running, { type: "wait" })), "running");

    const stopping = succeeded(transitionContainer(running, { type: "stop", timeoutMs: 5000 }));
    assert.equal(stopping, "stopping");

    const exited = succeeded(transitionContainer(stopping, { type: "exited", exit: normalExit }));
    assert.equal(exited, "exited");
    assert.equal(succeeded(transitionContainer(exited, { type: "wait" })), "exited");
    assert.equal(succeeded(transitionContainer(exited, { type: "stop", timeoutMs: 0 })), "exited");

    const removing = succeeded(transitionContainer(exited, { type: "remove", force: false }));
    assert.equal(removing, "removing");
    assert.equal(succeeded(transitionContainer(removing, { type: "removed" })), "removed");
  });

  // Why: a process that exits before keeper readiness, exits spontaneously while running, or is stopped via cancel_exec must reach exited so fencing and start_failed handling observe termination.
  test("handles starting -> exited before readiness, spontaneous running -> exited, and cancel_exec -> stopping -> exited", () => {
    assert.equal(succeeded(transitionContainer("starting", { type: "exited", exit: killedExit })), "exited");
    assert.equal(succeeded(transitionContainer("running", { type: "exited", exit: killedExit })), "exited");

    const stopping = succeeded(transitionContainer("running", { type: "cancel_exec", execId: "exec-1" }));
    assert.equal(stopping, "stopping");
    assert.equal(succeeded(transitionContainer(stopping, { type: "exited", exit: killedExit })), "exited");
  });

  // Why: unforced remove must refuse running, stopping or uncertain containers rather than orphan live processes, while forced remove tears down every removable state.
  test("enforces force=false vs force=true removal rules across container states", () => {
    for (const quiet of ["created", "exited", "failed"] as const satisfies readonly ContainerState[]) {
      assert.equal(succeeded(transitionContainer(quiet, { type: "remove", force: false })), "removing", quiet);
    }
    for (const liveOrUnknown of ["running", "stopping", "uncertain"] as const satisfies readonly ContainerState[]) {
      assert.equal(
        failed(transitionContainer(liveOrUnknown, { type: "remove", force: false })).kind,
        "invalid_state",
        liveOrUnknown,
      );
    }
    for (const forceRemovable of [
      "running",
      "stopping",
      "created",
      "exited",
      "failed",
      "uncertain",
    ] as const satisfies readonly ContainerState[]) {
      assert.equal(
        succeeded(transitionContainer(forceRemovable, { type: "remove", force: true })),
        "removing",
        forceRemovable,
      );
    }
  });

  // Why: transport timeouts during any mutating step enter uncertain until reconciled by operation ID, while definitive daemon errors enter failed immediately.
  test("moves in-flight states to uncertain or failed on fail, and resolves uncertain via reconcile", () => {
    assert.equal(succeeded(transitionContainer("validating", { type: "created", id: "ctr-1" })), "created");
    for (const inFlight of [
      "validating",
      "creating",
      "starting",
      "stopping",
      "removing",
    ] as const satisfies readonly ContainerState[]) {
      assert.equal(
        succeeded(transitionContainer(inFlight, { type: "fail", error: ioError, uncertain: true })),
        "uncertain",
        inFlight,
      );
      assert.equal(
        succeeded(transitionContainer(inFlight, { type: "fail", error: ioError, uncertain: false })),
        "failed",
        inFlight,
      );
    }

    for (const observed of ["absent", "created", "running", "exited", "failed"] as const) {
      assert.equal(succeeded(transitionContainer("uncertain", { type: "reconcile", observed })), observed);
    }
  });

  // Why: out-of-order events such as exec on non-running containers, start after running, reconcile outside uncertain, or operations on removed containers must fail closed as invalid_state.
  test("rejects unlisted container state and event pairs with invalid_state", () => {
    const unlisted: readonly (readonly [ContainerState, ContainerEvent])[] = [
      ["absent", { type: "start" }],
      ["absent", { type: "remove", force: true }],
      ["creating", { type: "start" }],
      ["created", { type: "exec", cmd: { argv: ["true"] } }],
      ["created", { type: "wait" }],
      ["starting", { type: "exec", cmd: { argv: ["true"] } }],
      ["starting", { type: "remove", force: true }],
      ["running", { type: "start" }],
      ["running", { type: "reconcile", observed: "running" }],
      ["stopping", { type: "exec", cmd: { argv: ["true"] } }],
      ["exited", { type: "exec", cmd: { argv: ["true"] } }],
      ["exited", { type: "start" }],
      ["removing", { type: "remove", force: true }],
      ["removed", { type: "remove", force: true }],
      ["removed", { type: "create_sandbox", spec: baseSandboxSpec }],
      ["failed", { type: "start" }],
    ];
    for (const [state, event] of unlisted) {
      const error = failed(transitionContainer(state, event));
      assert.equal(error.kind, "invalid_state", `${state} + ${event.type}`);
      if (error.kind === "invalid_state") {
        assert.equal(error.actual, state);
        assert.match(error.expected, /^(absent|creating|created|starting|running|stopping|exited|removing|uncertain)/);
      }
    }
  });

  // Why: trust-boundary rules (mandatory OutputScanner under token_in_sandbox_exception, token env isolation, no host network or socket mounts) and pure spec invariants must fail closed before any daemon call.
  test("enforces policy_violation and invalid_spec guards on sandbox, resource and runtime events", () => {
    // token_in_sandbox_exception requires an OutputScanner, and restricts CLAUDE_CODE_OAUTH_TOKEN to sandbox-claude.
    assert.equal(
      failed(
        transitionContainer("absent", {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, authMode: "token_in_sandbox_exception" },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      succeeded(
        transitionContainer("absent", {
          type: "create_sandbox",
          spec: {
            ...baseSandboxSpec,
            authMode: "token_in_sandbox_exception",
            outputScanner: cleanScanner,
            env: { ...baseSandboxSpec.env, CLAUDE_CODE_OAUTH_TOKEN: "placeholder" },
          },
        }),
      ),
      "creating",
    );
    assert.equal(
      failed(
        transitionContainer("absent", {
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
        transitionContainer("absent", {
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

    // Host network mode and *.sock mounts on resource containers are policy violations.
    assert.equal(
      failed(
        transitionContainer("absent", {
          type: "create_resource",
          spec: { ...baseResourceSpec, networkId: "host" },
        }),
      ).kind,
      "policy_violation",
    );
    assert.equal(
      failed(
        transitionContainer("absent", {
          type: "create_resource",
          spec: {
            ...baseResourceSpec,
            mounts: [{ relativeSubpath: "docker.sock", target: "/var/run/docker.sock", readOnly: false }],
          },
        }),
      ).kind,
      "policy_violation",
    );

    // Pure invalid_spec checks across create_sandbox, create_resource, created, exec, cancel_exec and stop.
    assert.equal(
      failed(
        transitionContainer("absent", {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, operationId: "../bad" },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer("absent", {
          type: "create_sandbox",
          spec: { ...baseSandboxSpec, limits: { pids: 0 } },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(
      failed(
        transitionContainer("absent", {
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
        transitionContainer("absent", {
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
        transitionContainer("absent", {
          type: "create_resource",
          spec: { ...baseResourceSpec, loopbackPorts: [{ containerPort: 70_000 }] },
        }),
      ).kind,
      "invalid_spec",
    );
    assert.equal(failed(transitionContainer("creating", { type: "created", id: "" })).kind, "invalid_spec");
    assert.equal(failed(transitionContainer("running", { type: "exec", cmd: { argv: [] } })).kind, "invalid_spec");
    assert.equal(failed(transitionContainer("running", { type: "cancel_exec", execId: "" })).kind, "invalid_spec");
    assert.equal(failed(transitionContainer("running", { type: "stop", timeoutMs: -1 })).kind, "invalid_spec");
  });
});
