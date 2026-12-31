---
kind: platform
name: temporal
purpose: Temporal routing, scoped project clients, read-only inspection, typed dispatch sink, and worker creation.
imports: [contracts]
entries: [".", "./heartbeat"]
external:
  - { name: "@temporalio/activity", verdict: direct, reason: Activity route verification and heartbeats }
  - { name: "@temporalio/client", verdict: direct, reason: Temporal client and namespace registration calls }
  - {
      name: "@temporalio/common",
      verdict: direct,
      reason: Non-retryable ApplicationFailure mapping for contract and route refusals,
    }
  - {
      name: "@temporalio/worker",
      verdict: direct,
      reason: "Create Temporal workers, activity interceptors and injected workflow sinks",
    }
  - { name: "@temporalio/workflow", verdict: direct, dev: true, reason: Workflows of the live test }
  - { name: yaml, verdict: direct, dev: true, reason: Read the contract schemas that the places table is compared with }
---

# platform-temporal (platform)

Owns per-project Temporal routing, namespace provisioning, scoped project clients, read-only project and server inspection, the contract-checked dispatch sink, and worker creation for control and host queues.

## Boundary

- **Owns:** route derivation (`proj-<projectId>`, canonical workflow IDs, the `control` and `run.<hostId>` queues), the declared places where each contract names its project and workflow, `ensureProjectNamespace`, `clientFor`, `inspectTemporal`, `dispatchSink`, `createWorkers`, `runWorkers`, and the guard that runs before every activity.
- **Does not own:** workflow or activity implementations (features), outbox polling or retries (relay), database connections, or workflow bundle allowlists (boundaries tooling).
- **May import:** `contracts` (including `./temporal`) and the official Temporal TypeScript SDK packages.

## Interface

`pipeline.readRound.v1` runs on the control queue and reads the item in the workflow's project.

- For activities scheduled with a heartbeat timeout, `alive(work)` from `./heartbeat` sends a heartbeat immediately and every ten seconds until the work ends.
- `assertNamespaceMode(mode)`: accepts `"per_project"`, refuses `"shared"` and unknown values.
- `buildRoute(target)`: the one route of a work item, run, human step or reconciler. `verifyRoute(route)` derives a stored route again from its project and workflow ID, refuses any difference, and returns its target. All workflows use the `control` queue.
- `ensureProjectNamespace(connection, projectId, options?)`: idempotently registers `proj-<projectId>` and verifies it is registered.
- `clientFor(connection, projectId, options?)`: a client that holds only its project's namespace. It copies every input first, then checks and sends that copy. Before every call it checks the route, that the contract is declared for that workflow, and the IDs at the contract's declared places. An Update uses the command's `commandKey` as its Update ID. When no result comes before the deadline (`updateTimeoutMs`) the outcome is `uncertain`, and sending the same command again returns the result without applying it twice.
- The client's `query` asks the latest open execution, and answers null when none is open.
  `outboxSink(client).ask` does so for an item.
- The client's `position` says where the latest open execution stands: its run ID and the length of its history.
  It answers null while an activity or a workflow task is under way.
  `endAt` terminates exactly that execution when its history still has that length, its earlier history is available, no child is pending but those that the caller names as closed and the caller confirms all that it ever started, and otherwise changes nothing.
  Temporal can't tie a termination to the history, so the instant between the last check and the termination stays open.
  A message and the end exclude each other within one client: `endAt` declines while a signal or an Update is on its way to that workflow, and a message that comes during the end is refused before it is sent, so its sender tries again.
  All senders to a workflow that `endAt` may end must therefore share one client, as they do in the project's one worker.
  `outboxSink(client).position` and `endWait` do so for an item.
- `inspectTemporal(address, requests, options?)` checks each project's namespace, lists every page of running workflows and reads the histories of exact routes across continue-as-new runs. It validates copied routes before connecting. Only a failure naming the requested namespace establishes `missing_namespace`. An `incomplete` project names the failed read and keeps earlier observations, including children found before a missing predecessor. The pass never starts, signals or ends a workflow.
- `connectProject(address, projectId, clock?)` gives that client a connection of its own and `serveBuild`, which makes new workflows start on this worker's build.
  It also moves running workflows pinned by older workers to automatic upgrades.
  A server that doesn't accept the build within a minute is given up, and the error says what to do.
  The optional clock supplies the deadline signal and retry wait.
- The local offline operator uses `connectProject` to inspect exact workflow histories and terminate their confirmed execution IDs within that project.
- `dispatchSink(resolveClient)`: sends only declared contracts whose stored input is valid. An undeclared contract, an unknown intent kind or an invalid input is a `DispatchContractError` before Temporal is contacted.
- `createWorkers(config)`: control and host workers.
  Refuses `"shared"` mode, duplicate queues, an empty activity list, an activity declared for the other role, and workflow sinks on a host worker.
  A registration may name what the workflows call on its queue (`calls`).
  A missing one is refused by name.
  Versioned control workers use the `factory-worker` deployment and default to automatic upgrades.
  Control workers may register optional injected workflow `sinks` (`InjectedSinks`, `WorkerSinks`).
  Host workers are never versioned and run no workflows.
  When one worker fails, or `fail(error)` is called, the group stops the others and `run` rejects with the first error, after 10 seconds at the latest.
  A worker whose server is gone can still run then, so the caller must end the process.
  A normal stop has no limit.
- `runWorkers(address, config, onReady?)`: the life of a worker process, from the checks to the closed connection. `onReady` is called once, when every worker is connected. When it fails, that is a failure of the group. `bundleWorkflows(path)` makes the workflow bundle.
- The activity guard checks namespace, queue, the calling workflow's ID and type, and the payload's IDs. It also makes the SDK's client unavailable to the activity. That is a guard against mistakes in our own code, not a security boundary: the SDK still holds the client.

### Workflow observations

A control worker whose workflows make no sink calls needs no sink registrations. When adding a `proxySinks` call, register a no-op for that method on workers where recording is disabled. Temporal logs missing methods as errors, even during replay.

A sink must only put approved fields into memory. Bind it to one project and check the workflow identity. The recorder bounds its own buffer and drops observations when full. The worker calls the sink synchronously, ignores its return value and reports only `workflow_sink_failed` on a throw or rejection.

Observations can be missing or repeated, even with replay delivery off. Give each observation its own deterministic key within the project. Count identical repeats once and treat conflicting values for one key as unknown.

## Limits

- Some contracts name no project, or name a run but not the item that receives it. The guard can compare only what the contract names; the namespace separates the projects.
- Promotion workflows have no canonical ID yet, and no reconciler workflow exists, so activity calls from either are refused, and so are contracts that only promotion uses.
- The checks run in our own processes. A Temporal server without authorization lets any process that reaches it use every namespace.

## State

None in memory beyond the live worker and client handles returned to callers.

### Stored delivery

`outboxSink(client)` adapts a project client's checked dispatch sink to `check(row)` and `dispatch(row)`. The target is the local item, step or run ID. The contract is the input schema URN. Owner Updates require the command key as the dedupe key. The two snapshot receivers share a schema, so specify the declared signal in `preconditions.signal`. For bound intake, store the initial item input in `preconditions.start` and the intake signal in `payload`. The sink checks both before a single `signalWithStart`. The workflow owns graph and admission decisions.

Starts reject reuse of a closed workflow ID within Temporal retention except for recovery of the exact closed item execution.
Signals use the outbox UUID for request deduplication and carry it in the sender identity.
On retry the scoped client searches history, following continue-as-new predecessors, and retrieves an accepted Update from its original run.
An unavailable predecessor leaves the outcome uncertain.
For a whole-item cancel only, a closed latest execution with a missing predecessor returns `target_not_found` so the relay can inspect the item and runs.
Keep histories for the entire retry horizon.

`target_not_found` answers a delivery whose workflow is closed or unknown to the server. No permission, a bad argument and a missing namespace are `target_rejected`. `inspect(target)` says whether the workflow of an item or a run is `open`, `closed` or `missing`, and names the runs found in a closed item's history. An open workflow needs only Describe. `missing` proves less than `closed` because an emptied server or another server knows no workflow either.

A closed item with a missing predecessor gives `incomplete` and the runs found in the retained history. Even after retention, an earlier child may still run without a database record. Truncated or inconsistent history fails the inspection.
