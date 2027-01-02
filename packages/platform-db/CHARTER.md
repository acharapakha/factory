---
kind: platform
name: db
purpose: Database migrations, service readiness, project-scoped transactions, command receipts and outbox delivery.
imports: [kernel, contracts]
entries: [".", "./control-memory", "./live-run", "./migrate", "./provision", "./started-service-store"]
external:
  - { name: pg, verdict: direct, reason: PostgreSQL sessions and catalog queries }
  - { name: yaml, verdict: direct, reason: Read the table registry }
---

# platform-db (platform)

Opens database transactions bound to one project and one authorized caller, and migrates and checks the schema they run on. Defines the state machines for transactions, command acceptance and replay, dispatch delivery, and wake publication.

## Boundary

- **Owns** the transaction, command receipt, outbox dispatch, and outbox wake machines and their generated transition tables. It owns the table registry, migrations, role and catalog checks, service admission on a checked connection, the scoped transaction, the directory check it starts with, the operator audit, and the directory rows of a project that the operator sets up.
- **Does not own** business writes, policy decisions, authentication, other changes to the directory, or workflow execution.
- **May import** `kernel`, `contracts`, the PostgreSQL driver and the YAML parser.

## Interface

A traversal can pin the base, last finished head and reason for its round in the stored route.
Reentering its stage retains the pin until the workflow starts another round.
A traversal can also carry recent round ends and their total for the writer's assembly.
The route and the lookup of a completed writer's journal are internal reads.
A round's reason does not become an item outcome.

`reviewDigest` binds the individual answers and assignments used by a return.
The review read checks the recorded stage decision against those answers and the selected runs.
It keeps the other approval with a sole returning reviewer and verifies both summaries before reporting an identical patch as covered.
The answer keeps the commit its reviewer saw.
`reviewHistory` reads each stored review run in start order, including runs from traversals that dropped out of the route.

- `readiness(role)` at `.` starts closed. `selfCheck(login)` closes the old connection before verifying the new one. Check `open` before admission and call `close()` on shutdown. Losing the connection closes admission.
- `run` applies compatible schema expansions while tickets are open.
- `keepReady(ready, login, lost)` checks a closed gate again every five seconds. It calls `lost` once when the database stayed away for a minute, so a service can end with that reason. It returns what ends the watch.
- `openRepositories(options)` exposes `resolveScope` and `close`. Resolve a context from an authenticated actor or verified client principal. The caller handles authentication and policy. Only the original context works.
- `recordActivity(context, { workflowId, effectSeq, operation, input }, write)` calls `write` with inbox and label operations. Return a JSON `result` and optional `entries`, `artifacts`, `intents` and `quotes`, the caller's own words, each under the rules of `recordCitation`. List every producing context in the nonempty `contexts` of each entry and artifact. Include all contexts raised in this transaction. Use `labelCursor()` after raising labels. A retry returns the saved result. A changed operation or input fails with `IDEMPOTENCY_CONFLICT`. A tool observation takes its identity from the logical turn and validated input. A fact uses its stable event ID. `listPositions(context)` gives the committed order. `readLedger(context, after, limit)` reads up to 100 bodies in that order, starting strictly after the given position. Start at zero.
- `acceptCommand(context, request)` needs an authenticated client principal. Supply normalized target, preconditions and payload. The receipt and its dispatch commit together. For a verified owner, the first receipt also records the channel in the private, append-only `command_channels` table in the same transaction. Matching retries receive the stored receipt and leave the channel unchanged. Other input under the same command ID throws `IDEMPOTENCY_CONFLICT`. Pass `dispatch(key)` when the target gets other content than the command; `key` is the delivery key that the target names again. `declineCommand(context, request, decline)` stores a refusal. `acceptCommandAfter(context, request, keep)` accepts a command once `keep` has stored its request elsewhere; `keep` gets no transaction. Inside this package, `disposeCommand(context, request, act)` stores the receipt and runs `act` in the same transaction. If `act` gives no answer, the receipt stays accepted and nothing is sent. `replayCommand(context, request)` finds the receipt of the same command. `readReceipt(context, { commandId } | { commandKey })` reads the caller's own command, or any of the project by its delivery key.
- `isProjectActive(context)` checks the current lifecycle. Suspended and archived projects still allow reads.
- `readProjectSetup(context)` gives what the operator set up: the choices of the project file, the settings snapshot, and the owner's settings layer. Services can't open the reserved project that holds this layer, so they get the copy made for their project. `readActiveRelease(context)` gives the active release and its revision. `hasOpenItems(context)` says whether an item still needs it.
- `./control-memory` exports `ControlMemory(start)` for session control tests.
  It supplies synthetic rows to the real repositories without opening a database connection.
- `./live-run` is only for tests of the units above this one. It exports `openProject(t)` and `startRun(project, name, options?)`. They add a project and a run with an assembly, a bound token and an open turn to the database of the live proofs. `openAsClient()` of the project opens it as a client, which commands need. It stands in `tests/`, because it needs `testkit`, which this package uses only in tests.
- `./started-service-store` supplies synthetic projects and repository handles for started-service tests through `openMemoryProject()` and `memoryRepositories(owner, project, others)`.
  `setUpMemoryProject(project, ownerId, snapshot)` adds what setup stores, and the `directory` beside the handles commits confirmed changes of the place.
  It uses the repository decoders internally.
  `ItemStartStore` supplies an in-memory project transaction for the worker item-start suite.
- `./provision` is only for the operator's project commands. No service may import it. The boundary check doesn't enforce that yet, but no service holds the login the directory needs.
  - `openDirectory(options)` uses the `factory_migrator` login, which no service holds. `exclusively(work)` runs one setup at a time and gives the work a check that rejects once the lock's connection is lost. `claim(...)` writes the project in `provisioning` with its owner, or finds it. A changed file is refused with `ticket_open` while a ticket is open, with `fixed_part` if it changes what earlier tickets point to, and with `loosened` if the caller names a protection that it loosens after a ticket was started. The look and the change share one transaction that holds the project's row, and a start holds that row, too. The owner gets an owner grant on the project and on the reserved project. Another owner of either is refused. `move(identities, next, settings?)` changes the lifecycle by the caller's rule. A setup finishes with its settings: then each service gets a member grant on the project only, and `active` is refused while an identity is closed or no release is active. A closed principal or grant is refused and never opened again.
    If setup requests automatic admission, the first activation initializes it for one open ticket in the same transaction.
  - On that directory, `inventory(client, ticketOf?)` takes the authenticated, direct human owner. It returns `projects` in UUID order with `projectId`, `lifecycle`, `version` and `openWork` for every standard project, including archived projects and those without a file. When the project has a `main` capacity pool, `places` gives its installed size. The version belongs to the project. A project in `provisioning_failed` includes the failed `step` when recorded, and `unused: true` if it was never active and has no work. `setup` is what the last setup was asked for. The project `ticketOf` also names its open `ticket`: the tracker's key, or the ID of the work without one. No changed setup is taken until it has ended. Each project's `openKinds` names its open intakes, items, runs, deliveries, turns, approvals and effects. A planned effect with no pending step or invocation holds no claim. The installation is excluded. The overall `openKinds` and `idle` also count work in evaluation projects. Close admission before relying on it. Each project is checked in its own transaction under its row lock, with live owner grants on both the installation and the project. A failed check rejects the whole read. An empty directory still requires the installation owner if one has been granted access.
  - `commitChange(context, request, proof, check)` takes the direct owner's authenticated context. The directory locks out setup and ticket starts, checks both owner grants and replays a matching receipt before testing freshness. For a new protected path or permission to ask questions, the projects feature checks the subject and proof against the locked inputs and database time. The operator commits the layer, snapshot, setup pointer, proof use and applied receipt together. Only `allow_questions` may drop `tool:pipeline_ask` and the denials of skills, and those of skills only without open items. It locks the installation settings, checks the live user layer and records open items before committing. A difference confined to the deny of questions and the corresponding tool in the resolved session leaves policy identity unchanged. Use `replayCommand` before asking for a code and `readReceipt` to recover a lost answer.
  - `archivePreview({ projectId, owner })` checks both grants, locks an active or suspended standard project and returns its lifecycle, version and blocking kinds and IDs. A write recorded as not applied blocks while the last conclusive observation still finds it. For archive, `commitChange` checks the blockers again under lock and commits the final lifecycle, version increment, proof use and receipt together. Setup cannot enter or leave archive.
  - `openSetupRepositories(options)` uses the `factory_app` login and opens a project in `provisioning` for its owner alone.
- `./migrate` is reserved for migration composition. `migrationPlan(extraExpansions?)` takes reviewed code only. It validates the registry and keys, generates forced project policies and checksums, and exposes history inspection, readiness and `run`. Only compatible expansions and resumable copies are supported. Old readers keep their tables. A history that has all steps of this version and then others is an unsupported rollback, and returns `RECOVERY_PLAN_REQUIRED`. Other failures stop migration without publishing driver errors.
- On the same plan, `verify(config)` checks the installed schema and history in a read-only migrator session. Run `inventory(config)` with the installed build before checking out an update. It verifies the database and reads all projects except the reserved one in a single read-only snapshot, with a separate scope for each project still in service. Archived entries retain their ID and lifecycle with empty work lists. Each entry in `projects` gives `projectId`, `lifecycle`, `intakes`, `items`, `runs`, `deliveries`, `turns`, `approvals` and `effects`. For workflows still finishing, `endedItemIds` and `endedRunIds` distinguish recorded ends from unknown work. Reserved turns include the run's `phase`. Effects include matching `stepTags` in step order, with `null` for a missing tag. Only `state: "complete"` means every read and the session succeeded. An `incomplete` report retains whole projects and lists each missing `projectId` in `unread` with its reason (`invalid_row` or `read_failed`). Before the directory is available, a failure returns a code instead of a report, including `expand` for an older schema and `RECOVERY_PLAN_REQUIRED` for a newer one.

- The candidate build's `check(config)` checks the roles, ordered history and catalog of the installed steps in the same kind of read-only snapshot. It returns `ready` for an exact match, `expand` for a matching prefix and `RECOVERY_PLAN_REQUIRED` for a newer database. It refuses missing history, changed steps and unfinished copies. It leaves the work check to the installed build's inventory. `directory(config)` also returns the IDs and lifecycles of standard projects from the same verified snapshot, with `places` wherever a `main` pool exists.

### Internal: transactions

No entry exports these, and `tests/entries.test.ts` fails when one does. The live proofs in `tests/postgres.ts` import `admin.ts`, `bindings.ts` and `statements.ts` directly. The boundary check allows that for this one file.

`src/statements/` holds every statement a transaction can send. A callback runs one with `tx.query(statement, ...values)`. The runner recognises the declared object itself, so a copy, other text or a statement built at run time is refused before anything is sent. Opening the first pool ends declaration.

No installation holds data yet, so an expansion may still be edited and local databases are made again. From the first real start on, expansions are only appended.

Add an area's expansion to `src/migrations/index.ts` and its table owners and readers to the registry.
Declare column rights in the expansion.
A later expansion can add a scoped index, column grant, deferred insert trigger or routine and replace a routine by schema, name and argument types.
Include its SQL and catalog facts.
Under `src/statements/`, only ticket-chat, core, delivery, evidence, settings, items, citations, ledger, releases, capacity, quota, run-evidence, intakes, projects and archive may call `declare`.
Declare one reviewed SQL command per top-level constant with parameter types and a row decoder.
`declareForLiveProofOnly` is for `tests/postgres.ts`, and no other file may use it.
Export the repository's functions, never the transaction.
Review that each text is one command, does not control the transaction and does not write the directory, a grant or the audit.
Statements that do are declared `private` there.
Only the check at the start of a transaction and the operator audit run them, and a callback cannot.

Inside `src/repositories/`, bind an area's operations once with `recordActivityWith((tx, projectId) => operations)` from `activity.ts`. Export the returned function. Its arguments are `(context, request, write)`, as for `recordActivity`. The callback receives the frozen operations under `ops.area`, alongside `consume`, `labelCursor`, `raiseContextLabels` and `readLedger(after, limit)`. Only the binder receives the transaction. For example, `export const recordItem = recordActivityWith((tx, projectId) => ({ save: (item: Item) => saveItem(tx, projectId, item) }))`. The area write and its returned facts commit or roll back together. The binder and callback run only for a new activity.

- `openStore({ host, port, database, password, max, ready })` opens a pool for `factory_app`. `ready` is the service's admission gate, checked after a connection is borrowed and again before the callback runs. `close()` ends the pool.
  - `resolveScope(principal, ref)` takes the authenticated `ActorRef` and a project ID, or `_instance` for the reserved project. It returns a `ProjectContext` or `not_found`, the same answer for a missing project and a forbidden one. A delegated actor (`onBehalfOf` or `via`) gets `not_found`.
  - A takeover login uses the same sponsor check as a chat and can open only that owner's projects.
    Storage permits it to record a takeover with a live login check and records its own actor in the receipt.
    Local MCP logins use the same sponsor check.
    A local MCP takeover login can also return a Git change for its own takeover, with a live login check in the return transaction.
  - With a third argument, `sponsor`, the login of a program (`client`, origin `connector`, with `via`) that acts on behalf of that person opens a project that this person owns, never `_instance`, as a member and not as an owner. What it stores names the program. The caller decides which operations and which project pass a sponsor. The login of a chat (origin `chat`) opens a project the same way. It also reads the human step and the conversation that are addressed to that person. Storage refuses its remarks, reports, directions, admission changes and every write on an approval.
  - `withProjectTx(context, fn)` checks the caller's access again and holds it until the end, so revocation and archive wait. Only the store that issued a context accepts it, and only while the grant or binding is unchanged. An archived project is read-only.
  - `withMachineTx(fn)` runs with an empty scope, so every project table looks empty.
  - After a failed or refused statement, an unfinished one or a transaction opened inside another, nothing else runs and the transaction rolls back, even if the callback hides the error.
  - No service role may execute `set_config`, so a statement cannot change the project. Database setup revokes it as superuser, and readiness stays closed without that. The call that opens a transaction checks it again, and so does the last statement before the callback, after any wait for a lock. Either gives `unavailable` if the role can execute it. A right granted while a callback runs is out of scope and stops the next transaction.
  - `DISCARD ALL` clears a connection before it is used again. A connection that cannot be cleared is closed. Prepare no statement by name, because this drops it.
  - A `TransactionError` has the code `not_found`, `unavailable`, `conflict`, `rejected` or `uncertain`, and never the driver's message. Its `driverCode` is the driver's or the system's short code, such as `53300`, if there is one, for a log. Retry a `conflict` or an `uncertain` call whole, with the same identity. An error the callback throws itself passes through unchanged.
- `openAdmin({ ..., permit })` takes the same options and the policy decision. `auditedAdmin(principal, reason, projects, fn)` accepts a human acting for themselves, a reason (`incident` or `history`) and a list of project IDs, with an operator grant on each. It commits one `admin_audit` row per project, then calls `fn` once per project in a read-only transaction. A lost grant stops the run and no result is returned. A second row per project records `completed` or `failed`. An intent with no second row did not finish.

### Directory

Global tables hold numbers, IDs, digests and times only. A principal's key is the SHA-256 digest of the canonical JSON of `{ instanceId, kind, actorId }`. A connector's row in `connector_bindings` uses the same key and gives it exactly one project. Its grants are not read.

| Column                      | Values                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `projects.kind`             | 1 standard, 2 evaluation, 3 instance (only the reserved project)                                                         |
| `projects.lifecycle`        | 1 provisioning, 2 active, 3 suspended, 4 archived, 5 provisioning_failed. 1 and 5 open for nobody but the setup command. |
| `project_grants.grant_kind` | 1 owner, 2 member, 3 operator. The reserved project opens only for an owner, never through `auditedAdmin`.               |
| `state`                     | 1 live, 2 closed                                                                                                         |
| `admin_audit`               | `action`: 1 read. `reason`: 1 incident, 2 history. `outcome`: 1 intent, 2 completed, 3 failed                            |

Raise `revision` with every change to a grant or binding. `factory_app` may update only `version` and `revision`, which its row locks need.

### Table registry

`schema/tables.yaml` contains a `tables` map keyed by unique table name. An empty map grants nothing.
`schema/tables.schema.json` defines the closed format and the limits on delegation. Each table has these fields.

- `scope` is `tenant` for one project, `installation` for the reserved project, or `global` for machine data.
- `owner` is the writing feature's charter name or `platform`. A feature declares every table it owns in `tables.owns`.
- `columns` and `key` describe physical fields and ordered primary keys for the directory and migration history. Other tables define those in their expansions. A digest is exactly 32 bytes. An instant is a UTC time in milliseconds.
- `readers` lists features that may request SELECT through `tables.reads`.
- `appends` maps each named platform function to the features allowed to call it. A feature lists the table in `tables.appends` and receives only its named functions.
- `grants` lists tenant operations delegated by a feature. Each grant names the `connector` by charter name, its implemented `port`, the `feature` and `operations`. The feature must hold each operation. For example, `{ connector: comms-cli, port: comms, feature: messaging, operations: [read] }` permits a read of an authorized message or delivery projection. The lease store may receive `fenced_write` on resource, lease and queue tables and `append:<function>` on the ledger and outbox.

Omitting `readers`, `appends` or `grants` gives no corresponding access.
The only permitted top-level `co_writes` entry belongs to the `session.commitTurn.v1` activity.
Add it when the features and their tenant tables exist, with the same exception in the session charter.

```yaml
co_writes:
  activity: session.commitTurn
  owner: messaging
  tables: [deliveries, messages, staged_messages, asks, spawn_intents]
```

## State

The machine definitions live in `machines/` and their generated tables live in `src/machines/`. The database stores ordered checksums, phase, reader range and status in `schema_migrations`. Copies checkpoint each scoped batch in `migration_progress` when needed. A session advisory lock serializes changes.

### Settings, work and citations

- `recordSettingsLayer(context, identity, change)` stores a complete, validated layer after comparing its expected revision. Read the current revision with `readSettingsLayer(context, { layer, subjectId })`. Only the instance scope holds user and machine layers. A deferred trigger publishes the machine pointer. The settings feature calls `recordSnapshot(context, placement, request, resolve)` with its domain resolver and previously authorized shared layers. A missing or stale machine revision refuses publication. Project policy versions are shared across machines.
- `recordItemTransition(context, request, change, fact, intents?, addWaitForEdge?)` receives the workflow's accepted transition, expected item revision, incoming links, edge taken and traversal entered. For a new `blocks` link, pass the work domain’s `addWaitForEdge` as the sixth argument. Storage checks the project graph under the label lock and refuses a missing rule or a cycle. Omit the expected revision when one writer records the item in order: the stored state is still compared with `fromState`. The request can enter a stage, end the item with a reason or name the end of its wait for CI. Every record without that end clears it, and a reason stays once stored. `readWork(context, itemId)` returns the item, `movedAt` (when its last transition was stored, if the feed has it), its intake and the runs of its present traversal in one read. In `readTogether`, `itemUsage(itemId)` gives how long its runs held a slot, their turns, and the tokens of each counted attempt; `work(itemId)` gives the same, `startedItems(after, limit)` lists the items that tickets started, the newest start first, and `itemEffect(itemId)` gives the broker's private record of the operation that the item last asked its owner about, and `waitsForSlot(itemId)` whether a run of the item has asked for a slot and got none. `earlierPass(itemId, assignmentId, traversalId)` names the last other pass in which the assignment finished a change, which the route forgets. The runtime that the run selected names its item. Stage evidence belongs to the traversal being left. Re-entering a stage replaces its route suffix. The fact carries the transition request in its registered data and the canonical projection change in its statement. Entering `delivered`, `failed` or `cancelled` appends one deterministic `item.outline` fact right after the transition in the same batch, naming the transition as its input and parent and stating the outcome, the last stage when known and the end reason code when present (`Delivered.`, `Failed.` or `Cancelled.`, followed by `Stage: <stageId>.` and `Reason: <code>.` when applicable). The outline uses a fixed list of reason codes, drops the colon and any suffix, and uses `other` for unknown codes. The transition keeps the full reason. Closing a delivered item leaves that outline unchanged. `readItem(context, itemId)` includes incoming links and edge counts. `readStageOutputs(context, itemId)` returns the latest visible artifact per output on that route. The request can carry the revision. Without a work type or a manifest in `change`, the item gets those stored for it, and a repeated request keeps its first answer when they were stored in between.
- Work reads include the latest recorded change across the item's runs, including those from earlier traversals.
  Current traversal runs carry whether their current turn reservation is unsealed and still held.
- A transition can record the scheduled round retry on the active traversal of a running item.
  The next transition clears it unless it supplies the same facts again.
  Work reads carry those facts with the traversal.
- `readTogether` exposes the stage runtime pin and the release named by a manifest reference in the same transaction as the approval evidence.
- `readTogether` offers `itemAttemptUsage(itemId)` for the reservations that could execute, including replaced attempts and excluding completed journal adoptions. Each row gives the attempt's traversal, its stage if still on the route, its own session's provider and model, and either the recorded counts or null. A report without a known split omits `counts.cacheWriteTokens`. A null `receivedAt` with counts means the report predates receipt times.
- `readTogether` offers `projectSpendRows()` for the owner report. It returns ticket identifiers for numbered starts, unlinked items, spend settings at the last decision (or the latest resolved settings before a decision), and usage by attempt with UTC decision and receipt times. A live reservation without counts is pending. A refusal or a proven non-launch leaves no gap. No ticket or launch text is returned.
- `readTogether` offers `itemRuns(itemId)` for that item alone, with the same run details in start order across its traversals.
- `readTogether` offers `itemRunSpendRows(itemId)` with starts, spend attempts and run metadata across all tries of the same connector and source object.
  Run metadata shows the most recent takeover if one was recorded, otherwise a continuation from the previous round or the latest start or resume.
  An unlinked item stands alone.
  Assembly or runtime resolution links a run to the item.
  The metadata uses the latest visible launch and stored run transition receipts when available.
- `readTogether` offers `itemTiming(itemId)` with the item's work intervals and the turn samples of its runs, each in order of start, as stored milliseconds and identities. The item's own start and end aren't part of it. For an item that was closed after its delivery, `deliveredAt(itemId)` says when it was delivered.
- `recordRunConversation(context, turn, decision)` records a fixed decision code for an attempt that held the exact turn.
  Another invocation of the same live conversation preserves the turn’s existing decision.
- `recordTurnUsage(context, usage)` records the first counts, any upper-bound marker and the receipt time together for each attempt that held a turn, even after replacement.
  Cache writes are part of new input.
  A duplicate leaves older reports without detail or bounds unchanged.
- `recordCitation(context, identity, citation, provenance)` checks the authenticated actor and the verified channel retained at scope resolution. It appends the citation and its evidence node together. `listCitations(context, itemId)` reads through a scoped view.

### Stage turns

- `recoverStageTurns(context, options)` inspects active turns outside transactions.
  Only a recorded end, confirmed workflow and child closure, and settled operations allow release.
  For a claimed agent turn it commits run and approval cleanup before checking the host marker, then checks the item revision, runs and operations again under lock.
  A retained turn or unsettled shipment keeps the ticket and capacity slot in use, even after the item ends.
  An owner who accepts missing history with the exact cancel reason below can do so before or after the recorded end.
  Open workflows still block release.
  For an open item, including one without a turn, the sweep checks closure and host cleanup and queues one recovery per closed execution from the stored start and position.
  Research starts again in the same way, and the recovery says when its approved plan was being published.
  It also says when the owner's choice from the brief of the current visit is stored.
  While a written brief waits for that choice, research stays open without a restart, because a new run would replace what the owner reads.
  A review interrupted before publication keeps its finished report and shows `review` in status.
  Each recovery says how many came before it since the item last stored an output.
  A queued recovery shows `restart` until the sweep finds the workflow open.
  Missing history blocks recovery until a later sweep can confirm closure.
  A merged item keeps its merge and needs no ticket place while it waits for the target branch or its repair.
- `settleStandstill(context, itemId, waits)` says why an open item whose workflow still waits stands still.
  It answers null for a pending approval, a human step without a report or an open question, for a run that is stopped, suspended or waits for permission, and until 30 seconds after the newest answer was delivered.
  When an answer is stored and no longer on its way, it queues that delivery once more under a key of its own and answers `answer`.
  A repeat is never repeated: when the item still waits after it, the answer is `unknown`.
  It answers `restart` when the item waits for runs alone, all have closed without one and the sweep would restart the item once its workflow has closed.
  The restarted workflow must also enter the very stage in which the item waits, so that it repeats no stage that is finished.
  That excludes a bug after its triage and before its fix, a change in review or shipping, and an item whose current visit has a stored report, a bug result or a plan split among helpers.
  It also excludes an item that the sweep holds for its owner, any undelivered message to it, an invalid stored start and an item that was restarted within the last hour.
  Otherwise it answers `lost` when the awaited runs or a step at the desk have closed without one, or `unknown` when storage can't tell.
- `confirmRestart(context, itemId, waits, started, inspect)` is the last check before the workflow of such an item is ended.
  It asks the server about the item's step and every run, as the sweep does later, and declines when one is open or its history is gone.
  Then it repeats the check of storage.
- `noteStandstills(context, found)` keeps these answers as a code on the item's delivered start, or clears them, and never overwrites `workflow_missing`.
  `readTogether` offers them as `standstills(itemIds)`.

- `takeOverWork` records the first verified owner or delegated agent takeover of a failed or cancelled item with the command key and time.
  On an active item a valid delegated takeover queues whole-item cancellation at the observed revision in the same transaction that accepts its receipt.
  The cancellation's terminal transition records the takeover and settles that receipt together.
  It refuses takeover while a shipment is unsettled.
  An already ended item keeps its state and transition time.
  The stopped local installation may supply a verified lost-item cancellation plan and close the checked executions before the transaction commits the cancellation and takeover together.
  A takeover prevents both manual and automatic starts of the ticket.
  Tracker reconciliation replaces a pending return to Todo and checks a write already sent.
- `resolveTakenOverWork` records that owner's return or manual completion once under the start lock.
  A return reserves a normal work place and queues a new attempt of the same ticket with a pinned copy of the owner's change and fresh task IDs in the receipt transaction.
  A manual completion keeps the takeover's history, closes the item in status reads and lets the regular tracker reconciliation observe the owner's completion.

- The same sweep passes verified opening operations of failed or cancelled items to the probe callback after their shipments settle.
  It excludes items with a merge that may have applied or a recorded takeover.
  A completed cleanup has an activity receipt and is excluded from subsequent sweeps.
  This cleanup does not retain a turn.

- On stage entry, pass `turnKind` in the change to `recordItemTransition` to queue an `agent` or `delivery` turn. The project label lock orders entries. A new traversal releases the previous turn in the same commit once shipments are settled. A pause or stop keeps the claim. At an outcome the worker must confirm cleanup of a claimed agent turn. A delivery turn can end as soon as its approvals and shipments are settled. Replay of a transition keeps its original receipt and leaves later claims alone.
- `listStageTurns(context, kind)` lists queued and held turns in the order to consider them. An agent stage entered from delivery comes first, with oldest first within each group. Capacity pools govern parallelism across items.
- In `readTogether`, `deliveryOrder()` gives the change that holds the delivery turn, its stage and claim time, and the changes that the next grants would take in order, or `undecided`. It counts a lapsed claim as none but clears and locks nothing.
- `takeStageTurn(context, { itemId, traversalId, claimId })` grants the running traversal to one claimant. Give each contender its own ID and reuse it on retries. Its holder gets `granted` again. Other contenders and new requests while paused get `waiting`. Grants follow the listed order among runnable waiters. An unsettled shipment or held delivery blocks further deliveries until its merge was sent to the host's queue, which the broker marks as `queued` in its record. Such a merge never goes past that queue, so the queue alone orders it, and the turn stays free while the operation is open. Neither blocks that of an automatic repair, which waits for no other: the holder may be waiting for the repaired target branch. `deliveryOrder` then names the oldest claim. An agent turn held after the item ends blocks new agent grants. A stale traversal, a turn that was never queued or an item that is stopping or over gives `stale_revision`.
- `startDeliveryWait(context, { itemId, traversalId, publication })` gives `{ variant: "waiting" }` for a current running delivery without an unsettled shipment. `publication` is the operation key of the publication whose pull request people look at, and it must be complete and of this item. It is null while the delivery waits for a repair of the target branch. Otherwise it gives `{ variant: "refused", reason: "cannot_wait" }`. The turn drops its claim and leaves the queue. It takes no agent or ticket place. The ticket stays open for duplicate starts, dependencies, recovery and protection of open work. A repeat keeps the first wait time and withdraws any request to go on.
- `endDeliveryWait(context, { itemId, traversalId })` returns `granted` once the delivery has a ticket place, including on retry. It clears the wait and rejoins the delivery queue without claiming a turn. Otherwise it returns `waiting` and reserves priority over new starts in order of first request. A stale delivery, stop or end gives `stale_revision`. Both calls lock starts before labels. A new stage, cancellation or outcome clears both times in the transition.
- A taskless delivery can opt in by starting its traversal ID with the literal `trv_after_approval_`. Before dispatch it must take the turn after **each** approval, using that approval's ID as `claimId`. Only an approved ship gate for exactly this project, item and traversal qualifies. Stop polling if the approval leaves `approved`. Losing approval returns the caller to `waiting`. For retries and claim cleanup, a consumed approval lapses as soon as a new ship gate opens for the same traversal.
- Under the project label lock, before checking queue order, `takeStageTurn` clears a running delivery's claim with this prefix once its approval is neither approved nor consumed and its shipments are settled. A replacement approval competes at the traversal's original queue position. The grant reads approvals without locking them. Other deliveries keep their claims through approval waits.

### Starts

- `submitIntake(context, request, source, build, refuse, ready?)` decides a start in one transaction, under a lock of the project.
  It checks the active lifecycle and the local readiness predicate under that lock.
  A project starts with room for one open ticket.
  During a drain, new start commands are refused with `admission_draining`.
  An earlier command still returns its receipt.
  The first start stores the ticket, its intake, the receipt and the start for the relay.
  A second start of its ticket with the same work type is stored as a duplicate, with a `running_item` receipt that names the item.
  A duplicate with another work type is refused with `work_type_mismatch:<itemId>`.
  At the limit, a start of another ticket is refused with `open_item:<itemId>` naming the oldest item occupying a place.
  When only requests to go on reserve the available places, the refusal is `open_item` without an ID.
  With `setupDigest`, a start made from another setup than the stored one is refused with `project_changed`.
  Release activation uses the same lock.
  With `releaseId`, the release read before intake and the active release must both exist and be unrevoked under that lock (`work_type_release_mismatch`).
  After an end with no retained turn or unsettled shipment the next start is a new try with an item ID of its own.
  `build(tryNumber)` makes the start, and `refuse(reason)` turns a reason into the receipt's decline.
- `submitIntake(context, automatic)` takes a service context and the verified candidate, blocker IDs, account, deadline rule and start builder.
  It checks automatic mode under the same lock as owner starts.
  Any earlier intake of the ticket rules out an automatic start with `earlier_try`.
  An account's limit or outage doesn't refuse a retro marked `nothingReadable`, because it ends at its admission without an agent.
  The caller reads the tracker version before the ticket.
  The ticket records the policy revision.
  A pending intake occupies the agent until dismissal, proved non-delivery or handoff to a stage turn.
  An active agent turn still blocks during cleanup.
  Local predecessors need confirmed completion.
  One whose last try failed or was cancelled is never completed by the factory, so for it the verified tracker state is enough.
  A refusal creates no command receipt or intake.
- `readAdmission(context)` reads `mode`, `maxOpen`, `revision`, `draining` and every open item (`activeItemIds`, oldest first, including deliveries and merged items that wait without a place) on one snapshot. The defaults are manual, one, revision zero and open. Inactive projects always report draining. Starts waiting for the relay, paused items, items stopping and delivered items under observation still count. An empty list alone cannot certify shutdown.
  While new tickets work on the owner's computer, by the owner's last choice or else by a setup with `run: machine`, it reads `maxOpen` as one, and another ticket opens only when `activeItemIds` is empty, so also not during delivery or verification.
  That is a default for calm, not a safety rule: two at once could find a fixed port in use, and as far as the code shows damage nothing.
  A repair is the exception.
- `readRunPlace(context)` gives the `place` of new tickets, the `file`'s place, the count of `choices` and the owner's last one in `chosen`.
  `readTicketPlace(context, itemId)` gives the choice that one ticket began under, and the last one for a ticket that isn't held.
  It gives undefined for a ticket from before the first choice, so that the file decides.
  A `run_place` change through `commitChange` stores the choice and holds every open ticket at the one before in the same transaction.
- `changeAdmission(context, request, resultingRef)` takes the same lock as a start. A verified owner can change `{ mode, maxOpen }` with `SetAdmission` or `{ draining }` with `DrainAdmission`. Each leaves the other fields alone. A change to `maxOpen` takes the label lock after the start lock to order it with grants. A change advances the revision. The resulting reference carries that revision in the stored command receipt. Lowering the limit leaves existing work alone.
- `readRepairSource` checks the accepted revision, original admission and project policy.
  Manual admission and an inactive project temporarily block a repair.
  `submitRepair` repeats the checks under the start lock.
  A repair uses the original item as its synthetic source object and can exceed the open limit.
  It queues with returns for the next agent.
- `readOpenIntake(context)` gives the intake of the project's oldest open item, if there is one.
- `isOwner(context)` tells an owner of the project from a member. `readsAsOwner(context)` is also true for a chat of the owner. Only a read may ask it. `listProjects(client)` of `openRepositories` gives the projects the client has a grant on, without the reserved one. With the second argument, `sponsor`, a login issued on behalf of that person gets the projects that person owns. A connector gets none.
- A pending start keeps the ticket open and shows as received until the first transition.
  After a minute the owner sees `start_not_delivered`.
  Only an old dead start proved unsent frees the ticket and sets `intake.undelivered`.
- `readItemIntake(context, itemId)` and `readIntake(context, intakeId)` return the ticket's text with its labels. Never give the text on without them.
- `readTogether` exposes `itemWorkType(itemId, workType, shipped)` to read the entry pinned in the original intake dispatch or find the shipped entry by name.
- `ticketsAtWork(connectorInstanceId)`, one of the reads of `readTogether`, maps source IDs to ticket keys at start separately for `working` and `takenOver`.
  Stopping counts as work and delivery ends it.
- `blockerRefusals(connectorInstanceId, sourceIds)` reports the dependency refusals used by automatic admission.
  An open try takes precedence over missing confirmation of the latest try.
- `lastTryStates(connectorInstanceId, sourceIds)` gives the item state of each ticket's newest try, or null if it never became an item.
- `lastReturns(itemIds)` gives why each open item last went back, from the stored returns and the round on its route.
  A return is over once an approval asked for after it has been given.
  A second turn of the writer that nothing stored explains has the kind `unknown`, also while its change is reviewed.
  A check return comes with the operation it recorded, and a round with a failed merge only if there is exactly one.
- `recordAdmission(context, intakeId, outcome)` can hold the intake while ticket storage is unavailable.
  The first admission or dismissal is final.

### Tracker updates

- Take `readTrackerVersion(context)` before reading the ticket and pass it to `submitIntake` as `source.trackerVersion`. A later confirmation for that issue declines a new try with `ticket_changed`. Without a version every confirmation counts as later.
- `settleTrackerUpdates(context, switchedOff)` takes the same start lock and checks outstanding updates, including paused ones. The decision can leave a row alone, supersede it or refer it to the owner. The switch-off reason prevents requeuing that status. A late answer on the same sending claim adds its outcome to the reason without confirming or retrying the write.
- `reconcileTrackerUpdates(context, decide, include?)` scans the latest admitted tries with a recorded team and initial state.
  The optional predicate excludes sources before queuing work.
  The intake rule selects the desired status from the item, its ship records and whether its stored start has a stage that ships.
  The scan persists each change once and returns pending, sending and verifying updates.
  It takes the project start lock.
- `advanceTrackerUpdate(context, seen, decide, observe)` checks that the try, desired status, phase and claim count still match after the caller's read.
  An explicit miss on the same ticket or team can also settle a replacement pending update or a paused update.
  Only a new claim returns the issue and state IDs.
  Only a transition to `needs_owner` returns the desired status and reason.
  A send awaiting read-back prevents a new try of that issue (`tracker_write_unsettled`).
  A new try pauses pending and resting updates until admission supersedes them.
  A dismissal or failed delivery lets the earlier try resume.
  Tracker updates do not count as open work for a drain.
  A permanent archive waits for updates that are pending, being sent or being verified.

### Human steps

- `recordHumanStep` gives the desk the same replay and ledger transaction for one item and its single waiter. A step pins the owner's grant key, target, instructions and schedule. Lock it before adding observations and notices, recording progress, withdrawing or closing.
- `submitHumanReport` commits the assignee’s report, receipt and open-step signal together. The first judgment assigns a sequence. Closure marks pending reports late under the same lock.
- `ownerStep` reads a step by its stored owner grant, optionally by item or step ID.
  The first transition that stops a start dismisses an observed or held intake.
  The terminal transaction also closes an orphaned admission waiter, including when the item workflow was lost.
- `readHumanStep` checks the scope and reads the schedule and last check before a call to the code host. No transaction waits on that call.

### Approvals, invocations and step-up

`carriedApproval` checks the stored join chain and the joined assessment against the original decision and the broker operation.
The first request selects the assessment by its step digest, and storage pins it to the operation when the broker binds the approval.
Later checks and acceptance use the pinned assessment.
The broker locks the original approval and uses the joined scope for that operation alone.
The invocation function checks the assessed step and refuses a second operation after a use, except for completed publications that leave a separate merge decision open.
Completed publications paid for by the publication rule leave that merge approval eligible for withdrawal until the merge has been reserved.
Consumption still requires a use of every originally approved step.
The original decision, evidence and signal digest stay unchanged.

The statement allowlist also includes `approvals`, `effects`, `ship` and `step-up`. The desk owns approvals, challenges and receipts. The ship gate owns its records. The platform holds the private installation store and broker tables. The app supplies policy functions and trusted identity. No credentials enter an activity request or the ledger.

- `recordApproval(context, request, policy, write, principal?)` has the activity replay and ledger semantics above.
  Pass the policy domain's `approval`, `issueChallenge` and `stepUpTransition`.
  The write callback can use `area.replace`, `open`, `issue`, `decide`, `approveWithoutOwner`, `approveByReview`, `approveByPublicationRule`, `sendBack`, `withdraw`, `close` or `release`.
  `open` refuses a second gate request while one of the item is pending.
  `approveWithoutOwner` stores the answer of a program under its own actor and is refused for anybody else, and once the item is over or stopping.
  `approveByReview` accepts only a service acting for itself without an intermediary and records it with `via: "agent-review"`.
  `approveByPublicationRule` requires the same service identity, records it via `publication-rule` and accepts only a stored `git_push` followed by one `open_pr` or `update_pr`.
  All three require an active project and a live item and call `mayApprove` under the approval lock.
  `sendBack` denies a pending approval and keeps a ship record `sent_back` with its number and the citation of the caller’s words.
  With `showNext`, which only the owner can set, the record says that they want to see the next version.
  `reads.ownerReturn` says whether a review's objective quoted all the words with which the owner sent the change back.
  It answers `look` for such a wish until an approval that was asked for after that return has been given.
  A program return also records the authenticated actor’s `via` and requires an active project and a successful `programMay` under lock.
  The return history identifies a program only when its record matches the denied approval and untrusted citation.
  The send-back transaction locks the item to assign distinct numbers to concurrent returns.
  Its dispatch says `sentBack`.
  Its `mayReturn` judges the approval under its lock.
  `withdraw` voids an approval as `revoked` while none of its steps was ever reserved, and is `operation_already_started` afterwards.
  Supply the authenticated client used to resolve the context for challenge work.
  The context retains actor, principal scope and verified channel.
  The client supplies the session.
  Use the connector's successful proof only.
  Its method is stored with it, also `yes` for a gate approved without a code.
  For any other approval a `yes` is refused.
  The policy rules on the answer before the proof is spent.
  A failed write rolls back its proof use.
  Only an approval can be challenged: a settings change that needs a proof is not stored, and `issue` refuses it.
- `readApproval(context, id)` includes the item or run waiter, immutable scope, binding digest, optional evidence bundle, approver, the steps that were sent under it, predecessor and reverse successor. A voided approval has its cause in `state.cause` and its database time in `voidedAt`. `readReleaseReceipt(context, id)` returns the reviewed copy and source labels. Both return null on a miss.
- Every change of an approval that an item waits for, by the desk or by the broker, adds the dispatch `PipelineApprovalResolved` for that item in the same transaction. A use adds none, and neither does an approval that a run waits for or a void with `item_cancelled`: that item is over or stopping and waits for no answer.
- `readApprovalResult(context, request)` gives a service the result of its earlier approval activity, or `undefined`. Inside `recordApproval`, call `area.automaticReturn` before locking an approval or the project labels. Its verifier reads the broker proof under lock. On success it stores the numbered ship record, voids the approval and registers the finding together before returning `{ result }`.
- `area.reviewReturn` checks the current traversal and its assessment before any approval opens, then registers the finding and numbered `review_return` together under the item lock.
  The record keeps the kinds of objection for the item's status.
  All return kinds share the same count.
- `area.replace(itemId, earlier)` makes room for the item's next approval: it voids the open one as `digest_changed` and returns the newest one as it is then, or null. `earlier` names every approval that comes before the next one. If the newest isn't among them, a later request came first, and this one is refused with `approval_conflict`. Two requests for one item take turns on its row, and the later one gets `conflict`, which is a retry. `recordApproval` makes a write that ended with `conflict` up to three times, so its callback can run more than once.
- `area.open` refuses an item that has ended or is `stopping` with `stale_revision`. It holds the item row alone until it commits, so the item can't get there in between. `listOpenApprovals(context, itemId)` returns the IDs of what is pending, or approved and not used up.
- `area.apply(request, resultingRef)` stores the finished receipt of a command whose whole effect is this write. `replayCommand` finds an earlier attempt before the work starts.
- `listApprovals(context, { open, limit, after? })` lists what items wait for, newest change first. A request without evidence is left out, since nobody can review it. `readApprovalChallenge(context, approvalId, client)` returns the last challenge of this person in this session, or null.
- `effectTransaction(context, operationId, decode, work)` loads the broker draft through its decoder. The draft identifies the verified owner only for an owner channel. The broker supplies the domain plan, attempt evidence, approval transitions and invocation rows through `operation`, `claim(proposal)` and `lockApproval(id)`. `otherWrite()` tells whether another operation has a reserved write, one caller at a time. Its store adds source resolution and access checks, which read through `read` on the same transaction. A public reader called inside is refused and rolls the transaction back. Send only after commit. A later transaction saves the result. Uncertainty leaves the invocation reserved. `readEffect(context, operationId)` reads the proposal, operation state, binding digest, ordered step facts and private broker body together. The gate can pass `{ operationKey }` in place of the ID.
- `readTogether(context, (read) => ...)` runs reads on one read-only snapshot, so all of them see the same commit. `read` has the item, stage outputs, settings layer and snapshot, ledger, change summary, approval, effect and ship records. Example: `readTogether(ctx, async (read) => [await read.approval(id), await read.effect({ operationKey })])`.
- `keepShipRecord(context, kind, id, build)` stores a plan, a join, an assessment or an accepted revision once and returns what is stored. All reads of `build` see one commit. The first of two writers wins and both get its record. The caller compares when a difference matters. With a new commit of an item it holds the item, and an item that changed since `build` read it gives `conflict`.
- `stepUpStore(instanceContext).waiting(approvalId, digest, session)` finds the unanswered challenge of a login for exactly that content, with the time now. It can be expired.
- Spread all of `stepUpStore(instanceContext)` into the local connector options for the authenticated human. The store serializes every project for that actor. Both clock callbacks read the same database sample during the connector callback. A callback that leaves the state unchanged writes nothing, so a health check never moves the stored clock. A reading below the stored high-water mark rejects the transaction until database time catches up. Connector failures commit the attempt budget. Exceptions roll back.

#### Errors

Every refusal is a `StorageError` with a `code` and `final`. A final one gives the same answer on every retry: a `StorageRefusal`, or a `TransactionError` with `not_found` or `rejected`. Retry the others whole. A lost connection, a database shutdown, a statement timeout or a lack of memory or disk is `unavailable`, which is a retry. The item, settings, release and capacity repositories still throw plain errors for most of their own refusals.

#### Way out after a clock jump

If the database clock once ran ahead while an owner used step-up, step-up stays unavailable until real time catches up. The database owner can bring it back once the clock is right. Connect as `factory_migrator`:

```sql
begin;
set local app.project_id = '00000000-0000-4000-8000-000000000000';
select public.rebase_step_up(owner_id) from public.step_up_store;
commit;
```

It moves only the stored clock. Used codes stay used, a lock keeps its remaining time and open challenges are dropped. It returns false and changes nothing when the stored clock is not ahead. No service role may run it, and there is no general reset.

#### Lock order

1. Every path first holds shared locks on the principal, authority and project. A desk activity claims its workflow and effect sequence. An automatic return takes the same operation lock as the broker. The desk locks one approval (the predecessor for replacement), then the challenge for a proof. When it needs the item, it locks the project labels before the item, in the same order as cancellation. A second approval in the same activity is refused with `lock_order`, except one the activity opened itself. Unique predecessor and command keys serialize duplicates. The activity takes the labels if still needed, sorted aggregate and feed locks after the area write. An area call after `labelCursor` or `raiseContextLabels` is refused with `lock_order`.
2. The broker takes a transaction advisory lock on the hash of project and operation ID, including during creation. It locks one approval for update, then the operation's steps for update in ascending step ID order. A fresh statement reads that approval's invocation rows. Without an approval it takes only the operation lock and step locks. It saves the header, command claim and steps, then updates invocation rows under the held locks before finalizing the approval. Withdrawal uses the same approval lock. Only reserved and consumed rows count against capacity. Only consumed rows count toward finalization.
3. Connector transactions are separate. Take a transaction advisory lock on the owner, then read the database clock, apply the connector callback and save the snapshot and high-water mark together. Finish this transaction before opening the desk activity.

### Project outbox relay

- `pollRelay(context, targets, signal, report, pause?)` runs two dispatch pollers and two wake pollers.
  The optional clock function waits between empty polls and defaults to one second.
  It checks the bus project before each publish.
  Aborting stops new claims and waits for active calls.
  Each attempt shares one deadline at 80% of its lease.
- `relayOnce(context, targets, leaseMs = 60000, kind?)` returns null when idle. Otherwise it reports the row ID, kind, attempt, state, outcome, safe failure code and whether the row was at least a minute old when claimed. Use `listRelayProblems(context, limit = 100)` for dead rows and pending rows at least a minute old, oldest first. Inventory excludes dead starts known to be undelivered or dismissed, declined owner commands, and dead starts or approval signals for closed, failed or cancelled items. Dead wakes and dead human step signals whose targets have ended also drop out of inventory. The relay keeps their receipts.
- A claim locks the directory authorization join (`FOR SHARE` on principal, grant or binding, and project), then one due pending row by `(next_try, id)` with `FOR UPDATE SKIP LOCKED`. Commit the fresh claim ID, expiry and incremented attempt before any external call. The finish transaction takes the same directory locks, then locks the same pending row by project, row ID and claim ID with `FOR UPDATE SKIP LOCKED`. It checks expiry after locking and before writing. A lost claim changes nothing. Only a winning completion can then update the matching accepted receipt by command key through `settle_receipt`. Its new disposition and the outbox outcome commit together. No transaction holds two outbox rows. Receipt acceptance inserts the new receipt before the outbox row, so a relay can only see the pair after commit.
- An owner command waits for pending item and run starts.
  A whole-item cancel can pass an unclaimed item start after a minute.
  A delivered item can restart only to finish closing.
- Before sending an item start, the relay checks its exact delivery in Temporal history.
  A failed read before any send can record `never_sent` in `delivery_outcome`.
  Claiming clears that proof and a lost claim or reply leaves delivery uncertain.
- Retry delay doubles from one second to a minute. Check the original delivery before every repeat dispatch, including recovery of abandoned claims. Only explicit absence permits a resend. An ended item refuses new intake even while its workflow is settling. Wakes can repeat and carry no state.
- Open intake starts retry refusals and uncertain sends without expiry, subject to contract validation.
  Other rows stop on permanent errors and after 24 hours can only recover recorded answers.
  Acknowledgements without a disposition stay uncertain until resolved or expired.
  Refusal declines a command with `invalid_request` and expiry with `unroutable`, retaining the specific outcome and any consumer recovery.
  Applied commands reference the content-free Update result by operation ID with delivery ID as provenance.
- **A cancel ends an item whose workflow is gone.** Nobody else could store that end, and one open item keeps every other out. On `target_not_found` for a cancel of a whole item the relay asks `inspect` for the item and for each of its runs, also those that only the closed workflow names, and those that stored their end, because a run stores it before it has cleaned up. An open workflow, and a server that can't be asked, leave the cancel pending. A cancel that expects another revision is declined with `stale_revision`, as the workflow would do.
- **A pause, stop or resume of a whole item whose workflow is gone is stored by the relay.**
  It needs the same proof of closure as a cancel and moves the item from `running` to `paused` or back, together with the receipt and the delivery.
  Missing history declines it with `unroutable`, and an item in another state or at another revision declines it, too.
  The sweep doesn't restart a paused item, and it queues no restart while a cancel, pause or stop of the item is undelivered.
  Once a restart of the closed execution is queued, the command stays pending until the new workflow takes it.
- Missing history can mean a different server or namespace and never proves closure.
  Missing item, predecessor or run history declines cancellation with `workflow_missing`.
  `missingWorkflows(itemIds)` returns sweep warnings and refusals at the current revision, including revision zero.
- Only a whole-item owner cancel at the current revision with the exact stored reason `End <item> even though its workflows may still run and publish` (substitute the item ID) accepts missing history.
  The relay checks all known runs and still blocks on open workflows or failed inspections.
  The transition records `workflowEndUnproven` and the reason `workflow_end_unproven` when it relies on this decision.
  Check the repository before starting more work.
- The receipt, delivery, approval voids, fenced run cancellations, token ends and item cancellation with its outline commit together.
  Confirmed closure records `workflow_gone` or `workflow_gone_while_shipping` if a sent step may have had an effect.
  Append `:<operationId>` for such a step even when closure is unproven.
  A delivered item closes with its existing outline and reason unless unproven closure needs a warning.
  Lock approvals, runs, labels, item and outbox row in that order.
  Retry on a held run or item or any change since inspection.
  A manual workflow reset during cancellation is outside this guarantee.
- **Limit after a return.** A returning workflow can still open a fence for a new run before it has an item. It cannot start a session on the ended item. A runtime pin can identify a run before assembly. An unlinked run needs confirmed closure or, with missing item history, explicit owner acceptance and no other open work item. The end abandons every reservation of each run it stops under the held fence, even with owner acceptance of missing history or a sealed journal.
- **Previously ended runs.** A run can store its end before giving back its last logical turn.
  For both the relay and `recoverStageTurns`, supply `canAbandon(turn, lineage)` to check the host outside the transaction.
  In these sweeps, abandonment requires confirmed run closure and a positive host check.
  Missing history never suffices.
  Under the run fence the reservation must still have the same lineage, no checkpoint and no stored seal.
  Giving back a turn leaves the run's recorded end and usage intact.
- The worker keeps one `progress` object per project across sweeps. It reports a reservation blocked by host cleanup or a seal once per run while the worker lives. The sweep checks up to 16 reservations without an active stage claim in run ID order. At the limit it reports once and continues after the last ID next time. A shorter page starts the next sweep from the beginning.

### Run storage

The statement allowlist also includes `runs`, `assemblies`, `meter`, `spend`, `channel`, `delegations`, `remarks`, `talk` and `observations`. Control passes the domain functions to the repository. The database opens no connection to a host. Control authenticates the workflow cause and host results, verifies admission and runtime selection, and supplies sealed journals and authorized publication inputs. It receives no SQL capability.

A final refusal is a `StorageRefusal`. Its `code` is `invalid_request`, `attempt_superseded`, `stale_revision`, `runtime_revoked` or `IDEMPOTENCY_CONFLICT`. Retry a `TransactionError` whole.

- `fenceAttempt(ctx, request, runs)` creates just the fence and first attempt. Only the current attempt can write. Stop, revocation and successor bumps clear the current attempt and revoke its token. A prior ID in the reply is for correlation. An ended run gets no new attempt, and its tokens end in the transaction that ends it. `readRunState(ctx, runId)` returns the full machine state, the fence with its last bump reason and the reserved turn with its fence.
- `recordRunTransition(ctx, request, decide, rules, fact)` finds a stored receipt by the request alone. For a new request it locks the state and calls `decide(state, reservedTurn)`, which returns the machine's `{ event }`. An event the machine refuses, or none, is allowed when the request names equal states. The fact is then kept and the state stays. A run can stop or be cancelled before its first attempt. The projection lives on the fence because provisioning can start before assembly.
- `recordAssembly(ctx, request, decision)` binds the run to the traversal, assignment and provider.
  A new assembly requires a running item on that traversal.
  It refuses a release that was revoked meanwhile, under the label lock.
  Supply a refusal or the original `{ assembly, content, snapshotId }` from the session builder.
  Native adoption stores a separate receipt.
  `readLaunchBinding(ctx, fence)` returns the live attempt's `{ receipt, assembly, content, request }`.
  A resumed assembly names the current attempt there, and the receipt keeps the stored digest.
  `readLaunchContent(ctx, receipt)` rechecks the exact receipt.
  A writer's new assembly raises the labels of the other runs of its assignment, because it can go on from their files.
- `bindRunToken(ctx, request, expiresAt)` uses the authenticated hash and expiry. `lookupRunToken(hash)` of the opened repositories finds the binding before a project is known. Then resolve its project and call `checkRunTokenBinding(ctx, request)`, which answers `bound`, `unbound` or `attempt_superseded` and changes nothing. The two lookup roles call `auth.lookup_run_token(bytea)`. The global routing table holds only the hash, identifiers, generation, assembly digest and times. Neither role can read it directly.
- `readRunAdmission(ctx, request)` locks the fence for share, rejects an invalid token before waiting on policy, then reads the live token and project denials in one statement before returning the assembly and denials.
- `recordTurnAdmission(ctx, request, decide)` takes a transaction advisory lock on the project and item before checking the live fence and unsealed reservation. It gives control the pinned model, the cap from the requested settings snapshot and earlier usage of this item. It records the decision once per invocation. A retry under that reservation must name the same snapshot.
- `readTurnAllowance(ctx, turn, used, decide)` checks the live fence and unsealed reservation and decides again under the settings of the turn's admission.
  The given usage stands for the turn's own missing report.
  It stores nothing, and a turn that was never metered has no limit.
- `readAgentRecords(ctx, present)` lists open runs and ended runs that still hold a reservation or slot or appear in the runner inventory.
  After the worker confirms workflow closure and host cleanup, `releaseLostAgent` checks the generation and revision under the run fence.
  It leaves a stopped run, one awaiting approval or one with an open owner question alone.
  Otherwise it records the end and releases the token, capacity and any reserved turns, including sealed ones.
- `readPresentation(ctx, { logicalTurn, fence })` gives what the live attempt was given to run in its turn: batch, objective, content digest and the staged requests that earlier turns left.
- `readRunSettings(ctx, fence)` gives a live attempt's item and the resolved settings its session was built with.
- `recordTranscript(ctx, receipt, id, artifactId, retainedUntil)` records the scanned artifact. `readChangeSummary(ctx, itemId, headRevision)` uses the scoped view.
- `reserveTurn(ctx, request, runs, journal?)` allocates the next number or adopts the exact prior reservation.
  Fresh allocation abandons any reservation of the assignment whose holder is in a final run state, and conflicts while a live holder still has one.
  Once an update of the factory has begun, a fresh allocation fails with the retryable `update_begun`, also for a run that already has its slot.
  Supply the verified completion journal to adopt without provisioning.
  A later attempt can adopt the same sealed result again.
  `abandonTurn(ctx, request, runs)` keeps the number and only changes the turn, also after several bumps.
- `bindBatch(ctx, request, batch, channel, objectiveDigest?)` saves one immutable binding, including empty results. `readBinding(ctx, request)` reads it under the reservation. `readTurnOrigin(ctx, request)` tells a later attempt, under its own live fence, which batch and content digest the original attempt got. `undefined` means that nothing was bound. A wrong attempt is refused, and so is one that only took a sealed turn over. `readTurnSeal(ctx, request)` names the attempt that wrote the journal and the digest of an adopted completion. `readRunItem(ctx, runId)` names the item of a run, once its first session is assembled. `readEndedRuns(ctx, runIds)` names those of at most 100 runs whose item is delivered, failed, closed or cancelled. `stageMessage(ctx, request, proposal, channel)` reuses a tool and input digest within a turn.
- `readConversation(ctx, itemId)` gives a verified owner the current writer and the posted thread on one snapshot.
  The pipeline ID is the item ID.
  The revision is the last sequence as a string, starting at `"0"`.
  Both `postRemark` and checkpoint publication take the project label lock before finding the next sequence across owner citations and writer messages.
  `writerTalk` keeps the remarks-only response.
  A direct remark is pending until a turn that quotes it commits or the item ends.
  Binding it to a turn moves it to that turn's run, and a received one names the run of the committed turn.
  An answer keeps the run that asked, and only that run or its replacement after a provider switch receives it.
  A delegated helper is never the current writer, so it gets neither.
  `answerAsk(ctx, command)` stores the owner's choice as a citation and queues one wake-up with the receipt.
  `resolveOwnerWait(ctx, request)` observes, expires or cancels a question.
  Both lock the question before reading the database clock, so only one of them ends it.
  In `readTogether`, `ownerInput(itemId)` gives the gate citation IDs and digests, delivery states and the question and option IDs of answers, without text.
- `scanMailbox(ctx, request, channel)` returns the deliveries of abandoned turns to the mailbox and ends their staged rows. Scan at the start of each turn, before binding. It lists the staged rows abandoned since the last checkpoint, so a repeated scan gives the same answer. A dead-run scan needs an ended run. `readMailbox(ctx, { logicalTurn, fence })` returns the waiting mail, the bound mail in presentation order and the staged rows. Repair scans and `redirectDelivery` are refused.
- `stageResult(itemId)` also reads sealed bug findings and tests. `recordReproduction` stores the first untrusted test report or refusal for a reproduction traversal. `bugInput` reads only outputs from the active route. A red report from untrusted code can only let the writer begin.
- `retroReports` reads recent retro results and the answers for each report's digest in a consistent snapshot.
  `answerSuggestion` checks the owner's channel, report digest and verified suggestion count, then stores at most one answer per suggestion with its command receipt.
- A research result must match the writer's stored launch and active traversal.
  The checkpoint transaction registers its untrusted artifact and provenance under the checkpoint ID.
  In `readTogether`, `researchBrief(itemId)` returns the latest committed brief, decided plan direction or report and its digest only if the newest run on the current traversal completed.
  `submitDirection` stores a single answer and wake-up with its receipt under the transition lock for an unanswered brief.
  `chosenBrief` requires a matching output on the active route, using either the stored owner choice or a plan's committed decided direction.
- `stageQuestion(ctx, request, question, channel)` stores one owner question of a live writer, with two to six options and a recommendation. A run can ask once. The project needs exactly one live owner. `commitTurn` publishes it only with a turn that ends waiting and has no commit.
- `commitTurn(ctx, command, prepared, rules)` takes the channel functions, the runs domain's `logicalTurnTransition` and the policy domain's `joinLabels`. Supply the checked completion, added labels, the change summary of a result with a commit and any accepted result reference, publications, facts and dispatch intents. The summary must fit the workspace base of the newest assembly in the turn's lineage. Each checkpoint keeps its own summary digest. A replay with another summary conflicts. Only while one traversal alone owns the head and neither the head nor the traversal has a stage final can a later turn join more labels into its summary under the label lock. Every other difference conflicts. Both runs name the head, which is how a stage check finds the work. Work that was given up leaves neither. The answer of a review is stored in the checkpoint, and only if it is about the change that the attempt that wrote it was started for. `read.review(itemId)` in `readTogether` gives the last review of an item with its answer, or null for the answer. It includes a recorded refusal of the last turn with the digest of the proposed diff. `read.selectedRun(itemId, traversalId)` finds the run that selected a runtime even if no session started. Only this checkpoint can publish a turn's messages and acknowledge its deliveries together. Spawns and approval requests are refused. Only the spawn table remains reserved in the registry. `readTurn(ctx, request)` returns a committed outcome only. `readCommittedTurn(ctx, runId, reference)` finds it by its checkpoint or result reference. `readCommit`, `readReservation` and `readRunTransition` return the stored answer of an identical earlier call, for callers that need files or outside facts for a new one.

Commits and run transitions join the labels of the run, its assignment and its item under the label lock. They raise the labels and the provenance labels of each fact, so give each fact its own provenance ID. A caller can add labels but never lower them. Launch content, message bodies and change summaries are read only through their views.

`recordTurnTiming(ctx, sample)` checks the project, assignment and full attempt fence against the stored turn's
lineage. A sample can arrive after the turn closes. An attempt that only adopted a sealed journal cannot report a
sample. `recordWorkInterval(ctx, observation)` stores a closed workflow interval under its item and traversal, keyed
by its execution, approval or poll. Both keep the first measurements in UTC milliseconds and mark conflicts and
invalid clock order incomplete. They store only factory identities, fixed kinds, counts and times.

#### Delegation storage

A pause keeps the current traversal. Finished turns, delegation decisions, part ends and the stage final can still be recorded while paused. A new write for a traversal the item has left gets `stale_revision`.

A helper report must match the stored launch that produced the result. Its checkpoint, artifact and provenance inherit the turn, run, assignment and item labels. The report adds no source of its own. Research results still add their checkpoint ID as an untrusted source.

- `stageDelegation(ctx, request, { plan, admissionRef }, channel)` shares the message slots and returns a staged request. One plan fits a logical turn. A lone surrogate in its text gets a final `invalid_request`. A repeat with the same digest gets its slot back. Include its identity in the sealed completion and checkpoint command to select it. Only a writer's effective result publishes it. A continuation, including one caused by an owner remark, abandons it.
- In `readTogether`, `delegation(runId)` returns the published plan with its identity, digest, starting head, checkpoint labels, decision and ordered ends. Treat the words as untrusted. The workflow supplies the decision and ends after the writer completes. Pass the read's `runId`, `identity` and `inputDigest` as `request` to `recordDelegationDecision(ctx, request, decision)` and `recordDelegationEnd(ctx, request, index, end)`. Repeats return the first decision. A different end for the same zero-based index conflicts.
- `recordStageFinal(ctx, { itemId, traversalId, runId, headRevision, journalId }, { joinLabels })` selects one completed change of the active pass. Under the label lock the first call joins the summary and result labels of all completed runs of this pass into that change, including published plans. The workflow chooses the closing writer. A checkpoint that delegated cannot be the final. `stageFinal(itemId, traversalId)` in `readTogether` reads that choice even after a return.

#### Lock order

After the scope check, claim the activity identity where used. A bump takes a transaction advisory lock on the project and run, including first creation. A reservation takes one on the project and reservation request ID. Each uses a separate command before reading. Then take only the following locks needed by the operation, in order.

1. Lock the run fence for share. Bump, assembly and token binding take it for update instead. A bump inserts the new attempt if needed, updates the fence and revokes the prior token. Binding checks the immutable assembly result then claims the hash. Assembly takes the item for share after the fence, and a new assembly takes the label lock between the two. Assembly inserts the run, session and result in that order. Run transitions take the advisory lock too while the run is still requested, lock the fence for update and update its projection before appending facts.
2. Lock the turn for update. Staging and binding reads take it for share. Fresh allocation inserts max plus one under the assignment's partial unique index. Concurrent identical requests replay the stored number.
3. At commit lock staged rows for update in ascending slot order. Concurrent staging inserts use unique slots. Retry a slot collision in a new transaction.
4. Lock the affected deliveries for update in ascending delivery ID order. Binding locks pending recipients and stores the resolution. Commit locks only this turn's deliveries. A scan first locks the staged rows, then the deliveries, of abandoned turns.
5. Checkpoint locks the project label head, then takes the item for share if it stores a change summary, delegation or research result. It updates staged requests and deliveries, then inserts messages and recipient deliveries in slot order. Append evidence and outbox intents. Lock aggregate counters by kind and ID, then the project feed head last. Once new facts have their positions, save the checkpoint on the locked turn. Its private `coversThrough` is the project feed position including those facts, or zero for an empty feed. A retry preserves the original position.

Transactions use the five-second lock timeout. Retry the whole activity on a lock conflict.

### Run evidence

`item_evidence(text, integer)` returns the entries and artifacts of one item in the open project, with bodies and labels. An item holds 5,000 of them, including citations. Past that the tool check receives a null snapshot so it can refuse access. Without a check, a read gets a final `invalid_request`. Ticket text, findings and turn content stop at 4,900 so the factory can still record transitions and outlines. An agent's records stop at 4,500, so that the item's own facts and its next turns still fit.

- `readRunEvidence(ctx, fence, select, check?)` gives the feature everything stored for the run's own item. It raises the run's labels to those `select` returns and answers after the commit.
- `recordRunEvidence(ctx, fence, input, servingBuild, derive, check)` appends an agent's record to its open turn. The key comes from the turn and the call. A repeat gets the stored answer and other content gets `conflict`.
- `recordCheckpoint(ctx, turn, fence, step, check)` appends scanned agent text only to `agent_checkpoints` under the live reservation.
  The fortieth entry ends recording for that run.
  `readWorkPath(ctx, itemId)` gives only a verified owner the ordered stage visits and their untrusted steps.
  A missing stage name or time is null.
  It also gives the output of a failed `pnpm run check:changed` or command of the project's settings stored with the last finished commit of an agent, and of no command that a ticket named.
  `providerReason` is the latest line that `recordWriterChoice(ctx, itemId, reason, chosenAt)` stored for the item.
  It is there before the run has a slot or an assembly.
- `recordProviderWait(ctx, itemId, reason, askedAt)` stores why no provider can be used for the item now.
  `providerWaits(itemIds)` of a read gives the latest reason of each, also after the wait.
- `handoffs` holds what each run left at its end, in rows that only a removal changes.
  `commitTurn` stores the agent's handoff in the transaction of its result, with the labels of everything the agent had read.
  If the agent left none, the factory's own is stored with the result, or by each statement that ends a run or takes its attempt away.
  It holds no claim about the work and never replaces an agent's.
  A later handoff of the same run replaces the earlier one, and only the last is read.
  A short question is a row of its own, tied to its run or, for a question about a ticket, to the item.
  `saveQuestion` stores it at once, also after its run was stopped.
  Until its end a record dated to its deadline stands in for it.
- `handoffsFor` picks what the next run gets, also from the item whose returned change it goes on with.
  For the first reviewer of a version those of its makers are `brief`: only deviations, open points and claims are shown.
  A reviewer never gets what the one beside it left.
- `removeHandoff` takes a verified owner's command, clears the text of an agent's handoff and of those it replaced, and hides them from every read.
- `recordItemText(ctx, identity, text)` registers the ticket text (`ticket_objective`) or the reason a stage was sent back (`stage_finding`, with the assignment as `provenance.sourceObjectId`). The text must carry the `untrusted` label. Put its bytes in the project's file store first.
- `readTurnSources`, `recordTurnObjective` and `presentObjective` serve the messaging feature. The last one raises the run's labels in the transaction that names the content digest. `withheld` says whether labels keep content from a turn: anything sensitive does, unless every sensitive source belongs to a recorded check or review finding that sent this item’s change back.
- `countUnreadMail(ctx, fence, check)` counts the mail of the run's assignment that no turn was shown.

These take the fence, then the turn, then the project label lock. Tool calls use the supplied `check` under the label lock before selection, counting mail or looking up a receipt. A new recording checks again in its write transaction.

`recordRunOutline(context, request, servingBuild, describe)` claims `summary/<runId>` at sequence zero with the entire request. A new recording checks the stored end under a shared fence lock. It gives the feature the confirmed outcome and, for a linked run, the role identified by the launch, head under review, committed turn count and last committed turn's workspace head. For a completed run only the stored head revision counts. The `run.outline` fact names the run as subject and belongs to the item with only the item's context and labels. Before a link exists it belongs only to the run. The receipt and fact commit together. An identical retry returns the saved fact ID and a changed request conflicts.

### Ticket questions

`ticketChatStore` opens only for a direct owner and a linked item.
The receipt and question commit under a ticket lock.
Reads treat overdue questions as failed, and completion requires the original unanswered command before its deadline.
Only the server receives the saved continuation.
`readTicketReturns` gives the direct owner each numbered return of one item, with its visible note or the digest of its non-sensitive failed check extract when available.

### Provider quota

- `readQuotaAccount(context, { provider, providerAccountRef })` returns the project's account or `undefined`. Profiles on one subscription share its revision, the last reading per window, the last unavailable poll and independent limit and outage retry records.
- `recordQuotaActivity(context, request, write)` uses the replay and evidence rules of `recordActivity`.
  Use a stable identity per turn attempt for a refusal.
  Before taking the label lock, call `area.observe(observation, earlyReset?)` or `area.retry(query, cause, decide)` under the account lock.
  A new reading replaces only older windows it names, and a usage-billed reading supersedes older window or overage readings on the same account.
  Missing readings leave limits in place.
  If `earlyReset(account, observedAt, evidenceRef)` accepts the merged reading during a limit wait, the deadline moves to that observation and `earlyTrial` stays true until the next accepted retry update.
- Both operations refuse an `observedAt` more than a minute ahead of the database clock with `invalid_request`.
- Accounting supplies the retry policy. For `limit` or `outage`, `decide(account)` returns `{ observedAt, retryAt, consecutiveFailures }` or `undefined` for no change. Record a successful trial with a null retry time and zero failures. Older retries are ignored. At the same time a higher failure count wins, then a later deadline breaks a tie.

### Releases and capacity

These writes take the same project label lock as item transitions before reading state. Activation, revocation and stage resolution claim the activity first. A retry of that activity returns its saved answer without writing. Creation, revocation, admission and pin times come from the first write.

- `recordRuntimeRelease(context, identity, release)` activates a stable runtime. Changing the release while items are open and selecting a canary fail with `not supported yet`. `revokeRuntimeRelease(context, identity, { releaseId, reason, revokedAt })` appends an immutable revocation. A revoked release cannot be activated or used for new admissions, pins or profile lookups.
- `recordItemManifest(context, scope, manifest)` binds one admission ID to one item per project. `readItemManifest(context, itemId)` returns its stored manifest. `recordStageRuntime(context, scope, pin)` uses the resolution scope as the activity input and stores one selection per traversal. A revocation trigger fails with `runtime_revoked` and promotion is unsupported. `readStageRuntime(context, itemId, traversalId)` reads the historical pin. `readRuntimeProfile(context, runtimeManifestRef, profileId)` looks up only the requested profile. `readRuntimeRelease(context, runtimeManifestRef?)` returns that release or the active one with its whole manifest, and `revoked` instead of an error.
- `recordCapacityPool(context, pool)` sets the slot count for a fixed host, profile and provider binding. `readCapacityPools(context, profileId, hostId?)` lists matching pools. `admitCapacitySlot(context, request, options)` remembers pending polls, grants one slot per run and keeps the host across grants. Only the live attempt gets one. Grants and automatic starts count agent places across all profiles of the project. The installed count comes from the `main` pool, falling back to the largest pool or two if there are no pools. The smaller of this count and `maxOpen` limits concurrent turns. The slots that other projects hold on the same host count toward the installed count too, but never keep a project from its first place. `agents_of_others` counts them under a lock of the host, which a grant takes last. A run waiting between turns keeps its place. After a decrease an item already at work can continue beside a waiting run within the installed count. It locks the run fence for share before the label lock. When the pool is full it takes back the slots of runs whose stored state is final or whose item has ended or left their stage. While an item holds a turn or shipment, its ended runs keep their slots, also from its own next run: a stored end doesn’t prove that the host is clean. The response otherwise names the holders in `heldBy`. `releaseCapacitySlot(context, release, releasedAt)` checks the original fence and any supplied grant. A withdrawal without grant fields also closes a request before its first poll. Closed requests always return `no_slot`.
- A pending poll records its pool without taking a slot or choosing a host for later turns. When a helper would take a second place for its item, another item's first usable request comes first. The stage selection identifies runs before assembly. A resident keeps its place between turns. `heldBy` names the runs that have places, including residents.
