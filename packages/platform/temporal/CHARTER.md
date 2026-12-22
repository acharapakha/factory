---
kind: platform
name: temporal
purpose: Temporal routing, scoped project clients, typed dispatch sink, and worker creation.
imports: [contracts]
external:
  - { name: "@temporalio/activity", verdict: direct, reason: Read activity context info for route verification }
  - { name: "@temporalio/client", verdict: direct, reason: Temporal client and namespace registration calls }
  - {
      name: "@temporalio/common",
      verdict: direct,
      reason: Non-retryable ApplicationFailure mapping for contract and route refusals,
    }
  - { name: "@temporalio/worker", verdict: direct, reason: Create Temporal workers and activity interceptors }
---

# platform-temporal (platform)

Owns per-project Temporal routing, namespace provisioning, scoped project clients, the contract-checked dispatch sink, and worker creation for control and host queues.

## Boundary

- **Owns:** route derivation (`proj-<projectId>`, local workflow IDs, `control` and `run.<hostId>` queues), route and payload identity verification, `ensureProjectNamespace`, `clientFor`, `dispatchSink`, `createWorkers`, and the activity route/contract guard interceptor.
- **Does not own:** workflow or activity implementations (features), outbox polling or retries (relay), database connections, or workflow bundle allowlists (boundaries tooling).
- **May import:** `contracts` (including `./temporal`) and the official Temporal TypeScript SDK packages.

## Interface

- `assertNamespaceMode(mode)`: accepts `"per_project"`, refuses `"shared"` and unknown values.
- `projectNamespace(projectId)`, `workItemWorkflowId(itemId)`, `runWorkflowId(runId)`, `humanStepWorkflowId(stepId)`, `reconcilerWorkflowId(projectId)`.
- `buildRoute(target)` and `verifyRoute(route, expected)`: derive and check immutable per-project routes with no fallback namespace.
- `ensureProjectNamespace(connection, projectId, options?)`: idempotently registers `proj-<projectId>` and verifies it is registered.
- `clientFor(connection, projectId, options?)`: returns a project-scoped client that verifies route, queue, namespace and payload IDs on every `start`, `signal`, `signalWithStart`, `update`, `describe` and `result`.
- `dispatchSink(resolveClient)`: dispatches only declared contracts (`signal`, `update`, `start`) after contract schema validation and route/ID verification; rejects undeclared contracts or invalid inputs with `DispatchContractError` before contacting Temporal.
- `createWorkers(config)`: creates verified control (`control`) and host (`run.<hostId>`) workers using `registerActivities`, activity route/contract interceptors, checked workflow bundles, and optional pinned deployment versioning (`factory-worker`). Refuses `"shared"` mode and duplicate registrations.

## State

None in memory beyond the live worker and client handles returned to callers.
