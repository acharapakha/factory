---
kind: platform
name: temporal
purpose: Temporal routing, scoped project clients, read-only inspection, typed dispatch sink, and worker creation.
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
  - { name: "@temporalio/workflow", verdict: direct, dev: true, reason: Workflows of the live test }
  - { name: yaml, verdict: direct, dev: true, reason: Read the contract schemas that the places table is compared with }
---

# platform-temporal (platform)

Owns per-project Temporal routing, namespace provisioning, scoped project clients, read-only project and server inspection, the contract-checked dispatch sink, and worker creation for control and host queues.

## Boundary

- **Owns:** route derivation (`proj-<projectId>`, canonical workflow IDs, the `control` and `run.<hostId>` queues), the declared places where each contract names its project and workflow, `ensureProjectNamespace`, `clientFor`, `inspectProject`, `inspectTemporal`, `dispatchSink`, `createWorkers`, `runWorkers`, and the guard that runs before every activity.
- **Does not own:** workflow or activity implementations (features), outbox polling or retries (relay), database connections, or workflow bundle allowlists (boundaries tooling).
- **May import:** `contracts` (including `./temporal`) and the official Temporal TypeScript SDK packages.

## Interface

- `assertNamespaceMode(mode)`: accepts `"per_project"`, refuses `"shared"` and unknown values.
- `buildRoute(target)`: the one route of a work item, run, human step or reconciler. `verifyRoute(route)` derives a stored route again from its project and workflow ID, refuses any difference, and returns its target. All workflows use the `control` queue.
- `ensureProjectNamespace(connection, projectId, options?)`: idempotently registers `proj-<projectId>` and verifies it is registered.
- `clientFor(connection, projectId, options?)`: a client that holds only its project's namespace. It copies every input first, then checks and sends that copy. Before every call it checks the route, that the contract is declared for that workflow, and the IDs at the contract's declared places. An Update uses the command's `commandKey` as its Update ID. When no result comes before the deadline (`updateTimeoutMs`) the outcome is `uncertain`, and sending the same command again returns the result without applying it twice. Read-only calls (`namespaceState`, `listRunning`, `inspect`) check whether `proj-<projectId>` is registered, read all pages of running workflows in that namespace, and inspect exact canonical workflow routes with running and closed histories across continue-as-new runs.
- `inspectProject(connection, request, options?)` and `inspectTemporal(address, requests, options?)`: read-only inspection of one or more projects' namespaces, all pages of their running workflows, and exact canonical workflow routes without starting, signalling or ending any workflow. Reports `missing_namespace` when Temporal confirms `proj-<projectId>` does not exist, refuses malformed or foreign routes before contacting Temporal, and rejects when Temporal cannot be asked or a namespace is not registered.
- `connectProject(address, projectId)`: that client on a connection of its own, and `serveBuild`, which makes new workflows start on this worker's build. A server that doesn't accept the build within a minute is given up, and the error says what to do.
- `dispatchSink(resolveClient)`: sends only declared contracts whose stored input is valid. An undeclared contract, an unknown intent kind or an invalid input is a `DispatchContractError` before Temporal is contacted.
- `createWorkers(config)`: control and host workers. Refuses `"shared"` mode, duplicate queues, an empty activity list and an activity declared for the other role. A registration may name what the workflows call on its queue (`calls`); a missing one is refused by name. Control workers can be pinned to a build (`factory-worker`); host workers are never versioned. When one worker fails, or `fail(error)` is called, the group stops the others and `run` rejects with the first error, after 10 seconds at the latest. A worker whose server is gone can still run then, so the caller must end the process. A normal stop has no limit.
- `runWorkers(address, config, onReady?)`: the life of a worker process, from the checks to the closed connection. `onReady` is called once, when every worker is connected. When it fails, that is a failure of the group. `bundleWorkflows(path)` makes the workflow bundle.
- The activity guard checks namespace, queue, the calling workflow's ID and type, and the payload's IDs. It also makes the SDK's client unavailable to the activity. That is a guard against mistakes in our own code, not a security boundary: the SDK still holds the client.

## Limits

- Some contracts name no project, or name a run but not the item that receives it. The guard can compare only what the contract names; the namespace separates the projects.
- Promotion workflows have no canonical ID yet, and no reconciler workflow exists, so activity calls from either are refused, and so are contracts that only promotion uses.
- The checks run in our own processes. A Temporal server without authorization lets any process that reaches it use every namespace.

## State

None in memory beyond the live worker and client handles returned to callers.

### Stored delivery

`outboxSink(client)` adapts a project client's checked dispatch sink to `check(row)` and `dispatch(row)`. The target is the local item, step or run ID. The contract is the input schema URN. Owner Updates require the command key as the dedupe key. The two snapshot receivers share a schema, so specify the declared signal in `preconditions.signal`. For bound intake, store the initial item input in `preconditions.start` and the intake signal in `payload`. The sink checks both before a single `signalWithStart`. The workflow owns graph and admission decisions.

Starts reject reuse of a closed workflow ID within Temporal retention. Signals use the outbox UUID for request deduplication and carry it in the sender identity. On retry the scoped client searches history, following continue-as-new predecessors, and retrieves an accepted Update from its original run. An unavailable predecessor leaves the outcome uncertain. Keep histories for the entire retry horizon.

`target_not_found` answers a delivery whose workflow is closed or unknown to the server. No permission, a bad argument and a missing namespace are `target_rejected`. `inspect(target)` says whether the workflow of an item or a run is `open`, `closed` or `missing`, and names the runs that a closed item started; on `clientFor`, `inspect(route)` also returns execution details and started child workflow IDs from both running and closed histories. Both reject when the server can't be asked. `missing` proves less than `closed`: a server that was emptied, and another server, know no workflow either.
