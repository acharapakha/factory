---
kind: feature
name: human-desk
purpose: Coordinate human-only steps, ask the owner for approvals, and decide desk conversations and what an interpretation may claim.
owner: core
imports: []
tables:
  owns:
    [
      human_steps,
      step_observations,
      step_notices,
      step_reports,
      citations,
      ticket_chat_turns,
      approvals,
      step_up_challenges,
      release_receipts,
    ]
external:
  - name: "@temporalio/workflow"
    verdict: direct
    reason: workflow runtime and generated calls
  - name: "@temporalio/testing"
    verdict: direct
    dev: true
    reason: time-skipping workflow tests
  - name: "@temporalio/worker"
    verdict: direct
    dev: true
    reason: test worker and history replay
  - name: yaml
    verdict: direct
    dev: true
    reason: reads the shipped work types in a test
entries: ["./activities", "./api", "./workflows"]
activities:
  imports: [contracts, domain-handover, domain-ledger, domain-policy, domain-runs, kernel, platform-db, platform-scan]
  implements:
    - approval.readAnswer.v1
    - approval.request.v1
    - humanDesk.notifyStep.v1
    - humanDesk.observeStep.v1
    - humanDesk.openStep.v1
    - humanDesk.progressStep.v1
    - humanDesk.recordReport.v1
    - humanDesk.recordStep.v1
    - humanDesk.requestStep.v1
    - humanDesk.withdrawWaiter.v1
api:
  imports:
    [
      contracts,
      domain-ledger,
      domain-policy,
      domain-runs,
      domain-usage,
      kernel,
      platform-db,
      ports/worker-runtime,
      ports/artifact-store,
      ports/step-up,
    ]
workflow:
  imports: [kernel, contracts, domain-handover]
  types: [HumanStepWorkflow]
  calls:
    activities:
      - humanDesk.notifyStep.v1
      - humanDesk.observeStep.v1
      - humanDesk.openStep.v1
      - humanDesk.progressStep.v1
      - humanDesk.recordReport.v1
      - humanDesk.recordStep.v1
      - humanDesk.withdrawWaiter.v1
  receives:
    signals:
      - humanDesk.reportReceived.v1
      - humanDesk.stepCancelled.v1
      - humanDesk.stepWithdrawn.v1
---

# feature-human-desk (feature)

**Human steps.** One workflow coordinates every assignment waiting for the same human action, so shared steps
stay open until verification succeeds or the step is cancelled.

**Approvals.** A work item that reached its ship step asks for an approval, unless the gate first sends it back for a review's correctable objection. The fixed publication rule can approve a push and its pull request in every project. A merge still needs approval from the owner with a fresh code or a yes or, where the owner allows it, a program with its own login that names every check or a passed independent review. The item hears the answer from the same transaction that stores it.

**Desk conversations.** The desk captures citations with the ledger domain and verifies their channel against the authenticated session at storage. It decides how an admitted interpretation proceeds and what can be recovered from authorized facts.

## Boundary

### Human steps

The workflow drives the handover domain. Activities own stored evidence, assignment checks,
delivery and the closing transaction, including late reports and waiter notifications.

### Approvals

- **Owns:** the request, the card, the inbox page, the challenge and decision commands, and which stored refusal becomes which answer.
- **Uses:** the approval and challenge machines of domain-policy, the step-up port for the owner's answers, and storage for the transaction that joins decision, receipt, fact and signal.
- **Relies on:** the gate's stored assessment for what may be asked, and the broker's stored operation for what would be sent. The app names the one person who may approve, and says whether that person wants a code and whether programs or reviews may approve.
- **Holds:** an item has at most one open approval. The request for the next one closes the one before in the same transaction. It is refused unless the gate's assessments show that the stored one came before it, and when the owner said no after the assessment, since the card would not show that.
- **Left out:** an approval inside a run (`invalid_request`), a step added to an open approval (`invalid_request`), taking an approval back once a step was sent, and a notice after five wrong codes.

### Desk conversations

Ticket questions use the provider’s closed chat call and evidence from the ticket’s own starts.
The desk keeps the continuation private.
After its answer the agent gets a few seconds to hand in its handoff, and the answer counts without one, too.
For each question the desk assigns fresh lookup IDs and accepts up to three in each of two requests under the same deadline.
It checks quotes against the scanned text sent to the model and prices every call as part of the question.

- **Owns:** conversation transitions, clock arithmetic, the stored summary projection and validation of proposed claims and drafts.
- **Uses:** work status, ledger briefings, messages and the verbatim citation rules.
- **Relies on:** the consumer to serialize committed inputs, resolve eligible recipients, verify fresh disclosure grants, and preserve labels, provenance and source references. The consumer binds publication and notices, admission, fenced composition and release. A draft grants no authority.

## Interface

### Human steps

`stepActivities` from `./activities` binds one admission waiter to the read guide of the project's code host.
The step takes its name from the binding that comes with the guide.
The desk accepts a request for a missing credential by its effect class, `repository_read`, and ignores the name in it.
It keeps observations, wait deadlines and notices on the desk.
A stored withdrawal reserves cancellation.
Owner declines and shared waiters have no local entry yet.

`listHumanSteps` and `getHumanStep` from `./api` read the assignee’s open step and the stored guide, latest observation and notice. A direct read can also name a closed step. `reportHumanStep` accepts a typed outcome from the assignee. A report stays on the local desk. The first judgment determines whether it starts a check. Unjudged reports at closure and later reports are marked late.

The `./workflows` entry exposes `humanDesk.HumanStepWorkflow.v1` for one `HumanStepStart`
at `hs/<stepId>`. It returns the committed `VerifiedHumanOutcome`. Only a met external
observation can prove completion. An owner decline or the final withdrawal cancels the step.

### Approvals

- `approvalActivities({ context, actor, servingBuild, clock, reviewApproval?, report? })` from `./activities` implements `approval.request.v1`. A request that differs from the gate's stored assessment, or whose operation has moved on, is refused for good. A repeat returns the stored state. An item has one open request: one that a revoked runtime left behind is closed when the stage asks again. When the owner said no meanwhile and the assessment doesn't know it, or the no was to the same pass through the ship stage, nothing opens and the request is refused.
- On opening and on a pending repeat, the desk tries the publication rule first only for a push followed by opening or updating a pull request.
  `publicationApprovalHolds` calls `mayPublish` with the stored scope actions, the evidence labels and the mark whose digest the evidence names.
  A withdrawal, uncertain history or an open question, including one opened since assessment, blocks the rule.
  A return or remark alone can wait for the merge, but not the owner's wish to see this version.
  The desk checks again under lock and the worker checks before each send.
  The service answers via `publication-rule`.
  Only the waiting item gets a signal.
- With `reviewApproval` on (off if omitted by the worker), `answerFromReview` tries directly for all other steps and when the publication rule finds a publication ineligible. A failed read or write is reported and the request stays pending until a repeat or another answer. The activity returns the state it found or opened even when the signal arrives first.
- `reviewMay` in `src/api/who-approves.ts` requires a completed yes on this pass, commit and diff.
  Each review run consists only of review attempts from one provider.
  Its provider must differ from every writer's, including helpers and earlier passes, unless all used the sole enabled provider in the stage's pinned release and the binding permits it.
  The same mark and history checks as for programs reserve the owner's decisions.
  The review may approve any remaining checks.
  The desk verifies this under lock and records the review run, the rules that made the change critical and why a same-provider review could approve.
  Both take the paths that the project calls critical now.
  At dispatch, `reviewApprovalHolds` repeats the test.
  A review whose runtime was withdrawn after the approval still counts there.
- `voidApproval(context, approvalId, cause)` from `./activities` withdraws an approval that no step has used up. The waiting item gets the signal.
- The same function implements `approval.readAnswer.v1` and returns the item's stored answer in the words of its signal, or `none`.
  Polling a pending approval also tries the review again under the same grant and checks.
- `readAutomaticReturn(context, request)` from `./activities` finds the first answer for that traversal before any log read.
  When no finding qualifies, `declineAutomaticReturn(context, request, reason)` commits the refusal under that same identity so a late delivery gets the same answer.
  After storing the scanned finding, call `recordAutomaticReturn(context, request, finding, verify)`.
  The verifier checks the denied merge on the locked operation.
  Success voids the approval with `digest_changed` and records a numbered return.
- Before asking for approval, `readReviewReturn(context, request)` looks up the answer for this traversal and `recordReviewReturn(context, request, finding, verify)` registers a reviewer’s finding against the assessed change.
  `verify` runs under the item lock and names the review run, or null if the finding no longer fits.
  It shares the return numbering with owner and check returns.
- `closeItemApprovals(context, itemId)` from `./activities` voids what an item left open that ended or was cancelled, with `item_cancelled`. The app passes it to the pipeline's activities, which call it after they store an end or that the item is stopping. An approval request that arrives later is refused.
- `approvalApi({ resolve, owner, approvalCode, passthrough, criticalPaths, stepUp, files, servingBuild })` from `./api` gives `get`, `readChange`, `inbox`, `issueChallenge`, `readQuestion`, `readChallenge`, `readMark`, `decide`, `withdraw`, `readReturns` and `sendBack`. Each returns a value or a problem code. Unknown, foreign and forbidden approvals all give `access_denied`.
  - `readChange` gives the exact change the approval is bound to, before and after the decision, to whoever may read the card. Its bytes come from `files` by the digest in the evidence. When they are missing or damaged, the answer is `POLICY_STORE_UNAVAILABLE`, never a part of the change. Other evidence is not served.
  - The card shows every commit message, because a push publishes them. A long one is shortened, with its length, so that it never prevents a decision. The search for the ticket covers all of it. When the change names its ticket, the title and the first lines of the text say so and where. The owner can still approve.
  - `readMark` says whether the change is critical, from the mark that the gate stored and the approval's evidence names. The card begins with the reasons. A mark that is missing or has another digest is `unknown`. The change isn't judged a second time. What was said since then is read again: a remark, a question, a return or a newer review can make the mark `unknown`. The first line asks for an answer to a question only while one is open, and the reasons below call a closed one closed. An older mark that says in its words that an earlier answer is unknown is read that way, not as a refusal. The first line also names a private objection of the verified review when an older mark doesn't.
  - The card names a missing review or an objection.
    It explains a return or a proved mechanical update beside the review.
    A program has to name either as checked.
    An objection about private text stays the owner's.
    A favourable answer must match the evidence for the current pass, commit and diff before a program can approve.
    For a proved clean join the desk checks the review of the original diff and the gate's evidence linking it to the joined head.
  - The card warns that people outside the project may see the change and that workflows and integrations may run.
  - The card is plain text with one fact per line.
    It states the rule the merge really follows and names what nobody checked.
    `checkLines` from `./api` formats the stored command results and appends a failed command's stored tail lines, or notes when none was stored, only when the card requests output.
    Text from outside is quoted and its control and direction characters are written out.
    When the operation, its digests or the complete file list can't be matched to the approval, the card offers no action and an approval is refused.
  - A decision needs the digest that was shown. An approval by the owner also needs the challenge this session asked for and its answer: a code, or `yes` for a merge gate on an active project when `approvalCode(projectId)` is false. A program has no challenge and no code: it approves only while `approvalCode(projectId)` is false, and its login and the list `checked` stand for it. A plain yes or program approval checks this again in the write. `readQuestion` says which. `readChallenge` can only name a code and refuses otherwise. The ledger entry says how the owner confirmed. The owner's note is stored with the answer in one transaction, so words of an answer that did not count are never kept. A code is checked last, so a refusal for another reason doesn't spend it. A wrong code is `invalid_request`, a lock is `access_denied`. Both are counted by the step-up connector.
  - The HTTP binding supplies a `check` on each command. Call it after checking authority and before replaying, spending a code or writing. A program's right to answer is checked again in the write.
  - The owner needs the owner's right on the project, too. As a plain member they see the inbox and may open or answer nothing.
  - In a project for which `passthrough(projectId)` is true a program with a login of its own may read the inbox, a card, its mark and its exact change, approve or send back a gate whose mark names no reason, and approve a critical one if `checked` names every rule of its mark and all are of the kind `check`.
    A critical mark from before the gate kept the files of the project's paths stays the owner's.
    So does any mark that lacks a file which `criticalPaths(projectId)` names now, because the worker would not ship under such an answer.
    The mark is judged again in the transaction that stores the answer.
    That transaction also checks the ticket's return history, because a return can be newer than the mark.
    After an owner return only the owner may approve the merge or send the change back, unless a review that was given all their words approves exactly this change and they didn't ask to see it.
    After an automatic return a program has to name `changed_after_red_check`.
    Neither a program nor a review answers for a plan without a merge.
    After a review return a program or a review may answer only if the review of the present change is an `approve` for its exact commit and diff.
    `programApprovalHolds` asks the same once more when the worker uses a program's approval.
    There the review counts to which the approval is bound, also if the reviewer's runtime was withdrawn since, but not after a newer review or another answer.
    The card's first line follows from the same rule.
    A program cannot reject a change, add words to an approval or answer a challenge.
    A program cannot approve under the service name `publication-rule`.
    The record and the title name the program and say that the owner did not approve.
    `src/api/who-approves.ts` holds these rules.
    A chat of the owner (origin `chat`) may read the same, with or without `passthrough`, and answers nothing: its cards offer no action.
  - `withdraw` takes an approval back as long as no step of it was reserved, including a reservation that was later released.
    The owner can withdraw any such approval, and a program can withdraw its own.
    A completed update paid for by the publication rule leaves the separate merge approval withdrawable until the merge is reserved.
    The gate then calls the next approval of the change critical, so only the owner can give it.
  - `sendBack` closes a pending request as denied and has the agent work on its change again.
    One transaction holds the closed request, the numbered return, the note as a citation and the signal to the item.
    The owner’s words stay off the card.
    Later cards quote a program’s words as untrusted text.
    Neither note goes into a signal or ledger entry.
    Returns require the gate’s `mayReturn`.
    The owner, and a program while no rule calls the change critical, can use `readReturns` to see whether it can go back and how often it did.
    The published `limit` field carries the maximum safe integer for compatibility.
  - A repeated command ID gets the first receipt, also a program's whose right to give that answer ended since. The caller still has to be able to open the approval, and only finds commands of its own. A receipt is always read from storage after the write, because a write that lost to another one is made again. The inbox pages are read live: a snapshot ID or a damaged cursor gives `cursor_expired`.

### Desk conversations

`./activities` exports `captureCitation(context, activity, input, provenance)`. It hashes the exact text, checks it with the ledger domain and returns the stored citation ID. Storage verifies the caller and owner channel.

`./activities` also exports `deskTransition`, `buildDeskSummary`, `validateInterpretation` and `validateDraft`. Inputs are authorized and scoped to one item and pipeline. Model output is untrusted. The validators reject malformed Unicode in proposed text. Transition effects are intents for the caller.

Summaries report each omission with its count and flag sections the ledger did not load at the requested depth. Unloaded lists are absent. Partial decisions and open human steps remain visible. Spend must be complete, directly measured and limited to the item. Known zero spend is a fact. A briefing with only unknowns and metadata is unavailable.

- The approval card shows the check results stored for the agent's commit, says whether they ran in the sandbox or on the Mac, and identifies the earlier commit when the change was joined.

## State

### Approvals

Storage holds the approval, challenge and receipt. This code keeps nothing between calls.

### Human steps

One queue serializes scoped signals and observation results. Signals received during a check
precede its result. Due checks precede reminders on a tie. After draining, the workflow can
continue with its machine state, pinned schedule, deadlines, sequences and evidence counts.

### Desk conversations

While waiting for replies, the desk replaces `budgetDue` with `liveDue` and the remaining active time. It restores the active deadline when composition resumes. A redirect to the current assignment and run returns `invalid_transition` and leaves the recipient open. The consumer supplies trusted time, applies transitions in order and persists each new state and its effects together.
