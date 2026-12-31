---
kind: feature
name: broker
purpose: Authorize, dispatch and verify approved changes on a code host.
owner: core
imports: []
external:
  - { name: "@temporalio/activity", verdict: direct, reason: a retry at the end of a settle time }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Dispatch heartbeat tests }
entries: ["./activities", "./api"]
activities:
  imports: [contracts, kernel, domain-effects, domain-policy, platform-db, platform-temporal, ports/code-host]
  implements:
    - effect.dispatch.v1
    - effect.probe.v1
    - effect.propose.v1
    - effect.reconcile.v1
    - effect.settleRound.v1
api:
  imports: [contracts, domain-effects, domain-policy, ports/code-host]
---

# feature-broker (feature)

The broker binds a shipping proposal to the repository, exact revisions and rendered text.
Every repository counts as outside the project for delivery.
Each write spends one approved step.
A publication ends when the push and pull request are verified, and `readPublication(body)` gives their proof.
A separate merge needs its own approval and checks the live pull request against the published number, head, base and text.

## Boundary

The effects and policy domains decide transitions. The code host supplies live facts, rendering,
conditional writes and probes. A trusted binding resolves the project, checked local mirror,
provenance, existing pull request and policy inputs from stored records. The workflow supplies
identifiers. It cannot supply a path, choose a login or assert a successful observation.

## Interface

`./activities` exports `brokerActivities({ store, host, clock, repositories, ... })`.
It returns the four validated activity handlers.
`brokerStore(context, { resolve, access })` is the store on the project's database.
Both functions read storage only through the `read` they receive.
`publishedChange(texts, ticket, { title, body, branch }, home)` lists where a change names its ticket or a private path, for the resolver's `published`, which the approval covers.
A private path is the home folder of whoever runs the worker, as that exact text.
Other spellings and other people's folders aren't searched for.
`publicationFindings(source)` gives the gate both searches.
A missing path search stays unknown.
`pullRequestText(commits, facts)` makes the title and summary from the commits and reports changed files, sandbox evidence, review and known file risks.
When the last commit body has `## ` headings, those bounded sections lead the pull request with sanitized prose, one-level nested lists and safe `mermaid` blocks (unsafe ones become plain code blocks), and `Summary` lists only the changed files.
A dispatch gives `resolve` the text its operation was approved with, to keep it.
`readShipment(body)` gives the ship gate the merge proof, the verified pull request and whether the factory ever began to send a merge of its own.

`readFailedMerge(body, request)` gives the checks and verified pull request of the exact attempt that ended the operation for a failed check.
A failed queue group keeps its own tested commit and checks beside the approved head.
The `publicVisibility` of the proof is true only if the merge read of that attempt said that the repository is public.
A merge that runs out of attempts ends with `ci_dispatch_exhausted` and gives no such proof.
`readChange(body)` from `./api` gives a reader the operation's branch, pull request, merge commit and what its last answer waits for.
It reads the broker's own calls and probes, never the title or text of the change.
A denial for failed checks names them while the item is returning the change to the writer.
`readFailedCheck` names the checks that denied one attempt of the merge and says whether the merge queue tested them.
It also gives what the caller needs before it shows a name: all names from the code host for a scan, and whether the repository was seen to be public.
`readChecks` gives the last known check results without operation bodies.
It omits the original failure while the broker waits for a rerun.

- `effect.propose.v1` records a plan and refreshes facts while planned. Only gate assessment may follow.
- `effect.dispatch.v1` sends heartbeats while it checks one approved step, commits its reservation and calls the host.
  Before reserving each push the broker reads only the target branch tip, even for a merge queue.
  A moved or missing target stops the push with `base_moved`.
  A missing target voids the approval.
  A moved target leaves an unused approval available for a proved join.
  If an earlier push was attempted but every attempt was released before sending, a moved target closes the operation as `refused`.
  An unreadable target leaves the push proposed under the same approval.
  The push uses the approved lease.
  A new pull request uses the approved text and operation ID without a preliminary host read.
  An update checks the previous text on the named pull request.
  A push whose approved lease and head are the same can succeed by reading that exact branch and commit without writing.
- `effect.probe.v1` checks the recorded target.
  A matching observation verifies a reported success.
- `effect.settleRound.v1` reconciles the old traversal at a round boundary, leaving an inconclusive receipt open for another probe.
  When settlement closes an incomplete shipment, the operation closes and its approval is voided in the same transaction.
- `effect.reconcile.v1` verifies an uncertain call using the broker's own matching probe evidence.
  The workflow cannot make an owner decision.
- `closeConflictedMerge` locks the approval for a planned merge on a published change.
  It records `target_changed` if the approval is still pending and recognizes the same outcome on retry.
- `closeForJoin` closes a delivery whose merge was denied because the target moved, after checking the verified push and matching open, unmerged pull request. A retry reads the stored evidence. After the new push, a pull request still showing the previous base waits for the host to catch up.
- For an ended item, `recoverShipment` checks the stored target without sending another write. It returns `pending`, `needs_owner` or `settled`. After a verified push and pull request the worker can abandon the operation if the merge was never claimed, or if every attempt was rejected or released before it was sent. The same holds after a verified push whose update of the pull request was never sent. A push found after a proved absence still needs the owner. The worker reads the branch and pull request again and records the factory's decision with the matching commit and unmerged pull request evidence. A host that can't be read for the moment waits for another sweep. A conflict needs the owner, and so does a lasting refusal, such as a rejected login or a missing permission.

- Once shipment recovery settles, the broker can close an open, unmerged pull request that the item itself opened at a verified push from the same item, including one that updated the pull request.
  It identifies the pull request from stored proof and uses the host’s expected-head check.
  It gives a public reason, leaves the branch in place, and logs unreadable facts and refused closes.
  The broker checks for a takeover before contacting the host.
  If the owner takes over after that check, the pull request may still close.
  Turn release proceeds independently.

- A verified owner can adopt a matching result or abandon the rest of the operation once no step is uncertain. Only authoritative absence can release a reserved use. An owner check rechecks uncertain writes and prior absences. A verified step stays verified after later edits. A step whose attempts were all rejected needs no further proof. If a probe once judged one of them absent, that write is looked for again. The decision records the owner and cites the probe when one was needed.
- `readRecovery(context, operationId)` says where the operation of an ended item stands, how many observations it has and which found push waits for its owner. `answerFoundPush(deps, operationId, { answer, commit })` stores the owner's answer with owner, time and evidence, once per operation. It covers a push that landed after its absence had released it, and another commit on the branch. The branch is read again first, and `commit` has to be the one seen last. `accept` needs the approved commit, no denied step, and an approval that nothing but the end of the item closed. `by-hand` leaves the step's effect unknown, but the step then holds up nothing. A plain check adopts a match unasked only while that approval stands. Finding a released push changes no receipt, because an unsettled step would hold up the project's deliveries.
- **Limit.** There is no command to abandon an unknown outcome where no push was seen. A conflicting merge, a missing success or an absence that cannot become authoritative can hold the claim and block updates indefinitely. Compare the stored operation and its last observation with the remote branch, pull request, merge commit and parents before rechecking.

## State

The store serializes changes to an operation and locks its approval together with invocation rows.
It commits the changed records together, rolling back on error. It drops approval notifications,
because nothing receives them yet. The approval keeps its cause and time.
A storage error that is final becomes a refusal the workflow does not retry.
After committing the reservation, the broker locks the approval again immediately before the write.
A withdrawal before that check stops the write. Once the check passes, the call is in flight.
A withdrawal between the check and the host receiving the call cannot recall it.
The item then stays in `stopping` until the result is known, and a merge that was done counts as delivered.
A merge isn't sent while another operation of the project has a write out: it waits as for its checks, then reads the target again.
The write runs outside the transaction. A lost result leaves the invocation reserved until proved.
An attempt whose result is unknown is answered as `uncertain`, one that was seen to succeed as `observed`.
An absence releases a reserved use only when the connector's probe read everything, its settle time for
that kind of write had passed since the recorded dispatch when the read began, and no attempt of the step
was ever answered as done. An answer that comes after the release makes the next attempt end as sent.
An absent push counts only on the item's own branch, `factory/<itemId>`. If the first push lands after the
proof, the host refuses the second one, and the probe adopts the approved commit. If the item was cancelled
or its approval voided by then, the branch with the approved commit stays on the host. Nothing removes it.
On the item's own branch, an exact read of the approved old revision after the settle time also proves the push's effect absent.
The broker alone judges that and passes the judgment on as `authoritative`. The step is then `proposed`
again, and a new attempt goes through the whole check.

Before polling checks the broker reads the pull request on each attempt.
If that read fails, the broker waits with `host_unreadable` and skips the checks.
A confirmed merge conflict on an open pull request voids the approval with `base_moved` at once, even for a merge queue.
The code-host port judges the checks of the approved commit with `judgeChecks`, including any that the project requires.
The broker records a wait as `proposed` without reserving the merge.
The reason in `recoveryRef` tells the workflow what the merge awaits unless a check simply still runs.
The broker verifies the pull request and base against the approval when the checks pass or a failure needs diagnosis.
Recovery of an uncertain write and observation of an existing queue entry can still find a completed merge.

The broker remembers each failed check even while others still run.
Before a merge the same check must pass, with the same name, kind and app.
If it disappears or is skipped, the merge waits with `ci_check_missing` even when the rest are green.
As soon as all checks finish and any has failed, the broker reads the checks of the approved target commit.
It waits for unfinished target checks and answers `ci_base_failed` if every failed check also failed there.
That wait ends when the target moves (`BASE_MOVED`), its checks pass or the workflow reaches its limit.
With a merge queue, a failure specific to the change still counts even if the target moved.
A change that repairs the target (`repairsTarget`) counts the failure as its own unless the queue's target has moved on.
For a failure specific to the change, the broker records the failed checks and the intent to rerun them and waits.
On the next poll it checks the approval and head again and commits its claim before asking the host to run the failed jobs once more.
While waiting, the broker answers `proposed` with `ci_failed` and the names of the failed checks in `recoveryRef`.
After an acknowledgement the broker only observes the rerun, even if the host still shows the first failure.
If the worker loses the result, the next poll needs evidence that the rerun started or the failure goes to the writer.
Green checks allow the merge under the same approval.
If the rerun fails or cannot start, the broker immediately denies the merge with the names of the failed checks.

Once the time stored with the item, `ciWaitUntil`, is over, nothing is sent.
The broker checks that deadline after reservation just before the call, releases the use and leaves the step `proposed` if time ran out.
A merge that already landed can still be adopted by a matching probe without another write.

A fact that can't be read says nothing about the target.
The step is then `proposed` with `host_unreadable`, whatever its action, and the approval stays.
A known change stops the step even when another fact is unavailable.

The approval covers the repository even if its readers, integrations or upstream workflows change.
The broker does not list them or predict which jobs will run.
The gate still checks the change itself for critical workflow and action changes in the local copy.
The broker verifies earlier records with their original binding, including the workflow facts and previous pull request digest.
It can settle an earlier write but sends nothing new under that approval.
Before the first reservation it returns `approval_withdrawn` so the gate can ask again.
After shipping has begun it returns `approval_outdated` for a new write.

Before a direct merge or queue entry the broker requires green checks on the approved head, including those required by the target branch.
One query gives the pull request identity, branches, head, normalized text digest, current target tip and queue information.

A missing target branch voids the approval with `base_moved`.
A different target commit stops a push or direct merge unless a required queue permits the push.
Before the operation spends any use the decision stays available for a proved join.
The broker checks the joined assessment under the original approval lock and still requires the current binding, step digest, live conditions and green checks for the exact joined head.
The request's step digest selects the assessment for the first reservation, and later steps use that assessment.
The publication rule can cover an update of the same pull request without spending the merge use.
Once the operation's own push is verified, it can open or update its pull request even if the head lacks the new target commit.
An update may also show the target commit read in the same look.

For a direct merge the approved head must contain the approved base in the mirror.
A queue can advance its target.
The host compares the approved head at the write.
The text, base or checks can still change after the observation.
Publication proof keeps the approved base.
After `base_moved`, `closeForJoin` can record the base the live pull request shows.

When the branch requires a merge queue, its rules require checks on the group, so the broker waits for GitHub
to confirm that the pull request merged exactly the approved head into the approved branch, even if its tip moved.
If the queue itself takes the change out for `failed_checks`, the checks of the commit that it tested (`groupHeadSha`) are read and
stored with the attempt. The merge is denied at once with those checks, and `readFailedMerge` gives them, so the change goes back to
its writer. Without a tested commit or a failed check on it the merge is refused. `merge_conflict` leads to a join.
The broker removes a waiting entry when it denies or holds the merge.
After the stored deadline, round settlement removes the entry and closes the shipment, or proves a merge that already happened.
The sweep of ended items removes the entry when the item ended first, for example after a cancel.
After a withdrawal the ship stage asks once more, so that the broker denies it.
A first step whose approval was taken back before is denied with `approval_withdrawn`. Nothing was reserved, so the operation can be approved again.
An approval whose giver no longer counts doesn't end the item, because the change is still good. That happens to a program's
approval when the owner turned programs off, named another critical path or said something since. Before anything was
reserved it is voided with `policy_tightened` and denied with `approval_withdrawn`, so the gate asks again with the reasons
of now. After that the step stays `proposed` with `approval_held`. It sends nothing and goes on once the approval counts again.
That holds also while the code host can't be read. What rules the change out comes first: a changed target, change or
setting voids the approval, and checks that failed for good deny the merge, as without the hold. A held attempt can be asked
about again under its own ID. It is then looked at anew, keeps one snapshot and never sends. Once the hold is over it answers
`proposed` without `approval_held`, and a new attempt can send.

The broker reports loss of access as `access_withdrawn`, changed settings as `policy_changed` and a stale approval as `approval_outdated` in `recoveryRef`.
A proposal missing temporary evidence ends with `host_unreadable` and the workflow asks again.
A definite host refusal ends the step without another assessment.
The attempt keeps a bounded diagnostic and `recoveryRef` carries it with the `operation_refused:` prefix.
A conflict that could be an earlier unanswered write still requires a probe.
A call may leave within one minute of its record, so a delayed sender cannot act after the settle time.
If the settle time ends before the next probe is due, the probe activity asks for a retry at that moment.

This holds for one worker on one machine with one clock, and for operations stored by this version. More than
one worker first needs a shared clock and a fence at the send itself. The proof also trusts the people with
access to the repository: someone who swaps a pull request's hidden marker and closes it makes it look absent.
