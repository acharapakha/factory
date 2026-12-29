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
`brokerStore(context, { resolve, access })` is the store on the project's database. Both functions read
storage only through the `read` they receive. `publishedChange(texts, ticket, { title, body, branch }, home)` lists where a change names its ticket or a private path, for the resolver's `published`, which the approval covers.
A private path is the home folder of whoever runs the worker, as that exact text. Other spellings and other people's folders aren't searched for.
`publicationFindings(source)` gives the gate both searches.
A missing path search stays unknown.
`pullRequestText(commits, facts)` makes the title from the first subject and takes the explanation from the last commit.
When that body has level-two headings, the sections lead in order and the Summary lists changed files.
The formatter keeps paragraphs, lists one level deep under their parent items and safe Mermaid diagrams, turns diagrams with links, click handlers, directives or HTML into plain code, and withholds private paths.
It shortens sections at block boundaries within 80 lines, 6,000 characters and the approval display budget, and signals the cut.
A body without sections keeps the quoted summary.
The text also reports sandbox evidence, review and known file risks.
A dispatch gives `resolve` the text its operation was approved with, to keep it.
`readShipment(body)` gives the ship gate the merge proof, the verified pull request and whether the factory ever began to send a merge of its own.
`readFailedMerge(body, request)` gives the checks and verified pull request of the exact attempt that ended
the operation for a failed check. After a refused call the broker keeps the new reading beside the one that
allowed the call. A merge that runs out of attempts ends with `ci_dispatch_exhausted` and gives no such proof.
`readChange(body)` from `./api` gives a reader the operation's pull request, its merge commit and what its last answer
waits for, after a failed check also until when. It reads the broker's own calls and probes, never the title or text of the change.

- `effect.propose.v1` records a plan and refreshes facts while planned. Only gate assessment may follow.
- `effect.dispatch.v1` sends heartbeats while it checks one approved step, commits its reservation and calls the host.
  When a required queue will test the pushed head, the broker accepts a newer target that contains the approved base and still checks the branch lease and pull request identity.
  A push whose approved lease and head are the same can succeed by reading that exact branch and commit without writing.
- `effect.probe.v1` checks the recorded target. A matching observation verifies a reported success.
- `effect.reconcile.v1` verifies an uncertain call using the broker's own matching probe evidence.
  The workflow cannot make an owner decision.
- `closeForJoin` closes a delivery whose merge was denied because the target moved, after checking the verified push and matching open, unmerged pull request. A retry reads the stored evidence. After the new push, a pull request still showing the previous base waits for the host to catch up.
- For an ended item, `recoverShipment` checks the stored target without sending another write. It returns `pending`, `needs_owner` or `settled`. After a verified push and pull request the worker can abandon the operation if the merge was never claimed, or if every attempt was rejected or released before it was sent. The same holds after a verified push whose update of the pull request was never sent. A push found after a proved absence still needs the owner. The worker reads the branch and pull request again and records the factory's decision with the matching commit and unmerged pull request evidence. A host that can't be read for the moment waits for another sweep. A conflict needs the owner, and so does a lasting refusal, such as a rejected login or a missing permission.

- Once shipment recovery settles, the broker can close an open, unmerged pull request that the item itself opened at a verified push from the same item, including one that updated the pull request.
  It identifies the pull request from stored proof and uses the host’s expected-head check.
  It gives a public reason, leaves the branch in place, and logs unreadable facts and refused closes.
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
The code-host port judges the checks of the approved commit with `judgeChecks`.
During the wait the broker reads only those checks, including any that the project requires.
It records the answer as `proposed` without reserving a write.
The reason in `recoveryRef` tells the workflow what the merge awaits unless a check simply still runs.
The broker checks the pull request and base when the checks pass or a persistent failure needs diagnosis.
Recovery of an uncertain write and observation of an existing queue entry can still find a completed merge.
The wait starts when the checks first read as failed. It lasts five minutes if every failure in the latest reading
has the conclusion `failure`, and 30 minutes otherwise. A person can run a failed check again
meanwhile, and `recoveryRef` names it. That time is stored with the operation, so neither a restart nor another run that
fails starts it again. Each check that failed is stored, too, also while others still run, and has to be seen as passed itself: the same name, kind
and app. If it is gone or skipped, the merge waits with `ci_check_missing`, however green the rest is. Nobody can tell
from the checks when a new run began, so one that is first seen after the wait still counts, unless the failure
was read again before. Once the time is over, the broker reads the checks of the target commit under the change. If every failed check
failed there as well, the merge waits on with `ci_base_failed`: a target that moves ends that wait as `BASE_MOVED`, and otherwise the
workflow's own limit does. While the target's checks still run, it waits for them. With a merge queue a target that moved
changes nothing else here: a check that was green on the old target goes back to the writer all the same. A change that repairs the target (`repairsTarget`)
waits for neither: its failure counts as its own, unless the queue's target has moved on. A rerun that turns the same target commit green doesn't
help the change, so its failure then counts as its own. Otherwise the denial names the failed checks in `recoveryRef`. Only what is fully green is merged, and whatever voids the approval still does so at once.
Once the time stored with the item, `ciWaitUntil`, is over, nothing is sent. That is checked after the reservation, right before the call. The
use is released and the step is `proposed`. The connector's own last look comes after that and may take two minutes. A merge that is seen to be done is
adopted all the same, whatever the time or the checks say, and whatever became of the settings, the readers or the right to merge: nothing is sent
for it, and a probe proves it.

A fact that can't be read says nothing about the target.
The step is then `proposed` with `host_unreadable`, whatever its action, and the approval stays.
When the broker reads the target, a known change voids the approval even if another fact is unavailable.

The approval covers the repository even if its readers, integrations or upstream workflows change.
The broker does not list them or predict which jobs will run.
The gate still checks the change itself for critical workflow and action changes in the local copy.
The broker verifies earlier records with their original binding, including the workflow facts and previous pull request digest.
It can settle an earlier write but sends nothing new under that approval.
Before the first reservation it returns `approval_withdrawn` so the gate can ask again.
After shipping has begun it returns `approval_outdated` for a new write.

A missing target branch voids the approval with `base_moved`.
A different target commit does the same at a push or a direct merge unless a required queue permits the push.
Once the operation's own push is verified, it can open or update its pull request even if the head lacks the new target commit.
An update may also show the target commit read in the same look.
Publication proof keeps the approved base.
If the operation includes a merge, its refusal with `base_moved` lets `closeForJoin` record the base the live pull request shows.

When the branch requires a merge queue, its rules require checks on the group, so the broker waits for GitHub
to confirm that the pull request merged exactly the approved head into the approved branch, even if its tip moved.
If the queue itself takes the change out for `failed_checks`, the checks of the commit that it tested (`groupHeadSha`) are read and
stored with the attempt. The merge is denied at once with those checks, and `readFailedMerge` gives them, so the change goes back to
its writer. Without a tested commit or a failed check on it the merge is refused. `merge_conflict` leads to a join.
The broker removes a waiting entry when it denies or holds the merge. The sweep of ended items removes it when the item
ended first, for example after a cancel or the end of the wait. After a withdrawal the ship stage asks once more, so that
the broker denies it.
A first step whose approval was taken back before is denied with `approval_withdrawn`. Nothing was reserved, so the operation can be approved again.
An approval whose giver no longer counts doesn't end the item, because the change is still good. That happens to a program's
approval when the owner turned programs off, named another critical path or said something since. Before anything was
reserved it is voided with `policy_tightened` and denied with `approval_withdrawn`, so the gate asks again with the reasons
of now. After that the step stays `proposed` with `approval_held`. It sends nothing and goes on once the approval counts again.
That holds also while the code host can't be read. What rules the change out comes first: a changed target, change or
setting voids the approval, and checks that failed for good deny the merge, as without the hold. A held attempt can be asked
about again under its own ID. It is then looked at anew, keeps one snapshot and never sends. Once the hold is over it answers
`proposed` without `approval_held`, and a new attempt can send.
Every other denial of the broker's own has its reason in `recoveryRef`, too: `access_withdrawn` if the item or its caller
may no longer act, `policy_changed` if the project's settings changed after the approval, and `approval_outdated` if the
change, its pull request or the approval is no longer as approved. A denial without a reason is the code host's.
A proposal isn't stored without facts that are only late: the activity ends with `host_unreadable`, and the workflow
asks again.
After a refusal for unreadable facts, checks or the host's merge rules, the broker reads the target again.
If the target still matches, the broker waits when that read explains the refusal or the refusal identifies a missing branch check on the approved commit.
Each call the host refused costs one of the step's three attempts, one that never left costs none.
Any other refusal is final.
A call may leave within one minute of its record,
so a sender that was held up cannot act after the settle time. If the settle time ends before the next
probe is due, the probe activity asks for a retry at that moment.

This holds for one worker on one machine with one clock, and for operations stored by this version. More than
one worker first needs a shared clock and a fence at the send itself. The proof also trusts the people with
access to the repository: someone who swaps a pull request's hidden marker and closes it makes it look absent.
