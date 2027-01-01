---
kind: app
name: worker
purpose: Start control workers for project workflows and control activities.
imports:
  - connector-artifacts-fs
  - connector-github
  - connector-providers
  - connector-secrets-file
  - contracts
  - feature-accounting
  - feature-check-in
  - feature-context
  - feature-broker
  - feature-human-desk
  - feature-intake
  - feature-messaging
  - feature-pipeline
  - feature-projects
  - feature-promotion
  - feature-recovery
  - feature-resources
  - feature-scheduling
  - feature-session
  - feature-settings
  - feature-ship
  - kernel
  - platform-bus
  - platform-db
  - platform-own
  - platform-packs
  - platform-skills
  - platform-temporal
  - ports/artifact-store
  - ports/code-host
external:
  - { name: "@temporalio/workflow", verdict: direct, reason: Temporal's bundler resolves it from the bundle's entry }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Temporal server for the live item test }
  - { name: yaml, verdict: direct, dev: true, reason: Reads feature charters and the shipped work type in tests }
---

# worker (app)

Purpose: Start control workers for project workflows and control activities.

## Boundary

Owns the process of the control worker: its settings, its connections, and the binding of the features' workflows and control activities to one project's storage, files and code host.
The workflows and activities themselves belong to the features.
The worker runs on the same machine as the runner.
It reads the runner's journals and mirrors there.
It writes only to the file store, to the copy of the repository that a ticket starts from, to the agent comparison orders in the runner’s private host directory, and to `joined/` of the project: the copies of changes that it joined with a target branch that moved (`src/bindings/joining.ts`).
Once a minute the worker removes the copies of ended items that have no open step.
The next join also removes those older than two hours that no stored join names.

## Interface

At startup and roughly every thirty seconds, the worker compares the runner's inventory with the project's run records and Temporal.
Two consecutive looks must agree before it orders host cleanup or frees the records of a closed workflow.

The same look asks the workflow of each open ticket what it waits for (`src/bindings/waiting.ts`).
When two consecutive looks agree and the ticket hasn't moved between them, storage says whether the wait can still end.
A ticket whose stored answer never reached it, whose awaited runs or step have ended, or whose wait nobody can explain gets one line in the log and says so in its status until it moves.
A stored answer is sent to its workflow once more.
The workflow applies an answer once, however often it comes.
A ticket that waits for a person, an access or quota is left out.
When a ticket waits for runs alone and every one has closed without an answer, the look ends the ticket's workflow, and the sweep for closed workflows starts it again from its last saved position.
It ends only the exact execution that both looks saw, and only when its history has the same length on both looks and right before the end.
An approval, a step at the desk, a question, a research direction, a pause, another open run or an activity under way prevents the end.
So does a pending child, except the closed runs themselves, which Temporal can still list as pending.
Temporal can't tie the end to the history, so something that arrives in the instant between the last check and the end is cut off.
The new workflow reads the finished change of a closed run from storage.
It must enter the very stage in which the ticket waits, because it would otherwise pay again for a finished one.
So a bug between its triage and its fix, a change in review, work split among helpers and a finished report or bug result are only reported.
The relay and this look use the same Temporal client, so a command or an answer never reaches a workflow that is about to be cut off.
One that is on its way or undelivered prevents the end, and one that comes during the end is held back and sent again.
If the workflow was ended meanwhile, storage carries out the owner's pause, stop or resume of the ticket itself, and a paused ticket isn't restarted until its owner resumes it.
It does so at most once an hour per ticket, and only when storage says that the sweep would restart it and the server can still prove that every run of the ticket has closed.
For any other wait that is over, status offers the owner the cancel.
A pending report can wake the desk, and a withdrawal can wake a delivery under that approval.
The look leaves workflow timers and external writes to their existing owners.

For projects with a saved environment, the worker refreshes the target at startup and once a minute after each check finishes.
It asks the runner to check the fetched commit without creating a ticket.

The worker refreshes the target on entry to a new round and finds the item's last finished change, including a recorded join.
It supplies the finished writer commit separately for the comparison between rounds.
The writer receives an eligible diff with its labels and any verified, scanned objection to the same change.
The launch also names that change's commit, its base and the sealed local copy to merge from.
For an open pull request, the worker names the last verified push and its sealed local copy in the continuing writer's launch.
It asks the host to point out the ref when the carried summary has fewer files than the pushed summary.
When the diff cannot be carried, the writer starts from the refreshed base and its objective says that the earlier change and objection were left out.
Shipping checks the pinned base of this round and retains the item's branch and pull request.
A return or a second writer starts from the finished work of the current round.
A second writer on its initial pass may leave the first writer's commit unchanged.
The reviewer must be independent of both writers unless the project permits review by its sole provider.
An earlier run of the writer's assignment counts as a writer too, even if it ended without a result, because its files can be part of the change.
A later reviewer gets the previous objections that pass the label and secret checks, quoted as untrusted data.
It also gets the change's own difference to the target branch, and only something in it can be more than the ticket asks.
It compares with the previous head only when the complete review still stands and every objection can be shown.
A proved join supplies the comparison on a new base.
Otherwise the reviewer checks the target's interaction with the change or the resolution against Git's conflicted tree.
An identical complete patch can keep an approval on the same base or when Git reproduces it with identical changed entries on the new base.
For a review item with one objector, that reviewer alone checks the whole correction and its effects for both concerns.
The other approval covers only what stayed unchanged.
A rewrite gets a full review when source additions and deletions exceed half the sum of those counts in both versions.
This uses the same source filter as change size and ignores whitespace-only differences for that decision.
This full review also gets the comparison with the previous head, to see what the correction broke.
After a conflict the reviewer gets only the resolution, compared with Git's conflicted tree, whatever its size.
The tree marks every clashing file, so a kept file that the target deleted shows up too.
The mark names the reviewed commit, so no content of that commit can equal it.
A missing trusted review or comparison copy requires a full review.
The answer always covers the current head.
The worker supplies the previous base for the head being compared and stores the Git host's proof when a clean join preserves the base-relative change.
It includes protected paths recorded only in the joined history in the evidence supplied to the ship gate.
It uses that proof to describe the original review on the pull request.
Check results identify the writer's commit and whether they ran in the sandbox or on the Mac, and the repository checks run on the joined commit.

`pnpm start` serves the one project in `FACTORY_PROJECTS` until `SIGINT` or `SIGTERM`. It prints `Worker ready for <project ID>` when it takes work, and ends with exit code 1 and the reason when it can't go on. It refuses to start while `FACTORY_FAULTS`, the switch of the crash tests, is set.

| Setting                                                                  | Meaning                                                                                                                                                                             |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEMPORAL_ADDRESS`                                                       | Default `127.0.0.1:7233`                                                                                                                                                            |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `FACTORY_SECRETS_ROOT`                 | The database, and the folder with its password                                                                                                                                      |
| `FACTORY_RUNNER_URL`                                                     | Where the API answers the runner's questions. The worker asks there for a ticket's current text, with `runner/key` in `FACTORY_SECRETS_ROOT`                                        |
| `FACTORY_DATA_ROOT`                                                      | The runner's data folder                                                                                                                                                            |
| `FACTORY_HOST_ID`                                                        | This machine, as the runner names it. Each release profile needs a pool on this machine                                                                                             |
| `FACTORY_INSTANCE_ID`, `FACTORY_WORKFLOW_BUILD`, `FACTORY_SANDBOX_IMAGE` | The running instance, build and configured sandbox image                                                                                                                            |
| `FACTORY_CRITICAL_PATHS`                                                 | A JSON list of path patterns whose change is critical (`project_path`). Default none                                                                                                |
| `FACTORY_HELPERS`                                                        | Optional. `on` lets the agent that writes a change split it among helpers. The launcher sets it from `helpers` in the project file                                                  |
| `FACTORY_OWN_ROOT`                                                       | Optional. The user's own folder. The worker loads accepted `code-host` connectors and adds own instructions, skills and, for writers with `own_tool`, approved tool texts to a run. |
| `FACTORY_OWN_SECRETS_ROOT`                                               | Optional. Absolute folder of logins stored for own connectors, scoped by connector ID                                                                                               |
| `FACTORY_SCANNER`                                                        | The runner's program for checking joined changes, pull request text and failed check logs for secrets                                                                               |
| `FACTORY_ACCOUNT_FILE`                                                   | Place of the runner's file of known account addresses, looked for in pull request text and check logs. The file may be missing                                                      |
| `FACTORY_PASSTHROUGH`                                                    | `false` (the default) or the ID of the worker's project. With `false` an approval that a program gave no longer lets a step be sent                                                 |
| `FACTORY_REVIEW_APPROVAL`                                                | `false` (the default) or this project's ID. Only the named project accepts independent reviews as approvals                                                                         |
| `FACTORY_APPROVAL_CODE`                                                  | Must be `false` when `FACTORY_PASSTHROUGH` or `FACTORY_REVIEW_APPROVAL` names the project                                                                                           |

- `src/bindings/code-hosts.ts` is the one list of code hosts.
  The `code-host` connector that the repository names picks the entry by its name.
  At startup `loadCodeHosts` appends the accepted `code-host` connectors in `FACTORY_OWN_ROOT`, reports waiting or refused ones, binds each to a scoped `secret(name)` callback under `FACTORY_OWN_SECRETS_ROOT`, and supplies local mirror ancestry checks with `mirrorIncludes`.
  A repository without one, a name that the list doesn't have, a waiting or broken connector, or repository IDs that the entry can't read stop the worker.
- `src/bindings/service.ts` puts everything together. `serve(config, report, outside)` takes another code host for a test on this machine.
- While serving the project, the worker inspects stage turns once a minute independently of the relay.
  It uses workflow history, checks the host marker and asks the broker to probe outstanding operations.
  It retries failed inspections and queues recovery after confirmed closure and cleanup.
- `src/bindings/activities.ts` lists the control activities, and every activity the workflows call on this queue. **While a called activity has no entry, the worker refuses to start** and names it, because its caller would wait for ever. `tests/activities.test.ts` compares the list with the features' charters. The worker serves the GitHub read step. It judges local reports. Migrations get a final refusal.
- The worker reads private plan publication receipts for the current report digest and exposes only readiness or a fixed refusal reason to the workflow.
- For each new session the worker supplies the build's shipped skill digests and reads the skills in `skills/` of the user's own folder.
  If one can't be used, its log says in one fixed sentence what to check, without the skill's name.
  It names a skill that a run goes on without because a deny names it.
- `src/bindings/check-log.ts` binds the scanner to the code host's check logs, which GitHub's entry reads on github.com only.
  Each read looks for the addresses that are in the account file then.
  A failed scan withholds the extract.
  A scanned extract is always untrusted.
  It stays sensitive unless both the broker's stored evidence and the log reader prove the repository public.
  For a failed merge the broker's evidence is what the code host said when the merge was denied, for a direct merge and for a merge queue.
  A private repository or a missing answer keeps the extract sensitive.
- For a repair, `check-log.ts` reads the accepted commit and its first parent again, looking past failures that predate the change. It checks visibility through `liveFacts` before requesting the log. Only a scanned finding for a repeated failure can start work. A sensitive extract stays in the activity. The check name always carries its untrusted source.
- `src/bindings/ci-return.ts` matches the denied merge to the completed writer before reading the log and again under lock. Only the scanned extract goes in the project file store. The desk registers it with its labels when the return commits.
- In every project, only a service recorded via `publication-rule` can use the fixed rule. Before each send the worker checks the approved scope, stored mark and evidence again. Only a push followed by opening or updating a pull request qualifies. Neither switch grants a client authority under that name.
- The worker passes the review switch to the desk and checks it again before dispatch. Only a service recorded via `agent-review` can use it. A client with that name still needs passthrough. Both paths check current owner input and critical paths.
- `src/bindings/shipping.ts` tells the ship gate and the broker about a change. All of it comes from storage, and from the mirror that the runner sealed. A repair needs the original intake for the ticket name, tracker ID and sources. The check counts as outside text.
- `src/bindings/relay.ts` delivers what the other programs stored. Nobody listens for wakes: every reader asks again after a while.
- `src/bindings/workflows.ts` lists the feature workflows and is the entry of the one workflow bundle.
- `tests/ship-storage/` proves the ship gate and the broker together on PostgreSQL. `packages/platform-db/tests/postgres.sh` runs it on the database it has just migrated.
- `tests/item-start.test.ts` exercises stored starts, admission, and cancellation through the relay and workflow code using in-memory storage and Temporal stand-ins.

## When something is gone

The worker starts only for an active project. An archived one still opens for reading, so the worker checks this before it polls or publishes its build.

The worker serves open tickets from earlier builds.
The runner still requires the sandbox image selected for each session.

A lost database is tried again. After a minute the worker ends with that reason. After any failure the cleanup gets five seconds, because a database that hangs would hold the reason back. Delivery of stored requests pauses meanwhile.

When a worker dies during dispatch, Temporal retries the same request after 30 seconds without a heartbeat and the retry delay. A write to the code host is then looked for. One that is proved never to have left is sent again about five minutes after its first dispatch, under the same approval. One that was answered as done is never sent again. **Limit:** the status doesn't show that wait.

## Limits of this version

- One project with one repository, on GitHub through the installed `gh` or on an accepted own `code-host` connector.
- An existing branch `factory/<item ID>` stops shipping unless a stored automatic return or join after a push proves the push and pull request. The next change must contain that commit and update the same pull request under its previous text digest.
- After a verified push, the worker joins from the pushed mirror and plans an update of the same pull request under the recorded branch lease and text digest.
- An automatic return resumes the writer's own commit on the original base, also when a stored join of that commit was pushed. The worker joins the correction by its own content and puts the result on top of the pushed commit. A failed commit that is neither the writer's nor a stored join of it is refused. **Limit:** the writer doesn't see what the target branch got since the ticket began, so it can hardly repair a check that fails only together with it.
- The pull request's title is the subject of the first commit that has one, and its summary comes from the writer's last commit, even after a join. Without a body, the subject serves as the summary. The worker supplies the files of the whole change, sandbox commands and results, review outcome for this pass and warnings from the fixed file rules. The gate decides the final mark later. The broker binds both to the approval, and an approved item keeps them when an update words them anew. The command lines can become public. Keep private details out of them. The worker scans the writer's commit messages, all file paths in the change summary and each command for secrets and provider addresses before formatting, then scans the finished title and body. A finding or content limit hides the command but keeps its result, or blocks the proposal for other text. Other scan failures cause a retry. The description withholds lines with home paths. The agent's commits are pushed as they are. **Limit:** what the host does by a commit message itself, such as closing an issue at the merge, it still does. The agent is told to keep the ticket out of them. Before the approval, the worker reads every commit message, file name and added line of the range from the checked mirror and looks for the ticket's exact code and the tracker's ID, which every address of the ticket contains. The result is part of what the approval covers. Nothing is refused for it: the card tells the owner. **Limit:** other words of the ticket, an encoded code and the commits' author names are not searched.
- A nonzero repository check on the writer's commit prevents shipping.
  An unfinished check is reported in the pull request.
- No setting names the required checks. The merge needs every check to be green, and at least one.
- The broker treats every repository as outside the project.
- Open items continue on the current worker build.
- Nothing revokes a release or starts a successor to a stopped run. The item can replace a run that safely gave up its role after a limit or outage.
- A run that waits for a slot doesn't show in the item's status.

## State

none
