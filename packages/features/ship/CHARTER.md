---
kind: feature
name: ship
purpose: Plan a ship operation, bind evidence for owner review and record the proved merge.
owner: core
imports: []
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: Remaining attempts and time to read check logs
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Activity retries and heartbeats in the tests }
entries: ["./activities"]
tables:
  owns: [ship_records]
activities:
  imports: [contracts, domain-decisions, domain-policy, platform-db, platform-temporal, ports/code-host]
  implements:
    - gate.assess.v1
    - gate.joinBase.v1
    - gate.outsideReview.v1
    - gate.planPublication.v1
    - gate.planShip.v1
    - gate.recordAccepted.v1
    - gate.returnCi.v1
    - gate.returnReview.v1
    - gate.verifyMain.v1
    - gate.verifyRepair.v1
---

# feature-ship (feature)

The ship gate gathers evidence for a single revision. It never grants dispatch authority.

## Boundary

The store selects committed outputs on the current route, the pinned stage, broker records
and authenticated actors within the requested project. The code host supplies live branch,
ancestry and check observations. The decisions and policy domains own the rules.
The broker renders and dispatches steps and checks their conditions again before use.

## Interface

For a route with review, the gate requires a completed answer for the current review traversal.
The answer binds the full diff and head even when the reviewer compared against a previous round.
For an identical patch on the same or a proved new base, storage verifies the earlier approval and names the exact head it also covers.
A review follows a join only through stored proof from the reviewed head to the current head.
The gate checks the original diff digest and records the review and the proof with the new diff.
The approval names protected paths in a joined summary even when a path has no net diff and was touched only in the history that goes out with the push.

`./activities` exports `shipActivities(store, host, ci?, reviews?, main?)` and the storage types.
`shipStore(context, { source, join, closeForJoin, closeConflictedMerge, facts, privateText, shipment })` is the store on the project's database.
The app resolves the source and the remaining facts through the `read` it receives, and passes
the broker's `readShipment` as `shipment`. The gate reads all of them on one snapshot.
`acceptedLookup(context)` returns a function that tells whether a revision reference was accepted for
a given item and traversal. It answers false on a miss and throws when storage fails.

When the branch requires a merge queue, its rules require checks on the group, including when the branch requires an up-to-date change.
Before a push, a moved target requires a join even when the branch requires a merge queue.
Before a queued merge, the gate can assess the published head when the live target contains the pinned base and the open pull request for that head is free of conflicts.
The gate accepts GitHub's proof that the pull request merged exactly the approved head into the approved branch and uses the actual first parent, which can differ from the approved base.

- `gate.planPublication.v1` pins a separate answer per request. It checks the gate inputs,
  including the worker's search for private paths and the ticket in the proposed public text, before planning
  the push and pull request. An ineligible or already published change gets `not_now`.
- `gate.planShip.v1` plans a merge alone for an open pull request at the exact head.
  A broker operation that already includes the push and pull request keeps all three steps.
  Other changes get a push, a pull request creation or update, and a merge. The store pins the first answer per project and request, including the
  source behind the opaque target references. A missing head raises `stale_revision`.
- `gate.joinBase.v1` joins the finished change with a target branch that moved before the push or merge.
  At merge the broker closes the operation and proves the push.
  When the target moves again before the joined commit is sent, the next join keeps that proof.
  The store checks that each operation of the unsent commit is planned or refused before making the join and again when storing it.
  The app makes the commit after the reads.
  The store keeps the first result per number, with the summary of the joined commit.
  A second request with a used number is refused as `IDEMPOTENCY_CONFLICT`.
  An item that the owner stopped meanwhile keeps its join for the resume.
  `lastJoin(read, { itemId, traversalId })` gives the commit that ships instead of the finished one.
  The pipeline numbers the joins over the whole item, and a pass uses only its own and those since the writer finished, so a joined commit that was reviewed again still ships.
  A join can record the input commit, target and joined commit that the host proved by comparing Git trees and the base-relative changes.
  The gate follows those proofs on this pass and asks for another review when a link is missing.
  A reviewer's objection retains its reasons.
  A clash names its files in the reason as far as they fit.
  The record has all of them.
- A clean join can carry an approved, unused decision of this traversal if the scope, policy, evidence outside the diff and pull request text still agree.
  A denial or a void ends eligibility to carry the decision.
  The new assessment names the original scope digest and the proofs and binds fresh steps to the joined commit.
  Acceptance uses the assessment pinned when the broker reserves the first use of the carried decision.
  Its subject is the new operation key, so the approval ID still identifies the assessment that the owner saw.
  Updating an already published pull request requires the publication rule to pass again and leaves the merge use available.
  The broker still checks the exact joined head before merge.
- `gate.assess.v1` commits the assessment before returning a failure or a single gate scope for owner review.
  Publication and merge each require their own assessment and approval.
  The stored findings name unresolved inputs.
  With the scope it stores whether the change is critical, by the rules of `domain/policy`, and the evidence that the approval covers names that mark.
  Every assessment binds the item's owner citations and their digests, including the question and option IDs for answers.
  A remark stays open for O6 after delivery.
  Either a remark or an answer is a reason to check on every later head.
  A review counts only for its pass, commit and diff and their proved joins.
  The evidence names the completed answer.
  A missing answer or an objection is a reason to check, and an objection about private text is the owner's.
  A recorded refusal names why the review stopped.
  Once the owner sent a change of the item back, a later one asks them (`sent_back`) unless a review that was given all their words approves it.
  If their latest return asks to see the next version, it asks them in any case (`look_again`), until they approve one.
  Such a version is not published before their answer, and the verdict says so with `ownerLook`.
  Neither reason makes a change critical, also with a missing review or an objection beside it.
  Only a verified program return is exempt.
  Its citation counts as untrusted input from this ticket.
  Earlier rejections and withdrawals still count.
  After an automatic return, the gate asks the app to compare the new head with the first failed head, without what only the target branch changed.
  A missing comparison prevents approval.
  The first hit is `changed_after_red_check` even if the trees match.
  A changed file that the rules did not see leaves the inputs unresolved.
  `contentMatters` tells the app which files need their texts, and `matchProtected` which of them the project's own paths name.
  The record also says whether the work type can take the change back (`mayReturn`, from the app).
  The desk offers that way only then.
  A `review_return` records a finding before approval and counts toward the return limit.
  It proves neither an owner decision nor a push.
- `gate.outsideReview.v1` reads mergeability for the exact published head of a planned merge.
  After a confirmed conflict, the workflow can ask the broker to close the pending merge approval before it joins the target branch.
  The broker leaves a recorded owner answer in force.
- `gate.recordAccepted.v1` binds a verified merge to its decision and carries forward
  labels from the approved change and accepted first parent. An approval that a cancel
  voided still counts for the complete operation it was used for: the merge was sent before
  the cancel. Any other voided approval is refused.
  A merge without the broker's proof counts when the code host says that the verified pull request merged exactly
  the approved head into the approved branch. Its first parent can be newer than the approved base.
  The record has no field for that: its evidence names no proof of the broker's. It is refused once the factory
  has begun to send a merge of its own, because that one can still land. That and the approval are checked again on the
  snapshot of the transaction that stores it.
- `gate.verifyMain.v1` checks the accepted merge on the target branch through the same connector.
  The gate and the worker use `selectedFailure` to match the job to a failed check and classify its attempts.
  The worker's optional evidence reader helps determine the failure's `cause`, which stays `unknown` if evidence is missing or late.
  The store keeps the first green result, naming the later commit if the branch head is green and contains the accepted revision.
  A cancelled or stale run alone leaves verification pending.
- `gate.verifyRepair.v1` checks the linked item’s delivery, acceptance and green result on the same target. The original gets proof naming both commits only after the host confirms ancestry.
- `gate.returnCi.v1` checks the broker's denied merge and classifies the failed job against its
  result on the pinned base. The worker supplies `CiReturns` to read the scanned log and commit
  the finding for the writer. A failed read can retry. Only the last attempt records an unavailable
  log. A repeat gets the first stored answer. Only a reference and ordinal or a
  fixed refusal cross the activity boundary. Without this binding the gate answers `ci_evidence_unsupported`.
- `gate.returnReview.v1` returns a change before approval when the immediately preceding review objects to the writer's commit and diff for reasons they can correct, also when a join followed.
  The worker supplies `ReviewReturns` to scan the quoted finding and verify the change and review again under lock.
  A repeat gets the first answer, including `not_needed` for a withheld finding or an ineligible return.
  The finding must be safe for the writer with the review run's labels.
  Only `returned` sends the change back.
  A refusal or a call that fails leaves the objection on the approval's card.

## State

The store saves the assessment with its review copy. The desk opens the approval from that
record. Without it no approval exists and dispatch is refused. The store commits assessments by assessment ID and revisions by target identity.
Identical writes replay. Conflicting writes must leave the first record intact.
