---
kind: ports
name: ports
purpose: The contracts in front of every replaceable external product, one entry point per port, with conformance suites.
owner: core
imports: []
external: []
entries:
  - ./artifact-store
  - ./artifact-store/conformance
  - ./attach-view
  - ./attach-view/conformance
  - ./client-auth
  - ./client-auth/conformance
  - ./step-up
  - ./step-up/conformance
  - ./secret-store
  - ./secret-store/conformance
  - ./worker-runtime
  - ./worker-runtime/conformance
  - ./container-runtime
  - ./container-runtime/conformance
  - ./work-source
  - ./work-source/conformance
  - ./code-host
  - ./code-host/conformance
  - ./comms
  - ./comms/conformance
  - ./test-runner
  - ./test-runner/conformance
  - ./workspace
  - ./workspace/conformance
  - ./connector-resolver
---

# ports (module)

The typed contracts the factory uses for any product a user might swap: trackers, code hosts, chat, knowledge stores, agent runtimes, decision models, container runtimes, secret stores and the rest. Each port has a conformance suite every connector must pass. It exists so a feature's value never depends on which product a project uses.

## Boundary

- **Owns:** port interfaces, their capability declarations, their error unions, their conformance suites.
- **Does not own:** any implementation (connectors), the choice of connector (apps register, settings bind).
- **May import:** nothing at run time, with no runtime dependencies (C2).
  Each port is its own entry point, with no barrel.
  Conformance suites are dev-only and use Bun's test API and Node's built-in modules.
  The cases shared with `scripts/check-connector.ts` use only Node's built-in modules and the port.
  That script is dev-only too and may use Node's built-in modules.
  The command line program starts it as a process of its own for a user who develops a connector, and never imports it.
  The examples in `guide/` take only types from the ports and may use Node's built-in modules.

## Interface

- `./artifact-store` exposes the `ArtifactStore` port for per-project, content-addressed binary artifacts keyed by `sha256:<64 lowercase hex>` under a lowercase RFC 9562 project UUID. `put` writes privately, checks the digest (and optional expected digest) and publishes atomically; `get` re-verifies the digest on read; `has` checks presence without exposing another project's bytes. Deletion is omitted.
- `./artifact-store/conformance` exports `artifactStoreConformance(label, open)`, covering capabilities, health, binary and empty round-trips, expected-digest verification, absent reads, cross-project isolation for identical digests, invalid project/digest refusal, and concurrent puts.
- `./attach-view` exposes `AttachView`.
  A host starts a private view, appends validated activity metadata and opens read-only terminals under a continuously verified grant.
  A command update replaces the previous command and its output or explains why they cannot be shown.
  The connector must keep untrusted command and output text on marked, bounded lines separate from the viewer’s own facts.
  Handles are local.
  Close and stop are idempotent.
- `./attach-view/conformance` registers `attachViewConformance(label, open)` with synthetic grants, test terminals and a fake clock.
  It checks isolation, bounded display, input rejection, renewal and teardown.
- `./client-auth` authenticates a request-bound client and returns its verified principal, `unauthenticated`, or `unavailable`. The caller binds the principal type.
- `./client-auth/conformance` exposes `clientAuthConformance(label, open, samples, validatePrincipal)`.
  `clientAuthCases(open, samples, validatePrincipal)` returns the same cases for checking faulty bindings.
  It checks human, delegated and run-origin identity, owner verification, missing and revoked logins, invalid stored records, expiry on one login with an injected clock, store outages, and bearer-token disclosure in results, errors and output.
- `./step-up` exposes the `StepUp` port for one authenticated owner. `capabilities()` identifies the connector and `health()` checks readiness without changing owner state.
  - `challenge(approvalId, aggregateDigest, session?)` returns a challenge ID on success. `verify(challengeId, code, expectedDigest)` returns a `StepUpRef` bound to that challenge, approval and digest. Both use `StepUpResult`. No answer or seed leaves the port.
  - The method `yes` says that no code was asked for. It proves the owner's login, not that a person answered. A connector for it has nothing to guess and counts no failures, so the conformance suite and the next rule are for codes.
  - Wrong answers, replays and digest mismatches count across all challenges. `attemptsLeft` reports the owner's remaining attempts. The fifth consecutive failure closes all challenges and locks the owner for fifteen minutes. Only that call signals an owner notice. Success or lock expiry resets the count.
  - Challenges expire after five minutes. Opening a challenge closes all expired challenges, and the older one of the same session for the same approval. A wall clock correction cannot extend a challenge or alter the lock duration. Issue and verification serialize across the owner. Only the winning answer spends a credential.
- `./step-up/conformance` exposes `stepUpConformance(label, open, { validCode, otherCode, seed })`. Each case gets a fresh binding with a controlled clock and two distinct valid answers. The suite checks races, read-only health and disclosure of either answer or the fixture seed in results, errors and output.
- `./secret-store`: the `SecretStore` port.
  - `capabilities()` declares the port, the connector and `atomicPut: true`; `health()` reports `ok` or `unavailable` with a reason that names no value.
  - `get(name)` returns the whole value as a `Secret`.
  - `put(name, value)` replaces the value atomically: a reader or a crash sees the old value or the new one, and racing calls leave exactly one of theirs.
  - `list()` returns every name, sorted, never a value.
  - Each returns a result whose error is the `SecretStoreError` union: `invalid_name`, `not_found`, `insecure`, `io`, `unsupported`. No error carries a value.
  - Names follow `SECRET_NAME`: lower-case segments joined by `/`, none empty, hidden, `.` or `..`. Names are not secret.
  - A `Secret` gives its value only through `reveal()` (bytes) and `revealText()`; `String()`, template literals and `util.inspect` print exactly `SECRET_PLACEHOLDER`, and `JSON.stringify` prints it as a JSON string.
  - The result type repeats kernel's `Result` shape, since ports have no runtime dependencies; a shared port result type is a later change.
- `./secret-store/conformance`: `secretStoreConformance(label, open)` registers the suite every secret-store connector must pass, given a factory for a fresh, empty store. It covers round trips, replacement, `not_found`, sorted name-only listing, the name grammar (including NUL, backslash and over-long names), racing puts, a get racing puts, exact placeholders, capabilities, health, and that no value leaks as text, hex, base64 or bytes into output, results or errors.
- `./worker-runtime`: the `WorkerRuntime` port, one provider's agent run as a session, one turn at a time.
  - `RuntimeValues` names the wire values the port carries and does not define (project, assignment, fence, labels, references, request identity, account, quota, capability and probe projections, session reference). The feature and each connector bind them to the generated `contracts` types (`testkit` proves one binding); the port copies no schema.
  - `WorkerRuntime<V>`: `provider`, an optional `quietMs` (how long the program can work without any event before it counts as stuck, which can only lengthen the host's limit), `capabilities()`, `health()` (`ready` or `unavailable` with a safe check ID), optional `probe(input)` (absent when no check is needed), `start(spec)`, `resume(ref, spec)` and an optional `pollQuota(account)`. `start` and `resume` send nothing to the model.
  - `SessionHandle<V>`: `turn(input)` yields `RuntimeEvent`s, `interrupt(reason)` and `close()`.
    A handle takes one turn and a second `turn` fails closed.
    `interrupt` and `close()` repeat harmlessly.
    The optional `unsent()` is true only when it is certain that nothing of the input left.
    The optional `unread()` is true once part of the program's output was not read or not understood.
    The optional `processInfo()` identifies the observed child and says whether it has exited.
    The optional `pauseForRemark()` asks the writer's invocation to yield while its output is still drained and checked.
    Before opening the turn, the host can call `measureUsage` for cumulative snapshots of that invocation and an opaque checkpoint for `WorkerRuntime.readUsage`.
    The invocation’s final usage event supersedes its running counts.
  - `RuntimeEvent`: `session.started` first, then `working`, `assistant.text`, paired `tool.requested` and `tool.completed`, `usage` (an unreported count is absent, never zero), `rate_limit_observed`, and exactly one terminal event last: `turn.completed`, `turn.limit` or `error`; a refusal before the session opens is a lone `turn.limit` or `error`. Details are fixed codes (`REASON_CODE`), never raw output.
  - An `assistant.text` with `dropped` is no part of the answer.
    Texts and tool calls with the same `message` belong to one message, and a text without it is a whole message, unless the connector declares `fragmentedText`.
    An empty text says that a message was there without words.
    A text with `commentary` was marked by the provider as said during the work, so it is no final answer.
    The host only searches a `dropped` text for protected values.
    After a stop that text can come before `session.started`.
  - `working` carries only its type. It tells the silence watch that the model is working, even while the connector holds its words. Provider retries and unknown lines never count.
  - `RuntimeFault(errorClass, reason)` is the only failure a method throws before streaming; classes are `transient`, `auth`, `adapter_incompatible` and `fatal`.
- `ProviderConnector.open` constructs a host runtime from the program, profile, tool names and profile bindings.
  A host runtime may implement `restore(ref, spec)` to continue a conversation from a reference checkpointed by the trusted runner.
  Restore checks the reference against the current spec and program before returning a handle with the current tools and token.
  A connector whose program reports cumulative usage can include its counters in the reference.
  Its `runToken` first waits for the binding and gives back a function that checks and releases the token.
  `pins` identifies the installed program and settings, and `sessionRef` binds a native session to the project, assignment, prompt and the program identity it started with.
- `ProviderConnector.prices` optionally supplies published model rates, their source and the date they were checked.
- `ProviderConnector.ask` optionally asks a fast model once and returns its answer or nothing on failure.
  The question runs without tools, a run token or a stored session, and its text travels outside process arguments.
  Both `ask` and `chat` can report a fixed failure kind through the question's optional callback.
- `ProviderConnector.chat` optionally continues a closed question and reports the model and counts for this invocation.
  Without a model it takes the one of `ask`.
  Only the server keeps its opaque continuation, or the runner until the turn ends.
- `./worker-runtime/conformance`: `workerRuntimeConformance(label, open)` registers the suite every worker-runtime connector must pass, given a factory for a runtime over synthetic pipes (`ConformanceRuntime`: the runtime, a spec, a session reference, a turn input, `play(scenario)` to arm what the next launch delivers, `launches()`, `running()` for processes not yet stopped, `launchEntered()` so a case can act during a launch without sleeping). It covers event order, content-free `working` events and one terminal, frames split at every byte, a limit (before or after the session opens), a second result, a resume with another native ID, an unpaired tool result, denied and failed tool calls, deceptive text, an unknown frame, bytes that are not UTF-8, a truncated stream, a failed exit after a result, no launch on start or resume, a single-use handle, no turn after close, breaking out of the iteration, interrupt and close, cancel during launch, and provider, health and capabilities. `workerRuntimeCases(open)` gives the same cases one by one and `orderProblem(events)` the order check, so tests can show a faulty runtime fails. Size limits (a frame, a turn, standard error) are not covered here: their cases come with the first connector, which has the real decoder and pipes they measure.
- `./container-runtime`: the `ContainerRuntime` port for isolated agent sandboxes and project-scoped resource containers, plus pure lifecycle machines.
  - `capabilities()` declares the port, connector, isolation model (`oci_container` or `microvm`) and supported security controls (`isolatedGateway`, `seccomp`, `appArmor`, `exec`, `resourceContainers`); `health()` reports live engine and security readiness or `unavailable`.
  - A sandbox with `temporaryHome: true` gets a bounded in-memory home.
  - A sandbox can't be given a provider login: the specification has no field for one, the only image is `sandbox-base`, and any variable outside the allowlist is refused by name.
  - Scoped operations require full `OwnershipScope` (`ContainerScope` for sandboxes and resources; `NetworkScope` for sandbox and resource networks) and safe identifiers (`SAFE_ID`), with operation-ID reconciliation (`reconcileNetwork`, `reconcileContainer`) and authoritative orphan cleanup (`listManaged`, `reapOrphans`).
  - `ContainerRuntime` covers image inspection, isolated network lifecycle (`createNetwork`, `inspectNetwork`, `connectNetwork`, `disconnectNetwork`, `removeNetwork`), separate `createSandbox` and `createResource` methods, `start`, streaming `exec` (with `OutputScanner` for exact secret blocking and confirmed `cancel`), `wait`, `stop`, `remove`, `inspect` and resource-only `logs`.
  - Every fallible call returns `ContainerRuntimeResult<T>` over the closed `ContainerRuntimeError` union; `ContainerExit` reports exit codes and sticky `oomKillSeen` without signal names.
  - `transitionNetwork(state, event)` and `transitionContainer(state, event)` are pure state-transition functions for `NetworkState` and `ContainerState`, failing closed with `invalid_state`, `invalid_spec`, `policy_violation` or `not_found`.
- `./container-runtime/conformance`: `containerRuntimeConformance(label, open)` registers the black-box conformance suite every container-runtime connector must pass, given a factory for a fresh runtime fixture. It covers capabilities, live health and isolated-gateway readiness, isolated network lifecycle and in-use refusal (including stopped attachments), operation-ID reconciliation and duplicate-create refusal (including colliding joined-name scopes for networks and containers), sandbox and resource lifecycles with resource isolation, fixture-synchronized log readiness and hardening read-back (before and after start), fast stop right after start, immediate exit as `start_failed`, sandbox `logs` returning `unsupported`, exec out-of-memory attribution, harness config restoration across exec turns, confirmed exec cancellation, frame-driven sliding-window output scanning (every 2-frame split, 3-frame splits, stderr splits, secrets longer than fixed overlaps, over-window buffers, per-exec scanner overrides, and fixed-text `scan_unavailable` fail-closed), full ownership-scope refusal on every operation, authoritative orphan reaping (exact cutoff boundary and running protected containers staying running), lost-reply recovery (committed and uncommitted), and diagnostic canary redaction. What the suite does not prove:
  - Engine-specific kernel enforcement details (actual seccomp, AppArmor, cgroup or firewall rules beyond what the fixture's `verifyHardening` and `probeUpstreamDns` probes execute).
  - Live resource-limit enforcement under CPU, memory or PID pressure (only spec validation and OOM attribution via `triggerOom` are checked).
  - Concurrency races or daemon crash recovery beyond the injected single-operation faults.
  - Arbitrary live socket/pipe fragmentation, streaming backpressure, or incremental-flush latency (the suite verifies deterministic `emitFrames` boundaries and intact over-window delivery, not whether a connector streams incrementally vs buffering).
  - Secret redaction for encodings outside the checked canary forms, binary or non-UTF-8 byte splits across chunks, or leaks inside container images and persistent volumes.
  - Engine-specific name truncation or case-folding collisions outside the checked joined-name scope collisions.
  - Cross-instance or multi-host isolation (every case runs against a single connector instance).
- `./work-source`: the `WorkSource` effect port for issue trackers.
  - `WorkSourceConnector` describes the plain `connector` export from an own tracker's `index.ts`.
    Its `id` matches the folder name and the project's `connector` setting.
    Its `title` names the tracker and `open({ connectorInstanceId, allowedTeamIds, secret })` returns the work source.
    The optional `find(query, { secret })` returns the team and its settings, suggested matches or a lookup refusal before a project has an allowlist.
    The optional `readTeams({ connectorInstanceId, allowedTeamIds, secret })` reads names by ID in that workspace and omits unreadable teams.
    The async `secret(name)` reads a login stored for that connector.
  - `capabilities()` declares webhook, polling, client-supplied ID, per-revision authorship, blocking-relation and milestone support.
    The optional `effectDeclarations()` declares the five write effect classes.
    `health()` reports workspace readiness without secret values.
  - `render(destination, payload, labels)` deterministically renders and canonicalizes the complete dispatched fields (including `title`) under monotonic provenance labels, sanitizes or rejects unsafe constructs for untrusted-and-sensitive content, and embeds canonical markers; `liveFacts(target)` reads uncached `teamVisibility`, `audience` and `integrations`, failing closed to `"unknown"`.
  - Reads (`getIssue`, `listIssues`, `listWorkflowStates`) enforce allowed-team scope (`not_found` across teams), map the seven `WorkflowStateCategory` values (failing closed on unknown categories), and emit per-revision `ObjectAuthorshipEvidence`.
  - Full issue snapshots include the ticket's HTTPS page address when the tracker supplies one.
  - `listQueue()` gives the open tickets of the allowed teams that are to do or in progress, each with its link, priority, age and the state of every ticket it waits for (`open`, `closed`, `cancelled` or `unknown`, never a guess), and the number of those in triage and backlog.
    The list and the number each say whether they are complete.
    Source IDs accompany ticket keys when the tracker supplies them.
    A dependency can be in another team.
    With source IDs supplied to `listQueue`, return direct observations of those tickets in the allowed teams within the existing read budget.
    Use unknown for an unsuccessful lookup and omit an ID when its lookup was skipped.
    When rotating lookups, report the number of queue reads in a cycle with the observations.
    `labels` holds the names of all the ticket's labels as untrusted text.
    It is absent if the tracker doesn't give them or cut the list.
  - For automatic choice, `QueueReader` names its instance, includes each ticket's source revision in the queue and supplies `getIssueFacts(ids)` in one tracker answer without ticket text or comments. A missing or out-of-scope issue refuses the batch.
    An optional `getBlockerStates(ids)` reads only identity and completion for accessible blockers in that instance, including other teams.
    It omits inaccessible blockers and gives no authorization to read their content or start them.
  - Optional inbound synchronization separates raw-byte HMAC webhook authentication (`authenticateWebhook`, deduplicated by signed bytes) from async team-scope resolution (`resolveWebhookScope`), alongside bounded-window Relay polling (`pollChanges`).
  - Optional `syncIssueStatus` reads scoped ticket status and asks for a committed claim before sending a status-only write.
    It writes once and reads the status back even after a lost reply.
  - Writes validate rendered bytes and any supported client IDs against lowercase `UUID_V4`.
    Relation mutations are restricted to `blocks` with bidirectional conflict checks.
    Generic updates and comment creation are optional, as is reconciliation through `probe()`, which never maps errors to `absent`.
- `./work-source/conformance`: `workSourceCases(open)` checks the tracker contract used by the product, including scoped reads, queue and batch facts for automatic start, workflow states, revision binding, disclosure facts, safe rendering, supported plan and status writes, and secret-canary non-leakage.
  The check exercises status sync when offered and reports it as unchecked otherwise.
  The stand-in can declare a limited native state inventory, unavailable revision authorship, unknown visibility, unknown audience and unavailable queue label names, with required answers for each.
  `workSourceConformance(label, open)` registers the shared cases in Bun.
  `workSourceFullCases(open)` and `workSourceFullConformance(label, open)` retain complete protocol coverage for the existing connector fixtures, including effect declarations, integrations, exact comment edit times, generic updates, comment creation, UUIDs, milestones, probes, webhooks and polling.
- `./code-host`: the `CodeHost` effect port.
  - `manifest()` declares `git_push`, `open_pr`, `update_pr` and `merge` with outside reach, no live facts for reach and a settle time or `never` for each class.
    Only `merge` declares shipping.
  - `render(req)` deterministically renders a pull request payload against a strict `Destination` and mandatory `proposerLabels`, rejects spoofed factory markers, strips remote images, raw HTML and external links for untrusted-and-sensitive content, and returns a canonical SHA-256 representation digest.
  - `liveFacts(target)` returns uncached `repo_visibility`, `ref_state`, `base_ref`, `branch_protection`, `checks_on_head`, `pr_state` and `headIncludesBase`, failing closed to `unknown` whenever enumeration, ancestry or access verification is incomplete.
  - `mirrorRepository({ repo, branch, path })` makes or updates a bare copy of one branch and returns the commit that this call fetched. A failed fetch is an error, never the commit of an earlier call. Each ticket starts from this copy.
  - `pushBranch` uses an atomic lease for SHA-1 or SHA-256.
    `openPr` binds the operation ID to the rendered text and `updatePr` checks the previous digest.
    `mergePr` sends the approved head after the caller has checked the pull request, base, ancestry and checks.
    Exploratory merges and co-author trailers are forbidden.
    `probeRef`, `probePr` and `probeMerge` report matching or conflicting evidence, absence or a probe failure.
  - `closePr(req)` checks that the pull request is open and its branch is at the expected commit, closes it without deleting the branch, and attempts the supplied comment once.
  - Optional `rerunFailed(repo, checks, observeOnly, branch, prNumber)` asks for one more run of the failed jobs on the approved pull request and commit.
    It returns `running` while the checks need another poll and `not` if a rerun is unavailable, refused or failed.
    With `observeOnly` it never starts jobs.
    After a lost reply, `"reconcile"` requires evidence that the rerun started.
  - `getChecks(repo, sha, requiredChecks)` reads checks on that commit alone.
    Every check named by the project must succeed.
    Before a merge or queue entry and when verifying the merged commit, the fourth argument names the branch whose required checks must also be present.
    A missing branch check gives `pending` with its name even when the commit has no checks yet.
  - Errors belong to the `CodeHostError` union (`invalid_spec`, `policy_violation`, `auth_failed`, `permission_denied`, `not_found`, `conflict`, `precondition_failed`, `rate_limited`, `ambiguous`, `unavailable`, `webhook_invalid`, `unsupported`) and carry no secret value.
- `./code-host` also exports `judgeChecks`, a pure function: suites, runs, statuses and required checks give `green`, `pending`, `failed` or `none`, with what a merge waits for or the names of the failed checks as plain identifiers. A host uses it for `checks_on_head` and before a merge.
- `./code-host` exposes the separate read-only `CheckEvidenceReader`. Given the refused checks and the head and base commits, `readCheckEvidence` returns `CheckEvidence`. It gives either an unavailable reason or the failed `CheckExecution`, the passing one if the job ran on the base, step number and scanned, untrusted JSON extract. Keep the extract out of workflow results and diagnostics.
- `./code-host` exposes `MergeQueue`.
  `readQueue` returns the pull request, current target tip, queue availability and status together.
  The pull request carries `conflict` only when the host confirms a merge conflict on an open request.
  `publicVisibility: true` means the host says in the same answer that the repository is public, and without it the repository counts as private.
  An incomplete observation is an error.
  `enqueuePr` uses that pull request ID and the approved head, and `dequeuePr` removes an entry.
  Only the merge probe proves delivery.
- `./code-host` exposes `CodeHostConnector` for a plain `connector` export with `id`, `title` and `open({ secret })`.
  It exposes `CodeHostGaps` for unavailable merge queues, host checks, branch protection and repository visibility.
- The locked code-host check exercises rendering, mirror freshness, ref leases, exploratory guards, pull request writes, merge-target reads, exact merge proofs, fresh live facts, lost replies and secret handling.
  The stand-in declares the same gaps in each fixture and supplies a required answer for each.
  `./code-host/conformance` registers the full suite in Bun, including GitHub's duplicate historical pull request scenario.
  `codeHostCases(open)` returns those full cases for checking faulty connectors.
- `./comms`: the `Comms<Body>` effect port, one owner notice through one channel binding. `Body` is the notice's structured content in its labelled envelope; the feature and each connector bind it to the generated contract type.
  - The caller owns the durable `CommsOperation`: the target (project, binding, binding revision, target reference, recipient), notice key, step key, entry and its revision, input digest and render digest. It hands all of it to `send` and to `probe`, so a connector keeps no memory and a restart changes no answer.
  - `capabilities()` declares the channel's flags, `maxBytes` of plain text and its `owner_notice` effect declaration. `health()` is `ok` only while a notice could be sent.
  - `liveFacts(target)` reports what was observed, unsafe and `unknown` values included, and refuses another target. It never carries a reach: policy computes that.
  - `render(destination, notice, labels)` accepts only an inert destination of its own binding, refuses a plain text over `maxBytes` instead of cutting it, and only ever adds labels, sources and provenance. The digest covers every field of the result. The bytes hold no text labelled untrusted or sensitive.
  - `send(operation, rendered)` observes the binding again and refuses unless every fact is proven safe and the notice is the pinned one. The delivery reference follows the whole operation. `uncertain` means the notice may have been sent, and only a probe settles it; every other error means that this call sent nothing.
  - `probe(operation, observation)` compares what the caller just read with the pinned operation. A failed read or an unsafe binding is a failure, never an absence.
- `./comms/conformance`: `commsConformance(label, open)` registers the suite for a factory that opens a fixture for any target, and `commsCases(open)` returns the same cases for testing the suite itself.
  The fixture controls what the connector observes and plants a login that must never come back out.
  A connector that dispatches also exposes its channel, so the suite can count deliveries and lose replies; for one that does not, the lost-reply case returns `no_channel`.
  Reach and step states are left to the policy and effects domains.
- `./test-runner` runs one sealed test. Untrusted code reports the assertion and outcome and can fabricate either. Red may let the writer begin. Neither report replaces review of the whole diff or approval. Helpers remain mutable. Green lists all other changed paths in the test's base package, so reviewers can see a changed helper. Treat names and paths as untrusted. Both calls accept cancellation. Check `cleanup_failed` before retrying.
- `./test-runner/conformance` checks both reports and refusals on a disposable Git repository.
- `./workspace`: the `Workspace` port, the private folders of one run on the host.
  - `prepare({ scope, repository?, signal? })` creates an isolated Git copy at a full commit ID, an empty home and an empty skills folder, and returns their paths. The source is a repository on the same host. Each refusal has its own kind and leaves no folder. Existing folders are never reused.
  - `remove(scope)` removes these folders and nothing else of the run. `not_emptied` means that the agent left folders the host can't open.
- `./workspace/conformance`: `workspaceConformance(label, open)` registers the suite on local Git fixtures and checks for no shared file between runs, no remote, login or hook in the copy, clear refusals, private and empty folders, and exact removal.
- `./connector-resolver` exposes the type-only `ConnectorResolver<P>`. It takes a structural project ID and returns the bound port or a closed refusal.
- `node packages/ports/scripts/check-connector.ts <kind> <folder>` runs the `work-source`, `worker-runtime` or `code-host` suite against the connector in a folder, whose `conformance.ts` exports `open`.
  The suite runs in its own process with an empty environment and `--permission`: it may read only that folder and this package, and can't write, start a program or use the network.
  The locked process checks the shape of the named `connector` export and compares its ID to the folder name before running the suite.
  It also checks that a tracker title has 1–34 characters with no surrounding whitespace, control characters, line breaks or `: `.
  For worker runtimes it also takes the provider stand-in from `provider()` in `conformance.ts` and runs the cases shared with `providerConformance`, reporting models, signed out and quota as unchecked.
  A folder that holds a symbolic link is refused, since the lock would follow it.
  Exit 0 means every checked case passed.
  Exit 1 means a failed case or a refusal.
  The connector shares the suite's process, so the result is no proof against one written to fake it.
- `guide/` is what an agent of a user reads to build a connector: the skill `build-connector/SKILL.md` and, in `work-source/` and `code-host/`, the smallest connectors that the check passes.
  The command line program reads these files, each port's `src/<kind>` types and the provider suite by path.
- Other ports join as entries when the parts that need them land.

## State

none
