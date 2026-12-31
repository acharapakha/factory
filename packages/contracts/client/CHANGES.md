# Client contract changes

## 1.7.0

1.6.0 was never released. This section says what is new since 1.5.0.

- Installation owners can read the draft `getNewVersion()` and choose `now`, `once-idle` or `cancel` with `chooseNewVersion({ requestId, choice })`. Show the returned sentence when the update is due. New starts paused for an update give `update_waiting`. `running` is the commit that the factory runs, or `unknown`.
- The list of projects can say `found.approvedHosts`: the network addresses that the owner allowed when the project was added. `found.allowedHosts` stays empty. `projectText` names them. `words/Words.swift` has the same sentences under the facts `hosts` (the list has an entry) and `noHosts` (the list is there and empty), with `{hosts}` for the addresses, separated by a comma and a space.
- Owners can use the draft `getRunCommand(id)` to read the latest scanned command and output lines of the live turn.
  Show them as untrusted plain text.
  A null snapshot means no command has been observed, and a null end means it was running at the last observation.
  `idleMs` counts consecutive observed idle milliseconds, with zero for activity and no field when activity is unknown.
  The end reason `idle` means the factory stopped the command after five idle minutes.
- Pass `onTrackerStatuses` to `getWorkStatus`, `listWork` or `listWorkWithTicketUrls` to learn where a taken-over ticket stands in the tracker: `open`, `done` or `cancelled`, and `readAt`. The entries follow the rows of the answer. An empty list or a missing entry means that the state is unknown.
- Work that went back names its stage and repair round first in the shared status sentence, then the reason, then what happens now. An agent's percentage is now said to be of its turn.
- The list of projects can hold `environment` (the project's own environment as JSON text, `"null"` when unset) and `proposedDevcontainer` (a file that the owner can choose). Change it with `environment` in the command that changes a project. It counts after the project restarts.
- Pass `onEnvironmentFailure` to `getWorkReason` to receive the last lines of a failed environment build. Show them as untrusted plain text.

## 1.4.0

- Owners can ask about a ticket with `askTicket(id, body)` and follow the question with `getTicketChat(id)`. All starts of the ticket share the same history, sources and costs. Poll while the state is `answering`.

## 1.2.0

- Owners can use the drafts `listOwn()`, `addOwn(body)` and `undoOwn(body)` for the instructions, skills, kinds of work, tools and connectors that they keep for the whole factory. An answer with the variant `refused` gives the reason as a sentence to show unchanged.
- The `provider` of a model profile in the settings is any valid ID now. It was one of `claude`, `codex` and `agy`. Show a name that you don’t know as it is.
- The draft `getWorkPath(id)` can say `earlierChange: true`: this try was started with the finished change of the one before, after a clash with the target branch or an objection to the joined commit. Once the workspace is ready, `earlierChangeResult` gives the outcome and a short reason when application failed.
- A program with approval enabled can pass `checked` on `submitApprovalDecision` to name every distinct check rule on the current digest. The card identifies decisions reserved for the owner. The shared words treat “Nothing here needs you” as ordinary text. Omitting the list still requires a clear mark for programs.
- `getWorkProgress` can say `waitsFor.kind: "approval"`: an approval given without the owner no longer counts after a step under it was begun, so the merge is held. There may be no pull request yet. The shared words explain it. `getWorkReason` has no `ciWaitUntil` then.
- The refusals `open_item` and `work_type_mismatch` say that a ticket is still open. It can be waiting without being at work.
- Owners and readers can use the draft `getDeliveryOrder()` to see which item holds the delivery turn, its stage and claim time, and the eligible changes in order or that the order is undecided. `deliveryLine` shows it in one line.
- A project lookup may include `found.questionNotice` when the draft leaves out the source project's restriction on agent questions.
- Owners can use `answerAsk` with the pipeline, question ID, revision and numbered option from `getWriterConversation`. The selection grants no approval.
- A program allowed to approve an ordinary change can also use `getApprovalReturns` and `sendBackApproval` on it. Later cards quote the program’s note as untrusted text. An owner’s return still reserves later approvals for the owner.
- The words for the refusal `passthrough_on` say that at most one project may have `passthrough: true`. Such a project can now run beside others.

## 1.1.0

- Owners can use the draft `getRunOutput(id)` to read scanned messages from the live turn. Show them as untrusted plain text with controls escaped.
- Owners can use the draft `getWorkPath(id)` to read stage times and the agent’s untrusted checkpoints.
- `setAdmission` chooses whether ready tickets start by themselves, and how many may be open at once. Only the owner can use it.
- `controlProjectLifecycle` stops a project and starts it again. The list of projects shows a stopped one as `paused`, with the revision that the command needs.
- `changeProject` asks for other Linear teams, another model, effort or kind of work of a project. Its receipt says only that the request was taken in. The list of projects shows what came of it: `requestId` is the ID of the command, and `changeOf` names the project while the change is under way and on a refused change. Such a row has neither `repository` nor `linearTeam`.
- A refused request can have the codes `ticket_open`, `project_stopped` and `custom_profiles`, and `problem.ticket` with the key of the open ticket.
- The HTTP contract documents existing secret-scan refusals for commands and project requests. Correct the input after `quarantined` (403). Retry after `scan_timeout` (504).
- The words say what a project is doing and why something about it was refused: `projectText`, `projectLook`, `projectRefusal`, `projectClosed`, `projectStopQuestion`, `projectStartQuestion`, `OLDER_FACTORY` and `PROJECTS_FOR_OWNER`. `cases/words.json` has their cases.
- The reasons `base_clash`, `base_rewritten`, `join_failed` and `join_refused` say that nothing was merged. A pull request can be open by then, so they no longer say that nothing was pushed.
- `listInstanceProjects` and `requestProject` accept fields, states, codes, steps and closing reasons that this version doesn't know. Show a general sentence for a value you don't know. Version 1.0.0 refuses the whole answer then.

## 1.0.0

First release of the HTTP client, shared words, and compatibility fixtures.
