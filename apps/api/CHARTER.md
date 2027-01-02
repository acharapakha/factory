---
kind: app
name: api
purpose: Start the HTTP service and bind operations to feature handlers.
imports:
  - connector-artifacts-fs
  - connector-client-auth-file
  - connector-github
  - connector-linear-agent
  - connector-providers
  - connector-runtime-agy
  - connector-runtime-claude
  - connector-runtime-codex
  - connector-secrets-file
  - connector-stepup-local
  - connector-tickets-folder
  - connector-workspace-clone
  - contracts
  - feature-broker
  - feature-gateway
  - feature-human-desk
  - feature-intake
  - feature-projects
  - feature-scheduling
  - feature-session
  - platform-db
  - platform-own
  - platform-packs
  - platform-scan
  - platform-skills
  - platform-temporal
  - ports
external:
  - { name: "@temporalio/client", verdict: direct, reason: Connect to register a project's namespace during setup }
  - { name: qr, verdict: direct, reason: Draws the approval key as a QR code in the owner's terminal }
  - { name: pg, verdict: direct, dev: true, reason: the live approval proof arranges and reads the database }
---

# api (app)

Purpose: Start the HTTP service and bind operations to feature handlers.

## Boundary

Owns process startup, configuration, HTTP registration, authentication binding, version negotiation and bounded input parsing. Features own target authorization and operation behavior.

## Interface

`pnpm start` listens on `FACTORY_API_HOST` (default `127.0.0.1`) and `FACTORY_API_PORT` (default `8080`). It answers only a request whose `Host` is the address and port it was called on and that has no `Origin`, so a web page in a browser gets nothing. A client must therefore use the address that the process prints, not `localhost`. The process closes the listener on SIGINT or SIGTERM. Public `GET /versions` reports the HTTP families served by registered operations.

The HTTP binding accepts an injected request-bound client authenticator.
Without one, protected requests answer unauthenticated.
The binding checks login before version, route and input.
Credentials stay in the authentication binding and verifier.
Protected handlers receive the validated client principal, parsed input and path parameters.
A handler returns no value for either missing or forbidden targets, which produces the same access problem.
It throws `OperationProblem` with a declared code for any other refusal.
Any other error closes the connection without an answer.
Request bodies are limited to 64 KiB, that of `AddOwn` to 2 MiB and 64 KiB, and to a five-second read deadline, with the connection closed on refusal.

### Items

An approved research plan shows the number of tickets created and the next publication action in work progress.
After three complete empty searches at least a minute apart and spanning at least five minutes, publication checks the ticket marker again immediately before one automatic replay.
A failed or incomplete search is unknown.
Publication reuses the saved tracker ID where available and asks for operator confirmation when the replay is unresolved.
When publication asks for confirmation, an operator on the factory host who has verified the ticket is absent can run `node apps/api/src/bindings/confirm-plan-ticket-absent.ts <data-folder> <project-uuid> <item-id> <ticket-key>` from the repository root.
The data folder is the API's `FACTORY_DATA_ROOT`.
The confirmation applies to the current creation attempt and the publisher searches again before using it.

After three review objections the live round design can settle the ticket's scope.
The API scans the decision and saves its text after the ticket's configured tracker renders the comment and before it posts it.
When the tracker cannot publish a scope comment, the writer and reviewers continue with the ticket's existing scope.
If publication is interrupted, the next turn retries the saved text and the tracker looks for the same marker and body before posting.
The API records confirmation separately after the tracker confirms the comment.
The comment explains how a ticket editor can add a Factory scope override at the end of the ticket description.
The API checks the current description through the same team-scoped tracker before supplying a saved decision to a turn.
A valid override replaces the saved text for that turn after the same scan, including when a publication claim has an uncertain receipt.
The runner stops the affected turn if it cannot read or validate current scope.
The existing owner return and decision paths keep their precedence.

When a live round design splits an item, the runner requests follow-up tickets through the private live-turn endpoint.
The API uses the parent ticket's configured tracker and team and creates the follow-ups in backlog with a reference to the parent.
It saves the plan against the item before publishing and gives each follow-up a fixed marker.
The publisher looks for the marker before creating a ticket and looks again when it loses the reply.
Within five minutes of an uncertain attempt it only looks, because that write can still arrive.
It establishes blocking relations from the original through the follow-ups in build order.
The publisher names unconfirmed follow-ups in a comment on the original when the tracker accepts the comment.
Before a writer or reviewer starts, the API reconciles any unfinished split and supplies the missing titles or the scope of the confirmed follow-ups.

A new start and a ticket preview require an active project that is ready. Set `FACTORY_BOOT_ID` to a fresh UUID and `FACTORY_READINESS_FILE` to an absolute path. An invalid boot setting or only one boot setting stops startup. The supervisor atomically replaces this private file with `{"bootId":"<uuid>","served":["<project uuid>"],"ready":[]}`. Publish the served projects before the API starts. Keep a project in `served` for reads and recovery even when it loses readiness. Only projects in `served` can appear in `ready`. Clear `ready` before stopping. The API reads the file anew for each lookup. A missing, stale, invalid or unreadable file serves no projects.

Without either boot setting, `FACTORY_PROJECTS` alone supplies the served projects. A single project is ready. With several, none is ready. The standalone service can also name its single project through `FACTORY_PASSTHROUGH` alone. With no project configured it does not start with `PGHOST`, and without `PGHOST` it warns once that it accepts no starts.

A repeat gets its receipt even after admission closes. A new start checks before asking the tracker and under the start lock. An unready project declines with `unroutable` and `project_not_ready`. If the project is already inactive or is archived during the tracker read, the API returns HTTP `unroutable` without writing. If it is suspended during the read, the start transaction can still store a declined receipt. History, cancellation and commands to recover receipts stay available.

Set `PGHOST` to serve items. When set, `FACTORY_PROJECTS` must list distinct lowercase project UUIDs separated by commas. An empty value stops startup. With both boot settings, `FACTORY_PROJECTS` is optional and the published list alone controls which projects are served. The launcher separately passes the IDs of all archived projects in `FACTORY_ARCHIVED_PROJECTS`, read once at start. These offer reads only and never open a tracker, and either setting is enough to start. The API lists and serves only projects the caller can open from those two lists. Grants elsewhere give no access. A command accepted while its project was served may finish after the project leaves the list, and the database still blocks writes to archived projects. `PGHOST`, `PGPORT`, `PGDATABASE` and `FACTORY_SECRETS_ROOT` must name a working database, as for the factory tools, or the process does not start. Without `PGHOST` these operations are refused.

Serving items also requires `FACTORY_INSTANCE_ID` for the gateway, the scanner, runner key and account file listed under Factory tools, even when the tool server is off. After authorizing the target and before replaying or writing, the handler checks the serialized command and path parameters and their decoded strings and names for protected values, the caller's bearer and its digest, and secret patterns. This covers owner remarks too. A match or input limit gives `quarantined`. A timeout gives retryable `scan_timeout`. Other scanner failures give retryable `POLICY_STORE_UNAVAILABLE`. These refusals create no receipt. A closed connection cancels the scan.

- `GetAdmission` shows members the mode, limit, revision, drain setting and every open item ID, including starts awaiting delivery.
  Only the owner can use `DrainAdmission` to close new starts or reopen them.
  A drain refuses new starts in that project with `admission_draining` and leaves existing work and the policy alone.
  A repeated command returns its original receipt.
  The operation refuses `expectedRevision` because the change is unconditional.
  With `SetAdmission` the owner chooses the mode, `manual` or `auto`, and how many tickets may be open.
  It follows the same rules, leaves a drain and existing work alone, and starts nothing by itself.
  In the mode `auto`, `auto-start.ts` looks once a minute for room and takes the next ready ticket.
  A running ticket keeps its place through all rounds.
  The same minute timer reads open tickets even when automatic starts are off and logs each ticket that has not moved for 30 minutes without an active agent, at most once per hour.
- `GetDeliveryOrder` tells the project's readers, chat logins included, which item holds the delivery turn, its stage and since when, and which items follow, or that the order is undecided. It grants nothing.
- `AskTicket` and `GetTicketChat` give only the owner in person a conversation shared by all starts of the ticket.
  The API runs a closed question after the receipt commits and scans both model input and output.
  It supplies a short record and reads only the indexed review, single file diff, live output or failed check log of that ticket.
- `GetTicket` asks the tracker for the current text and revision of one ticket, or the reason intake cannot read it. Only the owner in person can ask. The answer must never be cached.
- `SubmitIntake` checks an optional `expectedRevision` against the same read it stores.
  An invalid digest gets `invalid_request` without a receipt.
  A change gets a stored `stale_revision` with reason `ticket_changed`.
  It starts a kind of work that changes the repository, or research.
  It uses the same work type selection as automatic admission, giving an explicit choice precedence over a tracker label, a plan title and the project default.
  It refuses a choice that drops the project's review (`review_weakened`).
  Other types are refused with `unsupported_work_type`.
  The service uses the installed work types and checks for a live release before it reads the ticket.
  It checks release revocation again under the start lock.
  A duplicate start of an open ticket with another work type is declined with `work_type_mismatch:<itemId>`.
  A repeat of the command answers from storage.
  While the tracker gives no answer (a limit, a timeout, an outage), nothing is stored and the caller can repeat the command.
  Until something supplies a project's setup, each start is declined with `project_not_set_up`.
- `GetWorkPath` gives a verified owner the item's stage visits, their queue and release times and the untrusted steps reported by its agents.
  It also gives the scanned output of a failed factory check on the last finished commit of an agent, which `status` shows.
  It says why the latest writer was chosen and what each provider had left then.
  Chat logins cannot read them.
- `GetWorkStatus` answers what is stored and says `unknown` for the rest.
  Unless the owner has taken over, `lastTransitionAt` gives the latest recorded change of the item or any of its runs, or the start while there is none.
  A run whose turn reservation has ended is shown as idle until the next phase is recorded.
  A finished launch under a current reservation is shown as collecting the result until the turn advances or a correction launches.
  `GetWorkReason` gives the end reason or the current wait, including delayed starts and held ticket storage.
  `GetWorkProgress` has the pull request, its merge commit and whether the item waits for a run slot, the checks, the code host or an approval that no longer counts (`approval`), or (`resume`) for a person who lets its stopped run go on.
  Missing workflow history found by the sweep or a declined cancel at this revision takes precedence in `waitsFor` as `workflow_missing`.
  A wait that the worker found to be in vain comes next, as `standstill` with the reason `answer`, `restart`, `review`, `lost` or `unknown`.
  It reads the stored delivery, broker and slot records and asks the code host nothing.
  `GetWorkReview` has what the last review of the change answered, or that it runs or is over without a valid answer.
  A review is over once the item has left its stage, also when its run broke.
  Once the change was sent back, its answer counts as none (`unanswered`), because it is about an earlier change, until the next review starts or the item moves on without one.
  At shipping, a pass without a reviewer turn or a recorded spending refusal reports `none`.
  `GetWorkReviewHistory` gives each recorded review run in start order, including runs from earlier visits to review.
  It quotes scanned answers as untrusted data and names the later review run that settled an objection when the change passed review as a whole.
- For a start refused with `environment_refused`, `GetWorkReason` can include a `Factory-Environment-Failure` header only for the verified owner and the owner's chats.
  The API checks the private build report again before sending its bounded untrusted text and forbids caching the response.
  Missing or withheld reports leave the reason intact.
- A verified owner or an external agent with a takeover login can use `TakeOverWork` once any shipment has settled.
  An agent can also take over active work, which uses the item's cancellation workflow and leaves the receipt accepted until the cancellation finishes.
  Poll `GetCommand` with that command ID, then replay `TakeOverWork` with the same ID to read the handoff.
  If the workflow is missing, the owner must check the item before it can be handed over.
  A takeover login reaches the installation owner's projects and may only discover capabilities, submit takeovers and read its own command receipts.
  Other automated callers are refused before the command is read.
  An applied answer for an agent is a private JSON body with `receipt` and `handoff` fields.
  The scanned `handoff` has `folders` with resume commands when available, `branch`, `pullRequest`, `review`, `actor` and `at`.
  Status and list include `Factory-Takeover-Actors` in row order, with a single row for status and null for a row without an actor.
  For an instance owner each applied answer, including a repeat, lists the cancelled item's available kept folders.
  Only the folder matching a writer's saved workspace can include its Claude or Codex conversation ID.
  Status and list then give `taken_over` with the first takeover time in `lastTransitionAt`.
  The `Factory-Tracker-Status` response header carries an array in response row order, with one row for a single status.
  An observed state is a pair of state and read time.
  A null entry or an absent header gives no observation.
  The existing tracker reads for `GetTicketQueue` and automatic starts request observations by the taken-over tickets' source IDs.
  Work status and list make no tracker requests themselves.
  Observations expire after ten minutes, or after a batched lookup cycle plus one minute to allow for read time.
  A failed queue read clears them.
  The reason and waits disappear, and timing keeps the original end.
- `GetWorkReason` and each `ListWork` row report a scheduled round retry in the existing open reason code, with the time and the reason the last round ended.
- For an open item that went back, they report the return in the same code: the failed checks and whether the merge queue ran them, the reviewer's kinds of objection, a person or program, or why the round began again.
  Numbered returns carry their stored ordinal as the repair round.
  The return stays until an approval asked for after it has been given.
  A return without a recorded reason is reported as unknown.
  A round's reason leaves out file and check names except for a scanned filename in a secret scan refusal shown to the verified owner.
  A failed check is named only after its names passed the scan, and in a repository that isn't known to be public only for the owner's own login.
  Everybody else reads that an unnamed check failed.
- For the verified owner and the owner's chats, `ListWork` and `GetWorkStatus` can include a `Factory-Agent-Reports` response header.
  It holds a JSON array with entries for visible working runs.
  An entry carries the run ID and the time of a progress line or observed agent event.
  Progress entries also carry the line.
  The API scans each note again before release and forbids caching a response carrying notes.
  Missing or withheld notes leave the answer intact.
  Chats still have no access to the messages in `GetRunOutput`.
- `ListWork` gives the status, reason and progress for each item.
  The first page begins with items open for admission, and ended items follow in pages, newest start first within each group.
  `Factory-Work-List-Open-Count` counts the leading open rows and is zero on later pages.
  The first page can exceed the requested page size, up to 100 rows, to show open items and leave room for an ended row.
  When open rows are omitted, the header appends a slash and the total open count.
  All rows of a page come from one moment.
  A cursor still identifies a start by its item ID and a cursor that the project does not know is refused as `invalid_request`.
  An item of an earlier version has no title.
- `ListWorkWithTicketUrls` gives the same page with each ticket's address, when supplied at intake.
  The address is read from the stored intake for active and ended items.
  The separate operation preserves compatibility with published `ListWork` clients, whose closed ticket schema rejects an extra field.
- `ListSuggestions` gives the owner numbered suggestions from verified retro reports in the last 90 days, newest first.
  `AnswerSuggestion` checks the same report and records the owner's first answer for each suggestion.
  The service scans the report and decoded suggestion text before returning either its suggestions or an answer that uses them.
- `ListHandoffs` gives a verified owner what the agents left at the end of their runs, the newest first, and finds it by words and fields.
  An item stands for every start of its ticket.
  The agent's claims stand apart from the facts of the factory, whose duration and cost come from the records of the cost report.
  The answer is scanned and never cached, and text of an agent that had read something sensitive is withheld.
  `RemoveHandoff` removes the text of one for good.
  No stored input of a run holds a copy, but an agent that has already read it may go on with what it knows.
- `GetResult` gives a verified owner the committed brief only if the latest run of the current stage visit completed. It reports `none` when there is no such result, including before the first stage. If the file cannot be verified or fails the current secret checks, the whole result is `unavailable`. Never cache the answer. Quote all agent text as untrusted.
- `ListHumanSteps`, `GetHumanStep` and `GetHumanStepDetails` show the signed-in owner their own GitHub setup step. The list can name one item. The direct read also covers a closed step. `HumanReport` takes only the assignee’s outcome for the revision in `GetHumanStepDetails`. Read older reports with the cursor from that page.
- `GetProjectSpend` gives the owner in person the project's estimated USD spend by UTC month, ticket and start. Each priced subtotal says when to show “at most”. Missing, pending and unpriced attempts are counted separately. Without priced reports the amount is null.
- `GetItemRunSpend` uses the same access rule as `GetProjectSpend` and lists the runs of every start of the requested item’s ticket in time order.
  For an item without a ticket it lists only that item’s runs.
  `GetItemRunHistory` gives the same report with each run’s recorded conversation decision.
  Callers request them directly.
- `GetResearchResult` applies the same checks to briefs and reports. It gives the report of any item whose last stage is `investigate`, whatever its work type, and a brief only for `research`. Only an unanswered brief on a running visit offers a revision. `SubmitDirection` accepts one verified owner choice or decline for that revision, visit and digest.
- With `FACTORY_DATA_ROOT`, the verified owner of both the installation and the project can call `GetRunActions` and `OpenRunFolder` directly over loopback.
  Neither operation changes the published capability lists.
  The read reports whether the run's workspace can open and, for a working run with activity viewing available, the local command to copy.
  Never cache this answer.
  The action accepts an item and optionally a run and editor, checks the run belongs to the item, and returns the editor and a warning or one refusal without a host path.
- `GetRunActivity` is available with the runner address for projects in `FACTORY_PROJECTS`. Each request needs the owner's own login and a current owner grant. It returns the stored run phase and only the current turn's observations. The answer must never be cached.
- `GetRunCommand` gives only the verified owner the latest observed workspace command of the current turn.
  The API checks the answer again and forbids caching.
  A protected value hides both command and lines for the rest of that command.
  A missing snapshot means no command has been observed.
  The text is untrusted and gives no control over the run.
- `GetRunOutput` is available alongside `GetRunActivity` for the verified owner alone. Chats and programs with delegated logins cannot read it. It returns only the live turn's scanned agent text, held in memory. The API scans the whole answer again and forbids caching. Treat each message as an untrusted statement and escape controls when displaying it as plain text.
- `GetSpend` gives the owner the item's agent time in seconds (how long its runs held a slot), its turns, and its tokens as the program reported them: `new_input_tokens`, `cached_input_tokens` and `output_tokens`. `turns_without_tokens` counts the turns that the tokens leave out: one still at work, one that failed, or one whose numbers never arrived. Input counts every call of a turn, so the same conversation counts again each time it is sent. No cost is recorded, so the answer is always incomplete. Only `own` is answered. **Limits:** the time is measured with the worker's clock, so a clock that is ahead of the database's shows too little while a run holds its slot. The time of a run whose workflow was lost runs on until the item is cancelled. After that it ends at the run's last recorded change, which can be too early. A run that ended before its first session was assembled belongs to no item yet, so its time is missing.
- `GetWorkTiming` gives the owner how long an item took and how that time divides, as `session` calculates it from the stored rows. Who `GetSpend` refuses is refused here too, and so is a chat.
- `PauseWork`, `StopWork`, `ResumeWork` and `CancelWork` store the command for the item's workflow, which decides.
  `GetCommand` shows the answer.
  `PauseWork` holds the whole item, also when no run is open.
  Only a person who owns the project can start, pause, stop, resume or cancel.
  A member can read.
  When the workflow cannot take the cancel, the relay checks for closure.
  Missing history gives `workflow_missing` unless the owner supplies the current `expectedRevision` and the exact item-specific `reason` described in the platform-db charter.
- A verified owner can read the remarks and current writer with `GetWriterTalk`. `SubmitSteer` accepts a direct remark for that run at the current conversation revision. The remark counts as received when the writer commits the turn that included it. `AnswerAsk` takes one of the options of an open question at the question's own revision. It approves nothing, and a login for chat can't call it.
- `GetCapabilities` lists the served projects the client can open. A project has no stored name yet, so it is called `project-<projectId>`.
- `GetTicketQueue` answers what the project's tracker last said about its open tickets, and when. All callers share one question and its answer, which is kept in memory. The tracker is asked when it was last asked ten minutes ago or more, or when a caller wants it now and the last question is at least a minute old. A refresh before that gives the stored answer and says from when on it asks again. While it fails, the old answer stays with its time. A refusal by the plan or a wait for its reset gives the reason `rate_limited`. Linear calls run one at a time per project, even across a change of project file. The gateway shares the project's Claude limit with the worker. If it cannot save a refusal, the service keeps the pause in memory. A changed project file closes the old reader and discards its answer, also for a caller who is already waiting. A ticket that this factory works on is `started`, looked up in one read for each call. If that read fails, so does the call. Stopping the service cancels a running question. Each call has 60 seconds at most, and one refresh can take up to 51 calls. After 20 seconds a caller gets what is known, and the question goes on. A member can read, so a member's `refresh` uses the owner's plan too.
- When queue labels conflict or select a kind that cannot run, `GetTicketQueue` carries a `Factory-Ticket-Label-Refusals` response header.
  Each character corresponds to one ticket in answer order, with `c` for conflicting labels, `d` for a disallowed choice and `-` for no refusal.
- `Factory-Ticket-Readiness` explains verification and admission blockers while preserving the original queue body.
  Entries are comma separated in ticket order.
  A dash means no diagnostic, `c` means the candidate changed and `t` means the tracker check failed.
  The optional `s` after the candidate code or at the start of the row supplies a default reason for every unknown dependency with no specific code: the tracker did not give a usable state.
  A row can contain several blocker codes, each followed by its two-digit zero-based dependency index: `r` unreadable, `n` unfinished, `o` open factory try and `u` unconfirmed factory completion.
  If details exceed the 4096-character header limit, a leading `!` marks omitted details and `s` means there is no readable completion evidence for any unknown dependency without a specific code.
- When the tracker's answer holds tickets, `GetTicketQueue` also carries `Factory-Ticket-Ended-Tries`.
  Each character says how the last try of one ticket to do ended, with `d` for delivered, `c` for cancelled, `f` for failed or never begun, and `-` for no ended try.
- Every other command on an item is not registered, so clients report that it is not available.

A decline has no field for a reason. Its code is in `recovery.recoveryRef`, such as `closed_ticket` or `open_item:<itemId>`. `project_changed` means that the project got another file while the ticket was read.

### Factory tools

Set `FACTORY_MCP_PORT` to serve the factory tools of running agents at `http://127.0.0.1:<port>/mcp/v1`. Without it there is no tool server. With it the process starts only when all of this works. Otherwise it stops and names the cause:

- `PGHOST`, `PGPORT` and `PGDATABASE` name the migrated database.
- `FACTORY_SECRETS_ROOT` holds `postgres/factory_app`.
- `FACTORY_SCANNER` is the absolute path of the pinned scanner binary.
- `runner/key` in `FACTORY_SECRETS_ROOT` can be read. This value and the database password in `postgres/factory_app` must each hold 8 to 4,096 bytes. No tool call, answer or item command may contain one of them or an address in `FACTORY_ACCOUNT_FILE`. That file may be missing.
- `FACTORY_INSTANCE_ID` names the instance. The service identity `gateway` of that instance needs a grant on each project.

With `FACTORY_OWN_ROOT` set to the absolute path of the user's own folder, the API can run an approved own tool for a run that holds `own_tool`.
The local launcher supplies the same folder to the API and worker.

While the database is down every tool call is refused. The service connects again by itself.

### Answers for the runner

The runner has no database.
Set `FACTORY_RUNNER_PORT` to answer its questions about live runs at `http://127.0.0.1:<port>`.
Without it there is no such address.
It needs `FACTORY_INSTANCE_ID`, the `PG` settings and `postgres/factory_app` as above, and `runner/key` in `FACTORY_SECRETS_ROOT`.
Each question uses the same served list as items, even before a project is ready.
If the gateway cannot open a project in either `FACTORY_PROJECTS` or the published list at startup, the API names that ID and stops before announcing readiness.
Each later question still checks the gateway grant.
The runner sends that key with every question.
Use a new one at each start.
The control worker uses the same address and key to ask for the current text of an item's ticket, because only the API can reach the tracker.
The API finds the ticket by its ID in the tracker, so a new key after a move to another allowed team changes nothing.
It reads the ticket with the checks of a start and gives no answer if it is closed, out of reach or another one.

The address stores token counts and final timing for executed turns.
It keeps a short window of mapped activity in memory for live turns.
Activity, live text and timing use separate connections from the runner's required checks.
Losing a report leaves the run alone.
It keeps the runner's latest set of available profile digests in memory per project.
After an API restart, new tickets wait for the next report.
Approvals and program access still use the supervisor’s readiness file.
Apart from those that need the tracker, its other questions only read from the database: is a token bound to the live attempt, what was a lost attempt told to run, what must a push respect, and which messages has a turn staged.
While the database is down the runner cannot proceed past a required check.

### Local device logins

Set `FACTORY_LOGIN_ROOT` for both the service and the operator to the absolute canonical path of a dedicated directory owned by the service user, mode 0700. Use a private local filesystem with no links or access grants to other users. Run these commands as that user from the repository root. They exit without starting a listener.

```sh
node apps/api/src/main.ts login create phone --channel ios
node apps/api/src/main.ts login list
node apps/api/src/main.ts login revoke phone
```

Use a case-sensitive device name of 1–40 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit. Creation prints the credential once to standard output. Keep that output private and supply it to the client through `FACTORY_TOKEN`. Use a protected connection for bearer requests. Creating the same device again replaces its credential and starts a fresh 30-day session. The old credential stops working on the next request.

For an owner login, `--channel` accepts `api` (the default), `web`, `macos` or `ios`. For a delegated client, use `login create bot --via bridge` with the intermediary's identifier in the same format as a device name. Use only one of these options. Renewal preserves the original channel or delegation.

`login create chats --chats` makes the login for the chats of the owner. It needs the owner's own login in `FACTORY_TOKEN`. With anything else in `FACTORY_TOKEN`, also a login that has ended, every command that creates or revokes a login or enrolls an authenticator is refused. Without `FACTORY_TOKEN` the other commands work, so the owner whose own login has ended unsets it first. This stops a program that uses its token by mistake. It is no barrier against one that can write the login folder itself.

With the owner's login in `FACTORY_TOKEN`, use `login create <agent> --takeover` to issue the agent's login and `login revoke <agent> --takeover` to withdraw it.
Use the credential as the HTTP bearer or as `FACTORY_TOKEN` or `FACTORY_TOKEN_FILE` for `factory take-over <item> --json`.
The grant expires after the same 30 days as a device login.

`login create <program> --mcp` grants ticket and work reads on loopback, and `--mcp-takeover` also grants takeover and access to its receipts.
Both require the owner and sponsor access to the owner’s projects.
The local return operation accepts the latter login for a Git folder and checks that the original takeover belongs to the same actor.
Use the original flag to renew or revoke either grant.

`login list` returns JSON with device names, expiry in epoch milliseconds, revocation status and either the owner's `channel` or the intermediary's name in `via`. A login for chats also has `chats`.
A takeover login has `takeover`.

The first creation initializes the store. A presented credential gets `login_unavailable` when the service cannot check the store within one second, including when the root or file is missing or unsafe. If the file goes missing after setup, restore it before issuing more logins.

If a command crashes, first confirm that no login command is running. Then remove the empty lock folder with `rmdir "$FACTORY_LOGIN_ROOT/.writer"` and retry the command. If creation stopped before printing the credential, create the same device again to replace it.

### The own layer

`ListOwn`, `AddOwn` and `UndoOwn` read and change what the owner keeps for the whole factory, through `platform-own`.
Only the owner in person may use them, and must own the installation (`_instance`).
A chat, a program with a login of its own and everybody else get `access_denied`, and the tools of a running agent don't include them.
`FACTORY_OWN_ROOT` names the folder, an absolute path.
Without it the three operations are not registered.
The whole input goes through the secret scan before anything is written.
A refusal of the own layer is no HTTP problem: the answer holds its sentence unchanged.
`ListOwn` calls instructions, skills and kinds of work `on`.
A connector or tool is `on` only while its files are the ones that the owner accepted with `factory.ts own accept`, and `waiting` otherwise.
Accepting a `factory` retro suggestion that carries `own` requires installation ownership, writes the proposed file through `addOwn` with `singleFile: true` and the suggestion's title and ID before storing the answer, and reports a refusal sentence while leaving the suggestion open.
`ListSuggestions` and `ListSuggestionWork` mark an accepted own entry `done` only when its commit is present in the own layer, `ListSuggestionWork` measures it around that commit time and includes its commit ID in `Factory-Suggestion-Own-Commits`, and daily retros include scanned own instructions and other entry names.

### Projects of the installation

`RequestProject` asks for one more project and `ListInstanceProjects` shows the projects and the requests. Both take the owner in person or a chat of the owner, and in both cases the owner must own the installation (`_instance`). Everybody else gets `access_denied`. A refusal because of another project names it only to a login that can open that project. What the lookup found is shown to the owner, not to a chat: it includes the first project's profile and the protected paths that were left out. `src/bindings/instance-projects.ts` holds these rules.

`ChangeProject` asks for other settings of a project that is served, for its owner in person only. It takes the command's ID, stores the request for the launcher, and only then does the receipt count. So a refused command leaves no request, and a repeat after a crash finds the request and gets the one receipt. `accepted` says only that the request was taken in. An old revision, or an earlier change that isn't over, is declined as `stale_revision`. What came of the change is in the list, where `requestId` is the command's ID. While its setup closes the project, the one who asked still sees the row. A refused change is a row of its own, and names the open ticket only to a login that can open the project. `changeOf` marks every row whose state comes from a change. A chat that can open the project sees that one is under way, but not who asked, what for, or a refusal.

For the owner in person, the JSON in `ListInstanceProjects`'s `environment` can include `proposedInstructions` from the runner after a scan and a match against the project file.
The same project row reports the timestamped environment build for the saved configuration and scans the failure output before returning it.
The owner can send `{"tools":"Java 25, Maven"}` in the `ChangeProject` environment string or send `{"approveSetup":"…"}` with the exact proposal.
The API checks that text against the private proposal and the queued edit checks the current project file.

The API creates no project. It checks the request, scans it for secrets and stores it in the private folder `FACTORY_PROJECT_REQUESTS`, an absolute path. The launcher carries it out. The answer comes after the request is on disk.

- A repeat with the same `requestId` and content gives the current state, also while requests are closed, but not to a login withdrawn meanwhile. Other content gives `IDEMPOTENCY_CONFLICT`. Two callers never share a `requestId`.
- `POLICY_STORE_UNAVAILABLE` means that nothing was stored: requests are closed, ten are unfinished, or the folder can't be used. A repeat of a finished request gets it, too, while the readiness file can't be read, because the project may be running. The list names the reason if requests are closed.
- Requests are closed with `launcher_gone` without the folder, without a supervisor or once the parent process has ended; with `maintenance` while the launcher says so; and with `restart_needed` if the launcher says so or doesn't publish `additions`.

The list names a served project only to a caller who can open it, also when it came from their own request. A chat sees its own requests. The owner sees those of every chat, but a `requestId` only of their own. Each request shows the repository and team that were asked for. A stored state that the contract doesn't allow counts as unreadable, because clients refuse the whole list for one bad row. The state of a served project comes from the readiness file and only the progress of an addition from its request. A request whose state file can't be read is `checking`, without details, and so is one whose project ID a newer request holds. If the folder can't be used, the list answers `POLICY_STORE_UNAVAILABLE`.

The readiness file may also hold `"names":{"<project uuid>":"<name>"}` and `"additions":{"open":true}` or `{"open":false,"because":"maintenance"}`.
A wrong value there counts as absent and never keeps a project from being served.
When `ListInstanceProjects` reads a project's file for its owner settings, it parses that text once to report `network` alongside those settings and omits `network` when the file text is absent or refused.
For the owner in person, a project row also has `place`: where new tickets work, whether the owner's last choice (`owner`) or the file (`file`) decides, and in `file` what the file says when it differs.
For a confirmed choice of this computer it also has the `readable` folders and the `commands`, unless the secret scan withholds them.

`SwitchProjectPlace` moves the new tickets of a project, for its owner in person only.
Without `expectedDigest` it changes nothing and answers `review` with the words to confirm and their digest.
The same request with that digest stores the command for the launcher, and the answer is `switched` once the receipt exists.
If the words changed meanwhile, or this login was shown them more than five minutes ago or never, it answers `stale_revision`.
A project with `approvalCode: true` is refused here, because only a terminal reads the code.
The launcher runs `project control`, which takes the command only with the verified login of the same owner and then makes the change as `project place` does, with the digest as its confirmation.
The command names the challenge that was answered, so showing the words again never renews it.
It refuses if the owner revoked the login that asked while the command waited.

### Login for chats

A chat may start a ticket (`SubmitIntake`), ask for a project (`RequestProject`) and read what the terminal program reads. `src/bindings/chat-login.ts` names each of these operations, and `src/bindings/http.ts` asks it before it reads the input. Everything else answers `access_denied`: an approval, a rejection, a remark, an answer or report in the owner's place, control over work, admission, settings and existing projects. An operation that is added later is refused too, and a test fails until somebody decides about it. `GetCapabilities` and `GetProjectCapabilities` list only what the caller may use.

The list is not the only lock. The chat opens the owner's projects as a member under its own name, so each handler and the storage that ask for the owner in person refuse it. `openForOwnerOrChat` marks the handlers that a chat may use as well. The approvals give it no role, so neither passthrough nor a plain yes lets it answer one.

The receipt of a start names the login in `via`, its ID in `actorId` and the owner, whose grant it used, in `onBehalfOf`. It has no owner channel. A withdrawn login is refused with its next request. A start and a request for a project check their login once more right before they are stored.

### Approvals

The card names the service's publication rule or independent review when it approved without the owner. The publication rule covers only a push and its pull request. The API grants neither authority.

`approvalBindings({ repositories, owner, approvalCode, ready, passthrough, criticalPaths, credentials, files, servingBuild })` binds `GetApproval`, `GetInbox`, `IssueApprovalChallenge`, `GetApprovalChallenge`, `GetApprovalMark`, `GetApprovalQuestion`, `GetApprovalReturns`, `SendBackApproval`, `SubmitApprovalDecision` and `WithdrawApproval`. `owner` is the person with the first login. The terminal's `approve` and `reject` also need `GetCommand` from `commandBindings`. The service binds them once the installation has a login. `packages/platform-db/tests/postgres.sh` proves them on PostgreSQL, also from the terminal program, with a secret made for the test.

`FACTORY_DATA_ROOT` names the folder where the runner keeps the exact changes. With it the service also binds `GetEntryEvidence`, which gives whoever may read the card the change an approval is bound to before anything is pushed. Without it that operation is not offered. The service only reads there.

`FACTORY_APPROVAL_CODE` says whether approving a merge needs a code. The local launcher takes it from the project file. Plain confirmation and program access apply only to active, ready projects. Recovery elsewhere requires the owner's code even when a challenge was issued while the project was ready. With several configured projects `FACTORY_PASSTHROUGH` must name one of them, and in every other one a program has no right to answer, whatever it can open.

| Value   | Meaning                                                                                                                                                                                                  |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| absent  | A code is needed. While none is set up, every approval is refused.                                                                                                                                       |
| `true`  | A code is needed, and the service starts only if one is set up and readable.                                                                                                                             |
| `false` | The owner answers the challenge with `yes`. So can every program with the owner's own login, but no delegated login and no run of an agent. `FACTORY_API_HOST` must be `127.0.0.1` or `::1`, not a name. |

The code is read from `stepup/owner` under `FACTORY_SECRETS_ROOT`, or from the file that `FACTORY_STEPUP_FILE` names by its absolute path. The local launcher sets the second one, so that the service needs no access to the folder of all secrets. The file is read again for each approval. A missing file or folder means that no code is set up.

Any other value stops the start. The state of the secrets file never decides. The service can't see a tunnel or a proxy that forwards to its address: with `false`, don't set one up.

`FACTORY_PASSTHROUGH` names the one project in which a program with a login of its own (`login create <device> --via <program>`) may approve or send back a merge that no rule calls critical, and approve a critical one whose rules it names, if none of them is the owner's. The default is `false`. The service doesn't start with a project while a code is needed. `src/bindings/program-reach.ts` opens that project for such a login if its principal owns it, and only to the approval operations, `GetCommand` and the list of projects. Everything else stays `access_denied`. A login that is revoked is refused with its next request. An approval that it gave before stands.

`FACTORY_CRITICAL_PATHS` is the same JSON list that the worker of that project gets, by default empty. A card from before a path was added doesn't name it, so a program can't answer that card any more and the owner still can. Anything but a list stops the start.

## State

The client-auth connector manages the login file. The API caches no login decisions.

### Approval code setup

A person sets up their approval code in their own terminal. An agent must never run this command or see its output:

```sh
node apps/api/src/main.ts stepup enroll
```

`FACTORY_SECRETS_ROOT` names an absolute folder with mode 0700. The secret appears once, for an authenticator app: as a QR code made in this process, where the terminal is large enough, and as a key to type. It is stored only after a correct code, which is typed without being shown. Three tries keep the same secret. Then nothing is stored and the next run makes a new one. The recovery codes appear once, before the file is replaced, and are stored as hashes. A second setup asks for a valid code of the first, with one try. Without a terminal for input and output, the command refuses.

The setup can't know which recovery codes an approval has used, so a used one still allows a new setup. It doesn't repair a damaged file: the owner deletes that file and sets the code up anew.

### Project change confirmation

Set `FACTORY_PROJECT_FILE` to the project file in force.
The settings explanation and history offer `project settings allow-questions <project UUID> <revision> [--command-id <id>] [--yes <digest>]` when the release serves the tool and the project alone denies it or a skill of the release.
It names every denial that it takes back.
Only tickets started after confirmation get them.

In a terminal the operator shows the project UUID, change, revision and command ID before asking the owner to confirm.
Only a project with `approvalCode: true` requires six hidden digits in an interactive terminal and shares the installation owner's spent codes and lockout with approvals.
Otherwise the owner can type `yes` in a terminal.
Without a terminal the first call shows the change and its digest and issues no challenge.
Only `project place` issues it then, and the call with `--yes` needs the same `--command-id` within five minutes.
With the owner's terminal login, `--yes <digest>` confirms only the same change while the code is off.

`project place <project UUID>` tells the owner where the agents of new tickets work, whether that is the owner's last choice, what the file says, and the folders and commands that count on this Mac.
`project place <project UUID> sandbox|mac [--readable <path>]... [--install|--build|--test <command>]... [--command-id <id>] [--yes <digest>]` moves new tickets there through the same confirmation and `switchPlace` of `feature-projects`.
For `mac`, folders and commands that aren't named are those of the project file.
It needs the owner's terminal login, refuses every other login and refuses on a computer that isn't a Mac.
Open tickets end where they began.
A confirmation expires after five minutes.
Incident confirmation always requires a terminal and a readable file for every project that is not archived.
If any of those projects requires a code, so does the incident.

The launcher calls `archiveCommand` in the process holding its exclusive start lock after checking that no earlier programs remain. A repeat with the same project and command ID recovers the receipt without spending another code.

Under that same lock, `offlineTakeover` checks the owner's terminal login and project grant, copies saved Git workspaces and scanned transcripts to a private directory outside the runner's cleanup root, and records the existing takeover receipt.
Before recording the takeover, it also restores the exact commits from sealed writer mirrors into independent checkouts in that directory.
An unreadable journal or unrestorable sealed change stops the takeover.
The local operator's `returnWork` checks the same terminal login and project grant, copies the selected folder's Git tree into a private snapshot and records the return only after the snapshot is available.
The launcher supplies the Git command runner to `returnWork`.
Before copying, the operator verifies that the folder and the project's current target share the takeover round's base.
A manual completion uses the same project grant and needs no workspace.
For a cancelled or failed item, a missing mirror is reported as an unavailable revision and any remaining saved work can still be taken over.
For an open item, it verifies the related Temporal executions before ending them and uses the existing lost-item cancellation transaction.
It refuses an open shared step or missing workflow history.
The handoff identifies saved paths, matching native conversation IDs and any unavailable revisions.

### Project setup

The owner sets up a project from a file:

```sh
node apps/api/src/main.ts project setup project.yaml
```

| Variable                                  | Meaning                                                                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `FACTORY_TOKEN`, `FACTORY_LOGIN_ROOT`     | The owner's own login. A delegated login is refused. The first login that sets up a project owns the installation.     |
| `FACTORY_SECRETS_ROOT`                    | Holds `postgres/factory_migrator` and `postgres/factory_app`.                                                          |
| `PGHOST`, `PGPORT` (`5432`), `PGDATABASE` | The migrated database.                                                                                                 |
| `TEMPORAL_ADDRESS` (`127.0.0.1:7233`)     | Where the project's namespace is registered.                                                                           |
| `FACTORY_DATA_ROOT`                       | Absolute folder with mode 0700 for artifacts and repository copies.                                                    |
| `FACTORY_INSTANCE_ID`                     | Names the instance. Its `worker` and `gateway` get access to the project.                                              |
| `FACTORY_HOST_ID`                         | The same as the runner's. Each profile gets one run slot on this machine.                                              |
| `FACTORY_WORKFLOW_BUILD`                  | The same as the worker's. The release names this build.                                                                |
| `FACTORY_ACCOUNT_FILE`                    | Known addresses, a `provider: address` line each. May be missing. Setup refuses a match in files or history.           |
| `FACTORY_CLAUDE_PROGRAM`                  | The installed Claude program. Setup asks for its version only.                                                         |
| `FACTORY_MODELS`                          | Optional JSON map of model profiles found on this machine. Setup gives them every role instead of the file's.          |
| `FACTORY_CODEX_PROGRAM`                   | Absolute path required for a Codex profile. Setup asks for the version and bundled model list.                         |
| `FACTORY_AGY_PROGRAM`                     | Absolute path required for an `agy` profile. Setup asks for its version, tool servers and plugins, and starts no turn. |
| `FACTORY_SANDBOX_IMAGE`                   | `<name>@sha256:<digest>`.                                                                                              |
| `FACTORY_LINEAR_PLUGIN`                   | The folder of the Claude plugin with Linear. Needed when the file names `connector-linear`.                            |

In the file, a GitHub repository has the `codeHostInstanceId` `github:gh:<hostname>:<account>` and the `externalRepoId` `<owner>:<name>`. The installed `gh` supplies the login. Only the remote Git calls and one read of the target branch's rules receive it. The command's answer says in one sentence that the factory merges an approved change itself, directly into the target branch, and which reviews and resolved conversations GitHub requires there. For a branch that requires a merge queue, it says the factory uses the queue for approved changes. If GitHub doesn't require checks and an up-to-date branch there, the same line says so. If the rules can't be read, it says that. That never refuses a setup and changes nothing on GitHub.

`src/bindings/code-hosts.ts` is the one list of code hosts, for setup, repository claims and pull request links.
The `code-host` connector whose `connectorInstanceId` matches a repository's `codeHostInstanceId` picks the entry by its name, and setup refuses each `code-host` name that isn't in the list, also one that nothing uses yet.
`project setup`, `project check` and `project inventory` append the accepted `code-host` connectors in `FACTORY_OWN_ROOT` to the built-in entry, giving the refusal sentence when a project names a waiting or broken connector.
An own code host takes `<owner>:<name>` as `externalRepoId`, opens with a scoped `secret(name)` callback under `FACTORY_OWN_SECRETS_ROOT`, leaves pull request links out, and says plainly during setup that branch merge rules aren't reported.

`src/bindings/trackers.ts` lists the ticket trackers.
The `connector` of a project's `work-source` picks one by its name.
Setup refuses each name that isn't in the list, also one that nothing uses yet.
At its start the API looks at the first tracker of each project that it serves and can read, and names one that isn't in the list.
Neither opens another tracker instead.
Project setup and project check also recognize accepted worker-runtime connectors in `FACTORY_OWN_ROOT`.
Setup uses the named connector to read the program pins of each own profile.

The API, `project setup`, `project check` and project team discovery share a loader that appends the accepted `work-source` connectors in `FACTORY_OWN_ROOT` to the built-in entries.
The folder name, the exported ID and the project's `connector` are identical.
An own tracker must have a title usable in a team search, and the loader refuses a title already in use, ignoring case.
The API reports a waiting or refused connector at startup, and setup gives the reason when a project needs it.
For a ticket read that names a missing tracker, the API checks once more for accepted connectors, sharing a check among concurrent reads.
Loaded connectors stay in use until the next start.
An own connector opens with the project's `connectorInstanceId`, `allowedTeamIds` and a `secret(name)` callback that reads only from the connector's folder under `FACTORY_OWN_SECRETS_ROOT`.
Its optional team search receives the same scoped callback.
The launcher sets that root to `secrets/own`, and the callback reads the current value on each call.
A failed read names the command to supply the login.
Ticket text goes through the existing intake checks.

The first entry is Linear (`src/bindings/linear-tracker.ts`). Its `connectorInstanceId` is `linear:agent:<organization ID>:<organization name>`. Before a project opens, its login is asked for the organization and every team. Ordinary setup skips that call for an unchanged active project.

The second is a folder of Markdown files (`src/bindings/folder-tracker.ts`).
Its `connectorInstanceId` is `folder:<name>`, with a name of at most 16 letters and digits that begins with a letter, and a ticket's key is `<NAME>-12` in capitals.
`allowedTeamIds` holds `<name>`.
The folder is `tickets/<name>` in `FACTORY_DATA_ROOT`, and setup says so if it is missing.
The factory never changes a file there.
A delivered ticket doesn't start again by itself, but a ticket that waits for it stays blocked until its user sets it to `done`.

Tracker status changes are off by default.
After checking the team's automations, the owner can add its ID to `trackerStatusTeamIds` in the project file and restart.
This permits writes for the started, completed and unstarted steps on that team, including outstanding work, when the tracker supports status sync.
The launcher passes only those permissions as `FACTORY_TRACKER_STATUS`, a JSON array of objects with `projectId`, `connectorInstanceId` and `teamIds`.
An empty array switches off updates for every configured project.
For a running plan, the API publishes the report recorded in its review traversal after verifying the exact approval from an independent provider.
Publication writes a private receipt for that report digest when the tickets are ready or publication is refused.
An invalid list can be replaced by a newly approved report.
A recovery-only start omits the setting and leaves outstanding updates alone.

The API checks each configured project at startup and retries until the project is active and served.
With no permission it stops checking that project once settlement succeeds.
Otherwise it checks again one minute after a successful pass.
Only pending sends and unsettled writes use status sync.
On Linear they share the project's tracker queue and quota.
Linear background reads give the owner up to six turns to queue more calls.
A Linear claimed write and its read-back each join the queue immediately.
A pass looks up each team's workflow at most once.

A connection failure, timeout, lost login or quota limit ends the pass and doubles the project delay up to 30 minutes. A failure confined to one ticket or team is logged and the pass continues. The API remembers failures in memory and doubles the delay for each affected ticket or team up to 30 minutes. Fresh work goes first, then retries in order of oldest failure. This lets other tickets through even when a refusal looks like a connection failure.

A conflicting state, archive, missing ticket or team, or ambiguous mapping leaves the ticket for the owner.
The API logs the item, desired status and reason on that transition.
Correct the status in the tracker.
The factory leaves the ticket alone until the desired status changes, even after restart.
An unclaimed step with no state of its kind rests quietly until the desired status changes.
Shutdown cancels reads, finishes a claim already in progress and waits for the write and read-back before closing storage.
After a forced exit, verification resumes if the team is still enabled.
An unsettled write blocks another try of that ticket.

Removing the team or tracker drops unsent updates.
If a write might have gone out, the API logs `status_updates_off` for the owner to check in the tracker.
Both outcomes allow archive.
Enabling the team again leaves those updates alone.
The next change of desired status can go out as usual.

`project abandon <project ID>` is the launcher's, for an interrupted setup that can't be finished. It marks the project as failed at step `access`, so that it holds up no update or recovery. A project that isn't in provisioning stays as it is.

The launcher's `project find <request> <first file> <project ID>` runs only while checking a request. It needs the owner's own login, and the request must be of the same installation. Whoever may ask, such as a chat, can have made it. Only an active project can supply the settings. It looks up the repository and team, then writes `<key>.draft.yaml` and a JSON summary `<key>.found.json` with `ok: true` beside the request. A refusal writes `ok: false`, a code and possible team matches. Both exit successfully. The launcher checks the whole set of files before setup.

`project edit <request> [profile...]` writes the next version of a project's file for a change request. It reads `<key>.earlier.yaml`, the launcher's exact copy of the file, looks up the teams that the request names, and writes `<key>.draft.yaml` and `<key>.found.json` as `project find` does. The other arguments are the profile names of all other projects. If the project has one of them too, a new model or effort usually gets profiles of its own. With an automatic Codex reviewer the command refuses a change that would need a separate primary profile. It opens no database and changes no project.

Project addition asks the listed trackers that expose `find`, including Linear, unless a tracker title qualifies the search as `Tracker: Team`.
A tracker can require an explicit qualifier, as the folder of tickets does, and report an unreadable source before a draft is written.
An exact match can supply settings even when another tracker needs a login or gives no answer.
A request can name installed providers for the draft's automatic models.
The launcher checks those IDs against the installed model catalogue before discovery.
Only the verified owner outside a chat can specify `allowedHosts` or get `internet: open` by omitting the list.
`RequestProject` stores the decision at acceptance and returns it on every reply.
Chats, requests with an explicit list and older requests without a stored decision use `internet: listed`.
Discovery skips package checks for open access.
For listed access it checks the root Node package registry requirements and refuses additions with missing hosts before setup.
For listed access, `found.approvedHosts` records the supplied list or an empty list if none was supplied.
`found.allowedHosts` stays empty for older clients.
The owner can see which required hosts were missing.
For a live addition it asks project setup to initialize automatic admission at first activation.
An ambiguous search reports qualified choices only when matches come from multiple trackers.
Each qualified choice uses a full name or key that resolves to its team on that tracker.
An own tracker's team is displayed with its tracker title and its full name, or with its key when the full name is too long.
The owner's own login sees the installed and pending teams as team IDs with readable names.
Names come from the corresponding tracker instance, and an unavailable name leaves the ID and a notice.
For Linear, projects share one workspace lookup per plugin login through the ticket quota queue.
The project list returns known team names immediately, including stale names, and schedules a shared background lookup for missing names or names at least an hour old.
The API waits thirty seconds before retrying a failed lookup and retains the last known names.
It scans names before saving them in private files under `FACTORY_DATA_ROOT/team-names` and again before returning them to the caller.
Background lookups have a deadline of twenty-four seconds for every tracker, and shutdown cancels reads that accept cancellation.
The project list gives the verified owner the shared model discovery snapshot and its completion time once discovery has finished.
The API refreshes models in the background on startup, after it observes a shipped or accepted own provider program change or a dedicated login file change, and on a read of a snapshot at least an hour old.
The login watcher excludes the Mac Keychain, so changes held solely there may take until the next hourly lookup to appear in the project list.
Reads retry an unreadable or signed-out provider after thirty seconds, with the last known models marked unavailable until discovery succeeds.
The launcher still checks a proposed model change with its own discovery before applying it.
The project list reuses completed rule scans of identical bytes during the life of the pinned scanner, and repeats exact checks with the current request's protected values.
A change reads the project's file first and asks only its existing tracker to resolve supplied names or keys.
Supplied IDs go directly into the draft and the new setup checks the tracker with that allowlist.
A team must belong to the project's existing tracker instance.

`project check <file>` says whether the file is well formed and names a work type that can run. It needs no login, no database and no network. It checks the model and effort syntax of every profile with its connector. An optional `profiles` map adds named Claude, Codex or Antigravity (`agy`) profiles with `provider`, `model`, `effort` and `modelClass`. A choice in `settings` under `project.bindings.{role}` needs a nonempty `chain` for each active role.

When no ticket is open, setup skips an unreadable profile only if no role uses it. The warning names the profile and how to check the program. Without choices, every stage with an agent uses the primary profile. To choose separately for implementation and review, list each role’s profiles (the ticket draws the order of their providers), with the appropriate model class. For example, with `ticket_with_review`, primary profile `main` and an additional Codex profile `second` of class `review`:

```yaml
settings:
  "project.bindings.{role}":
    lead: { chain: [main] }
    validator: { chain: [second] }
```

Every new ticket requires profiles that are in the active release and available on the runner, including when every stage uses the primary profile. With role choices, the available profiles must satisfy all required differences between the active roles at once. A single profile fixes the choice. With several, the run chooses again after a plan limit or a confirmed outage. A refusal names the profile in `profile_missing:<id>` or `profile_not_checked:<id>`. The runner compares program and settings digests again before launch. A review added at ticket start to a project without validation uses the primary profile.

While tickets are open, a project keeps the release they started with, also when a program, the image or the factory changed, or when a program cannot confirm its settings.
The command then succeeds, writes nothing and says what is different and how to restore the dependency.
When a change affects turns, setup reports that the project is waiting for pinned dependencies and lists its active ticket and item IDs.
The local launcher uses that report to keep the project readable and hold its worker and runner until a full start checks the dependencies again.

The owner applies the project file. Its `workType` sets the project's rule, and a start cannot select a type below it. A changed file is taken while no ticket is open, for example with another `workType` or other settings. The project is closed until the setup has finished. While a ticket is open, the change is refused and the answer names that ticket. Once a ticket was started, `configuration` and `profileId` are fixed, and a file that loosens a protection, also by leaving out a stricter value, is refused. Another `projectId` makes a new project. Stop the services before the change: a worker and a runner read the setup only at their start.

A failed step is named, and the same command repeats it. A second run changes nothing. The output holds fixed text, setting names, line numbers and project, profile and ticket IDs. The command loads its parts only when it runs, so the service itself never holds the operator's functions or a Temporal client.
