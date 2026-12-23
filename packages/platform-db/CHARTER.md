---
kind: platform
name: db
purpose: Database migrations, service readiness, project-scoped transactions, command receipts and outbox delivery.
imports: [kernel, contracts]
entries: [".", "./live-run", "./migrate", "./provision"]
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

- `readiness(role)` at `.` starts closed. `selfCheck(login)` closes the old connection before verifying the new one. Check `open` before admission and call `close()` on shutdown. Losing the connection closes admission.
- A migration with a new step is refused while a ticket is open. `run` then answers `{ openTicketsNeed: <build> }`, because that build refuses a newer schema and its tickets could never end.
- `keepReady(ready, login, lost)` checks a closed gate again every five seconds. It calls `lost` once when the database stayed away for a minute, so a service can end with that reason. It returns what ends the watch.
- `openRepositories(options)` exposes `resolveScope` and `close`. Resolve a context from an authenticated actor or verified client principal. The caller handles authentication and policy. Only the original context works.
- `recordActivity(context, { workflowId, effectSeq, operation, input }, write)` calls `write` with inbox and label operations. Return a JSON `result` and optional `entries`, `artifacts` and `intents`. List every producing context in the nonempty `contexts` of each entry and artifact. Include all contexts raised in this transaction. Use `labelCursor()` after raising labels. A retry returns the saved result. A changed operation or input fails with `IDEMPOTENCY_CONFLICT`. A tool observation takes its identity from the logical turn and validated input. A fact uses its stable event ID. `listPositions(context)` gives the committed order. `readLedger(context, after, limit)` reads up to 100 bodies in that order, starting strictly after the given position. Start at zero.
- `acceptCommand(context, request)` needs an authenticated client principal. Supply normalized target, preconditions and payload. The receipt and its dispatch commit together. Matching retries receive the stored receipt. Other input under the same command ID throws `IDEMPOTENCY_CONFLICT`. Pass `dispatch(key)` when the target gets other content than the command; `key` is the delivery key that the target names again. `declineCommand(context, request, decline)` stores a refusal. `replayCommand(context, request)` finds the receipt of the same command. `readReceipt(context, { commandId } | { commandKey })` reads the caller's own command, or any of the project by its delivery key.
- `readProjectSetup(context)` gives what the operator set up: the choices of the project file, the settings snapshot, and the owner's settings layer. Services can't open the reserved project that holds this layer, so they get the copy made for their project. `readActiveRelease(context)` gives the active release and its revision. `hasOpenItems(context)` says whether an item still needs it.
- `./live-run` is only for tests of the units above this one. It exports `openProject(t)` and `startRun(project, name, options?)`. They add a project and a run with an assembly, a bound token and an open turn to the database of the live proofs. `openAsClient()` of the project opens it as a client, which commands need. It stands in `tests/`, because it needs `testkit`, which this package uses only in tests.
- `./provision` is only for the operator's setup command. No service may import it. The boundary check doesn't enforce that yet, but no service holds the login the directory needs.
  - `openDirectory(options)` uses the `factory_migrator` login, which no service holds. `exclusively(work)` runs one setup at a time and gives the work a check that rejects once the lock's connection is lost. `claim(...)` writes the project in `provisioning` with its owner, or finds it. A changed file is refused with `ticket_open` while a ticket is open, with `fixed_part` if it changes what earlier tickets point to, and with `loosened` if the caller names a protection that it loosens after a ticket was started. The look and the change share one transaction that holds the project's row, and a start holds that row, too. The owner gets an owner grant on the project and on the reserved project. Another owner of either is refused. `move(identities, next, settings?)` changes the lifecycle by the caller's rule. A setup finishes with its settings: then each service gets a member grant on the project only, and `active` is refused while an identity is closed or no release is active. A closed principal or grant is refused and never opened again.
  - `openSetupRepositories(options)` uses the `factory_app` login and opens a project in `provisioning` for its owner alone.
- `./migrate` is reserved for migration composition. `migrationPlan(extraExpansions?)` takes reviewed code only. It validates the registry and keys, generates forced project policies and checksums, and exposes history inspection, readiness and `run`. Only compatible expansions and resumable copies are supported. Old readers keep their tables. An unsupported rollback returns `RECOVERY_PLAN_REQUIRED`. Other failures stop migration without publishing driver errors.

### Internal: transactions

No entry exports these, and `tests/entries.test.ts` fails when one does. The live proofs in `tests/postgres.ts` import `admin.ts`, `bindings.ts` and `statements.ts` directly. The boundary check allows that for this one file.

`src/statements/` holds every statement a transaction can send. A callback runs one with `tx.query(statement, ...values)`. The runner recognises the declared object itself, so a copy, other text or a statement built at run time is refused before anything is sent. Opening the first pool ends declaration.

No installation holds data yet, so an expansion may still be edited and local databases are made again. From the first real start on, expansions are only appended.

Add an area's expansion to `src/migrations/index.ts` and its table owners and readers to the registry. Declare column rights in the expansion. A later expansion can add a scoped index, column grant, deferred insert trigger or routine and replace a routine by schema, name and argument types. Include its SQL and catalog facts. Under `src/statements/`, only core, delivery, evidence, settings, items, citations, ledger, releases, capacity, run-evidence, intakes and projects may call `declare`. Declare one reviewed SQL command per top-level constant with parameter types and a row decoder. `declareForLiveProofOnly` is for `tests/postgres.ts`, and no other file may use it. Export the repository's functions, never the transaction. Review that each text is one command, does not control the transaction and does not write the directory, a grant or the audit. Statements that do are declared `private` there. Only the check at the start of a transaction and the operator audit run them, and a callback cannot.

Inside `src/repositories/`, bind an area's operations once with `recordActivityWith((tx, projectId) => operations)` from `activity.ts`. Export the returned function. Its arguments are `(context, request, write)`, as for `recordActivity`. The callback receives the frozen operations under `ops.area`, alongside `consume`, `labelCursor`, `raiseContextLabels` and `readLedger(after, limit)`. Only the binder receives the transaction. For example, `export const recordItem = recordActivityWith((tx, projectId) => ({ save: (item: Item) => saveItem(tx, projectId, item) }))`. The area write and its returned facts commit or roll back together. The binder and callback run only for a new activity.

- `openStore({ host, port, database, password, max, ready })` opens a pool for `factory_app`. `ready` is the service's admission gate, checked after a connection is borrowed and again before the callback runs. `close()` ends the pool.
  - `resolveScope(principal, ref)` takes the authenticated `ActorRef` and a project ID, or `_instance` for the reserved project. It returns a `ProjectContext` or `not_found`, the same answer for a missing project and a forbidden one. A delegated actor (`onBehalfOf` or `via`) gets `not_found`.
  - With a third argument, `sponsor`, the login of a program (`client`, origin `connector`, with `via`) that acts on behalf of that person opens the projects that this person can open, never `_instance`, as a member and not as an owner. What it stores names the program. `listProjects(client, sponsor?)` follows the same rule. The caller decides which operations pass a sponsor.
  - `withProjectTx(context, fn)` checks the caller's access again and holds it until the end, so revocation and archive wait. Only the store that issued a context accepts it, and only while the grant or binding is unchanged. An archived project is read-only.
  - `withMachineTx(fn)` runs with an empty scope, so every project table looks empty.
  - After a failed or refused statement, an unfinished one or a transaction opened inside another, nothing else runs and the transaction rolls back, even if the callback hides the error.
  - No service role may execute `set_config`, so a statement cannot change the project. Database setup revokes it as superuser, and readiness stays closed without that. The call that opens a transaction checks it again, and so does the last statement before the callback, after any wait for a lock. Either gives `unavailable` if the role can execute it. A right granted while a callback runs is out of scope and stops the next transaction.
  - `DISCARD ALL` clears a connection before it is used again. A connection that cannot be cleared is closed. Prepare no statement by name, because this drops it.
  - A `TransactionError` has the code `not_found`, `unavailable`, `conflict`, `rejected` or `uncertain`, and never the driver's message. Retry a `conflict` or an `uncertain` call whole, with the same identity. An error the callback throws itself passes through unchanged.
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
- `recordItemTransition(context, request, change, fact, intents?, addWaitForEdge?)` receives the workflow's accepted transition, expected item revision, incoming links, edge taken and traversal entered. For a new `blocks` link, pass the work domain’s `addWaitForEdge` as the sixth argument. Storage checks the project graph under the label lock and refuses a missing rule or a cycle. Omit the expected revision when one writer records the item in order: the stored state is still compared with `fromState`. The request can enter a stage, end the item with a reason or name the end of its wait for CI. Every record without that end clears it, and a reason stays once stored. `readWork(context, itemId)` returns the item, its intake and the runs of its present traversal in one read. In `readTogether`, `itemEffect(itemId)` gives the broker's private record of the operation that the item last asked its owner about, and `waitsForSlot(itemId)` whether a run of the item has asked for a slot and got none. The runtime that the run selected names its item. Stage evidence belongs to the traversal being left. Re-entering a stage replaces its route suffix. The fact carries the transition request in its registered data and the canonical projection change in its statement. `readItem(context, itemId)` includes incoming links and edge counts. `readStageOutputs(context, itemId)` returns the latest visible artifact per output on that route. The request can carry the revision. Without a work type or a manifest in `change`, the item gets those stored for it, and a repeated request keeps its first answer when they were stored in between.
- `recordCitation(context, identity, citation, provenance)` checks the authenticated actor and the verified channel retained at scope resolution. It appends the citation and its evidence node together. `listCitations(context, itemId)` reads through a scoped view.

### Starts

- `submitIntake(context, request, source, build, refuse)` decides a start in one transaction, under a lock of the project. A project has at most one item that is not closed, failed or cancelled. The first start stores the ticket, its intake, the receipt and the start for the relay. A second start of its ticket is stored as a duplicate, with a `running_item` receipt that names the item. A start of another ticket is refused with `open_item:<itemId>`. With `setupDigest`, a start made from another setup than the stored one is refused with `project_changed`. After an end the next start is a new try with an item ID of its own. `build(tryNumber)` makes the start, and `refuse(reason)` turns a reason into the receipt's decline.
- `isOwner(context)` tells an owner of the project from a member. `listProjects(client)` of `openRepositories` gives the projects the client has a grant on, without the reserved one. A connector gets none.
- A start that the relay gave up counts as ended. **Limit:** when a start arrived, its answer was lost and the history could not be read for 24 hours, that item works on although the next start is accepted. `readWork` reports it as `intake.undelivered`.
- `readItemIntake(context, itemId)` and `readIntake(context, intakeId)` return the ticket's text with its labels. Never give the text on without them.
- `recordAdmission(context, intakeId, outcome)` ends an intake, with the repository and its base revision or with the reason. The first outcome stays, and every later call gets it.

### Approvals, invocations and step-up

The statement allowlist also includes `approvals`, `effects`, `ship` and `step-up`. The desk owns approvals, challenges and receipts. The ship gate owns its records. The platform holds the private installation store and broker tables. The app supplies policy functions and trusted identity. No credentials enter an activity request or the ledger.

- `recordApproval(context, request, policy, write, principal?)` has the activity replay and ledger semantics above. Pass the policy domain's `approval`, `issueChallenge` and `stepUpTransition`. The write callback can use `area.open`, `issue`, `decide`, `approveWithoutOwner`, `withdraw`, `close` or `release`. `approveWithoutOwner` stores the answer of a program under its own actor and is refused for anybody else. `withdraw` voids an approval as `revoked` while none of its steps was reserved, and is `operation_already_started` afterwards. Supply the authenticated client used to resolve the context for challenge work. The context retains actor, principal scope and verified channel. The client supplies the session. Use the connector's successful proof only. Its method is stored with it, also `yes` for a gate approved without a code. For any other approval a `yes` is refused. The policy rules on the answer before the proof is spent. A failed write rolls back its proof use. Only an approval can be challenged: a settings change that needs a proof is not stored, and `issue` refuses it.
- `readApproval(context, id)` includes the item or run waiter, immutable scope, binding digest, optional evidence bundle, approver, the steps that were sent under it, predecessor and reverse successor. A voided approval has its cause in `state.cause` and its database time in `voidedAt`. `readReleaseReceipt(context, id)` returns the reviewed copy and source labels. Both return null on a miss.
- Every change of an approval that an item waits for, by the desk or by the broker, adds the dispatch `PipelineApprovalResolved` for that item in the same transaction. A use adds none, and neither does an approval that a run waits for or a void with `item_cancelled`: that item is over or stopping and waits for no answer.
- `area.open` refuses an item that has ended or is `stopping` with `stale_revision`. It holds the item row for share until it commits, so the item can't get there in between. `listOpenApprovals(context, itemId)` returns the IDs of what is pending, or approved and not used up.
- `area.apply(request, resultingRef)` stores the finished receipt of a command whose whole effect is this write. `replayCommand` finds an earlier attempt before the work starts.
- `listApprovals(context, { open, limit, after? })` lists what items wait for, newest change first. A request without evidence is left out, since nobody can review it. `readApprovalChallenge(context, approvalId, client)` returns the last challenge of this person in this session, or null.
- `effectTransaction(context, operationId, decode, work)` loads the broker draft through its decoder. The broker supplies the domain plan, attempt evidence, approval transitions and invocation rows through `operation`, `claim(proposal)` and `lockApproval(id)`. Its store adds source resolution and access checks, which read through `read` on the same transaction. A public reader called inside is refused and rolls the transaction back. Send only after commit. A later transaction saves the result. Uncertainty leaves the invocation reserved. `readEffect(context, operationId)` reads the proposal, operation state, binding digest, ordered step facts and private broker body together. The gate can pass `{ operationKey }` in place of the ID.
- `readTogether(context, (read) => ...)` runs reads on one read-only snapshot, so all of them see the same commit. `read` has the item, stage outputs, settings layer and snapshot, ledger, change summary, approval, effect and ship records. Example: `readTogether(ctx, async (read) => [await read.approval(id), await read.effect({ operationKey })])`.
- `keepShipRecord(context, kind, id, build)` stores a plan, an assessment or an accepted revision once and returns what is stored. All reads of `build` see one commit. The first of two writers wins and both get its record. The caller compares when a difference matters.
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

1. Every path first holds shared locks on the principal, authority and project. A desk activity claims its workflow and effect sequence. It locks one approval (the predecessor for replacement), then the challenge for a proof. Opening one then locks its item for share. A second approval in the same activity is refused with `lock_order`, except one the activity opened itself. Unique predecessor and command keys serialize duplicates. The activity takes label, sorted aggregate and feed locks after the area write. An area call after `labelCursor` or `raiseContextLabels` is refused with `lock_order`.
2. The broker takes a transaction advisory lock on the hash of project and operation ID, including during creation. It locks one approval for update, then the operation's steps for update in ascending step ID order. A fresh statement reads that approval's invocation rows. Without an approval it takes only the operation lock and step locks. It saves the header, command claim and steps, then updates invocation rows under the held locks before finalizing the approval. Withdrawal uses the same approval lock. Only reserved and consumed rows count against capacity. Only consumed rows count toward finalization.
3. Connector transactions are separate. Take a transaction advisory lock on the owner, then read the database clock, apply the connector callback and save the snapshot and high-water mark together. Finish this transaction before opening the desk activity.

### Project outbox relay

- `pollRelay(context, targets, signal, report)` runs two dispatch pollers and two wake pollers. It checks the bus project before each publish. Aborting stops new claims and waits for active calls. Each attempt shares one deadline at 80% of its lease.
- `relayOnce(context, targets, leaseMs = 60000, kind?)` returns null when idle. Otherwise it reports the row ID, kind, attempt, state, outcome, safe failure code and whether the row was at least a minute old when claimed. Use `listRelayProblems(context, limit = 100)` for dead rows and pending rows at least a minute old, oldest first. SQL declarations live in `src/statements/relay.ts`.
- A claim locks the directory authorization join (`FOR SHARE` on principal, grant or binding, and project), then one due pending row by `(next_try, id)` with `FOR UPDATE SKIP LOCKED`. Commit the fresh claim ID, expiry and incremented attempt before any external call. The finish transaction takes the same directory locks, then locks the same pending row by project, row ID and claim ID with `FOR UPDATE SKIP LOCKED`. It checks expiry after locking and before writing. A lost claim changes nothing. Only a winning completion can then update the matching accepted receipt by command key through `settle_receipt`. Its new disposition and the outbox outcome commit together. No transaction holds two outbox rows. Receipt acceptance inserts the new receipt before the outbox row, so a relay can only see the pair after commit.
- An owner command to an item waits until the start of that item is delivered or given up. Before that the item has no workflow, and the command would be refused for good. It also waits for a start of one of the item's runs, and an ended item refuses such a start.
- Retry delay doubles from one second to a minute. Check the original delivery before every repeat dispatch, including recovery of abandoned claims. Only explicit absence permits a resend. An ended item refuses new intake even while its workflow is settling. Wakes can repeat and carry no state.
- Permanent errors end the row immediately. After 24 hours the relay can recover a recorded answer but sends nothing. A command acknowledgement without a disposition stays uncertain until resolved or expired. Failed commands decline with the row's code (`invalid_request` for refusal, `unroutable` for expiry). The outcome retains the specific failure. An applied command references its content-free Update result by operation ID, with the delivery ID as provenance. A consumer decline retains its recovery.
- **A cancel ends an item whose workflow is gone.** Nobody else could store that end, and one open item keeps every other out. On `target_not_found` for a cancel of a whole item the relay asks `inspect` for the item and for each of its runs, also those that only the closed workflow names, and those that stored their end, because a run stores it before it has cleaned up. An open workflow, and a server that can't be asked, leave the cancel pending. A cancel that expects another revision is declined with `stale_revision`, as the workflow would do.
- **Closed is proof, missing is not.** An emptied or another server knows no workflow either. Temporal forgets a closed one seven days after its end, so a missing one counts as gone once its last fact or delivery (`last_recorded_at`) is older than that. A run that recorded nothing is judged by the last sign of its item. Before, the cancel is declined with `workflow_missing`.
- **That end is one commit** with the receipt and the delivery: open approvals are voided, the runs are stopped at their fence, so that a late turn is refused, and stored as cancelled, which frees their slots and ends their tokens, and the item fails with `workflow_gone`. If a step of an operation was sent and may have had an effect, the reason is `workflow_gone_while_shipping:<operationId>`. A delivered item closes instead and keeps its reason. The locks are taken in the order approvals, runs, labels, item, outbox row. A run or an item that another writer holds is not waited for. Then, and if anything changed since it was confirmed, the cancel stays pending and is tried again. **Limit:** a workflow that somebody resets by hand while its cancel is being carried out is not covered.
### Run storage

The statement allowlist also includes `runs`, `assemblies` and `channel`. Control passes the domain functions to the repository. The database opens no connection to a host. Control authenticates the workflow cause and host results, verifies admission and runtime selection, and supplies sealed journals and authorized publication inputs. It receives no SQL capability.

A final refusal is a `StorageRefusal`. Its `code` is `invalid_request`, `attempt_superseded`, `stale_revision`, `runtime_revoked` or `IDEMPOTENCY_CONFLICT`. Retry a `TransactionError` whole.

- `fenceAttempt(ctx, request, runs)` creates just the fence and first attempt. Only the current attempt can write. Stop, revocation and successor bumps clear the current attempt and revoke its token. A prior ID in the reply is for correlation. An ended run gets no new attempt, and its tokens end in the transaction that ends it. `readRunState(ctx, runId)` returns the full machine state, the fence with its last bump reason and the reserved turn with its fence.
- `recordRunTransition(ctx, request, decide, rules, fact)` finds a stored receipt by the request alone. For a new request it locks the state and calls `decide(state, reservedTurn)`, which returns the machine's `{ event }`. An event the machine refuses, or none, is allowed when the request names equal states. The fact is then kept and the state stays. A run can stop or be cancelled before its first attempt. The projection lives on the fence because provisioning can start before assembly.
- `recordAssembly(ctx, request, decision)` binds the run to the active traversal, assignment and provider. It refuses a release that was revoked meanwhile, under the label lock. Supply a refusal or the original `{ assembly, content, snapshotId }` from the session builder. Native adoption stores a separate receipt. `readLaunchBinding(ctx, fence)` returns the live attempt's `{ receipt, assembly, content, request }`. A resumed assembly names the current attempt there, and the receipt keeps the stored digest. `readLaunchContent(ctx, receipt)` rechecks the exact receipt.
- `bindRunToken(ctx, request, expiresAt)` uses the authenticated hash and expiry. `lookupRunToken(hash)` of the opened repositories finds the binding before a project is known. Then resolve its project and call `checkRunTokenBinding(ctx, request)`, which answers `bound`, `unbound` or `attempt_superseded` and changes nothing. The two lookup roles call `auth.lookup_run_token(bytea)`. The global routing table holds only the hash, identifiers, generation, assembly digest and times. Neither role can read it directly.
- `readPresentation(ctx, { logicalTurn, fence })` gives what the live attempt was given to run in its turn: batch, objective, content digest and the staged requests that earlier turns left.
- `readRunSettings(ctx, fence)` gives a live attempt's item and the resolved settings its session was built with.
- `recordTranscript(ctx, receipt, id, artifactId, retainedUntil)` records the scanned artifact. `readChangeSummary(ctx, itemId, headRevision)` uses the scoped view.
- `reserveTurn(ctx, request, runs, journal?)` allocates the next number or adopts the exact prior reservation. Supply the verified completion journal to adopt without provisioning. A later attempt can adopt the same sealed result again. `abandonTurn(ctx, request, runs)` keeps the number and only changes the turn, also after several bumps.
- `bindBatch(ctx, request, batch, channel, objectiveDigest?)` saves one immutable binding, including empty results. `readBinding(ctx, request)` reads it under the reservation. `readTurnOrigin(ctx, request)` tells a later attempt, under its own live fence, which batch and content digest the original attempt got. `undefined` means that nothing was bound. A wrong attempt is refused, and so is one that only took a sealed turn over. `readTurnSeal(ctx, request)` names the attempt that wrote the journal and the digest of an adopted completion. `readRunItem(ctx, runId)` names the item of a run, once its first session is assembled. `readEndedRuns(ctx, runIds)` names those of at most 100 runs whose item is delivered, failed, closed or cancelled. `stageMessage(ctx, request, proposal, channel)` reuses a tool and input digest within a turn.
- `scanMailbox(ctx, request, channel)` returns the deliveries of abandoned turns to the mailbox and ends their staged rows. Scan at the start of each turn, before binding. It lists the staged rows abandoned since the last checkpoint, so a repeated scan gives the same answer. A dead-run scan needs an ended run. `readMailbox(ctx, { logicalTurn, fence })` returns the waiting mail, the bound mail in presentation order and the staged rows. Repair scans and `redirectDelivery` are refused.
- `commitTurn(ctx, command, prepared, rules)` takes the channel functions, the runs domain's `logicalTurnTransition` and the policy domain's `joinLabels`. Supply the checked completion, added labels, the change summary of a result with a commit and any accepted result reference, publications, facts and dispatch intents. The summary must fit the workspace base of the newest assembly in the turn's lineage. A repeated commit with another summary is a conflict. It is stored with the commit and names the head on the run, which is how a stage check finds the work. Work that was given up leaves neither. Only this checkpoint can publish a turn's messages and acknowledge its deliveries together. Questions, spawns and approval requests are refused. Their table names are reserved in the registry. `readTurn(ctx, request)` returns a committed outcome only. `readCommittedTurn(ctx, runId, reference)` finds it by its checkpoint or result reference. `readCommit`, `readReservation` and `readRunTransition` return the stored answer of an identical earlier call, for callers that need files or outside facts for a new one.

Commits and run transitions join the labels of the run, its assignment and its item under the label lock. They raise the labels and the provenance labels of each fact, so give each fact its own provenance ID. A caller can add labels but never lower them. Launch content, message bodies and change summaries are read only through their views.

#### Lock order

After the scope check, claim the activity identity where used. A bump takes a transaction advisory lock on the project and run, including first creation. A reservation takes one on the project and reservation request ID. Each uses a separate command before reading. Then take only the following locks needed by the operation, in order.

1. Lock the run fence for share. Bump, assembly and token binding take it for update instead. A bump inserts the new attempt if needed, updates the fence and revokes the prior token. Binding checks the immutable assembly result then claims the hash. Assembly takes the item for share after the fence, and a new assembly takes the label lock between the two. Assembly inserts the run, session and result in that order. Run transitions take the advisory lock too while the run is still requested, lock the fence for update and update its projection before appending facts.
2. Lock the turn for update. Staging and binding reads take it for share. Fresh allocation inserts max plus one under the assignment's partial unique index. Concurrent identical requests replay the stored number.
3. At commit lock staged rows for update in ascending slot order. Concurrent staging inserts use unique slots. Retry a slot collision in a new transaction.
4. Lock the affected deliveries for update in ascending delivery ID order. Binding locks pending recipients and stores the resolution. Commit locks only this turn's deliveries. A scan first locks the staged rows, then the deliveries, of abandoned turns.
5. Checkpoint locks the project label head, then takes the item for share if it stores a change summary. It updates the turn, staged requests and deliveries, then inserts messages and recipient deliveries in slot order. Append evidence and outbox intents. Lock aggregate counters by kind and ID, then the project feed head last.

Transactions use the five-second lock timeout. Retry the whole activity on a lock conflict.

### Run evidence

`item_evidence(text, integer)` returns the entries and artifacts of one item in the open project, with bodies and labels. An item holds 5,000 of them, including citations. Past that a read gets a final `invalid_request`. Ticket text, findings and turn content are refused before they pass the limit. An agent's records stop at 4,500, so that the item's own facts and its next turns still fit.

- `readRunEvidence(ctx, fence, select)` gives the feature everything stored for the run's own item. It raises the run's labels to those `select` returns and answers after the commit.
- `recordRunEvidence(ctx, fence, input, servingBuild, derive)` appends an agent's record to its open turn. The key comes from the turn and the call. A repeat gets the stored answer and other content gets `conflict`.
- `recordItemText(ctx, identity, text)` registers the ticket text (`ticket_objective`) or the reason a stage was sent back (`stage_finding`, with the assignment as `provenance.sourceObjectId`). The text must carry the `untrusted` label. Put its bytes in the project's file store first.
- `readTurnSources`, `recordTurnObjective` and `presentObjective` serve the messaging feature. The last one raises the run's labels in the transaction that names the content digest.
- `countUnreadMail(ctx, fence)` counts the mail of the run's assignment that no turn was shown.

These take the fence, then the turn, then the project label lock.

### Releases and capacity

These writes take the same project label lock as item transitions before reading state. Activation, revocation and stage resolution claim the activity first. A retry of that activity returns its saved answer without writing. Creation, revocation, admission and pin times come from the first write.

- `recordRuntimeRelease(context, identity, release)` activates a stable runtime. Changing the release while items are open and selecting a canary fail with `not supported yet`. `revokeRuntimeRelease(context, identity, { releaseId, reason, revokedAt })` appends an immutable revocation. A revoked release cannot be activated or used for new admissions, pins or profile lookups.
- `recordItemManifest(context, scope, manifest)` binds one admission ID to one item per project. `readItemManifest(context, itemId)` returns its stored manifest. `recordStageRuntime(context, scope, pin)` uses the resolution scope as the activity input and stores one selection per traversal. A revocation trigger fails with `runtime_revoked` and promotion is unsupported. `readStageRuntime(context, itemId, traversalId)` reads the historical pin. `readRuntimeProfile(context, runtimeManifestRef, profileId)` looks up only the requested profile. `readRuntimeRelease(context, runtimeManifestRef?)` returns that release or the active one with its whole manifest, and `revoked` instead of an error.
- `recordCapacityPool(context, pool)` sets the slot count for a fixed host, profile and provider binding. `readCapacityPools(context, profileId, hostId?)` lists matching pools. `admitCapacitySlot(context, request, options)` remembers pending polls, grants one slot per run and keeps the host across grants. Only the live attempt gets one. It locks the run fence for share before the label lock. When the pool is full it takes back the slots of runs whose stored state is final, and otherwise names the holders in `heldBy`. `releaseCapacitySlot(context, release, releasedAt)` checks the original fence and any supplied grant. A withdrawal without grant fields also closes a request before its first poll. Closed requests always return `no_slot`.
