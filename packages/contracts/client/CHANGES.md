# Client contract changes

## Unreleased

- The owner can move a project's new tickets between the sandbox and the factory's Mac with the draft `switchProjectPlace()`. Without `expectedDigest` it changes nothing and answers `review` with the words to confirm and their digest. Show them, and send the same request with that digest once the owner agrees. `stale_revision` means that the words changed or were shown more than five minutes ago, so ask for them again. Check first that the project's capabilities list the call. The `place` of a project row can include the confirmed `readable` folders and `commands`.

## 1.16.0

- `getWorkReviewHistory(id)` reads an item's review runs, oldest first, with what each review answered and which later review settled an objection. Check first that the project's capabilities list `GetWorkReviewHistory`. The answers are quotations from reviewers: show them as untrusted plain text.
- `CONVERSATION_REPORTS` and its type `ConversationReport` have a new sentence, `CONVERSATION_REPORTS.provider_changed`, for a conversation taken over by another provider.
- A project row from `listInstanceProjects()` can include `network` with `internet` (`open` or `listed`) and `allowedHosts` in `listed` mode for logins that can read the project's settings. The field is omitted for other logins and when the project file cannot be read.
- `getWorkReason()` and the work lists can report a failure streak in `endReason`. The code is `round_failure:<count>:<first>:<latest>:<reason>`, optionally inside the existing `round_retry:<next>:` prefix. The count is decimal, first and latest are Unix milliseconds in base 36, and next is Unix milliseconds in decimal. The shared `readRoundFailure` helper returns ISO timestamps and the reason. An older response can still carry a scheduled retry without a streak.

## 1.15.0

- The owner's project list includes `settings.teams` with installed and pending team IDs and readable names. A notice explains ID-only entries. Send either list as `teams` in `changeProject()` and use `linearTeams` to include additional teams by name.

## 1.14.0

- Owners can send `modelSelection` to `changeProject()` with a list of provider, model and effort triples. Send null to restore the previous model settings. Send this field on its own. The request waits for open tickets to finish before applying. The project list shows `modelPoolWaiting`, and models in the waiting selection carry `waitingEffort`. A later selection can replace one that is waiting.
- The model list includes the selected effort, pool eligibility and, when applicable, notices about discovery and legacy model settings. A refused selection can name the roles that still need a usable model.

## 1.13.0

- A project row from `listInstanceProjects()` can include `modelChoices` for the verified owner. It lists model IDs, names, providers, supported efforts and any reasons they are unavailable. `providerProblems` gives the reasons for providers whose models could not be read. Released clients already pass through the field at runtime.

## 1.12.0

- Owners can read the draft `listHandoffs({ itemId, words, result, … })`: what each agent left at the end of its run, the newest first. `claims` is what the agent said. Show it as untrusted plain text. `facts` is what the factory knows itself. An entry whose `author` is `factory` has no claims, because the run ended without a handoff. Ask with `next` as `cursor` for the page after.
- `removeHandoff(itemId, …)` removes the text of one handoff for good. It is then no longer listed or found. Check first that the project's capabilities list both calls.

## 1.11.0

- Owners can add `showNext: true` to `sendBackApproval`. The next version then waits for them whatever its review says, before anything of it is pushed. The wish ends when they approve a version. Without it, a change that was sent back can go on without another question once a review that read the note approves it. A program gets `invalid_request` for the field, and so does everybody from an older factory.
- `getApprovalMark` can answer `not_critical` with hits. One of their rules is `sent_back` or `look_again`: the change waits for its owner's answer, and nothing calls it critical. `missing_review` and `review_objection` can stand beside it. Show their reasons.

## 1.10.0

- A retrospective whose agent may read none of the finished work ends by itself as `failed` with the reason `retro_nothing_readable`. The shared words explain it.

## 1.9.0

- An item whose run could not be prepared has the reason `preparation_failed`, or `preparation_failed:<check>:<step>` when a check failed. The shared words name the step and say in a sentence what could not be done there (`preparation` in the words file). The factory tries again by itself. After the same failed check five times in a row, the item is `paused` with that reason until somebody resumes it. A runner whose places are all taken (`host_busy`) or whose container engine has an outage (`engine_unavailable`) never pauses it. The shared words explain both, and `isFailedPreparation` recognizes a reason that names a check. Of the container engine's failures, only an engine that can't be reached, gives no complete answer in time or answers with HTTP 503 is tried again without being counted; every other failure counts, such as another status or a socket that the runner may not use, and five equal ones in a row let the item stand still until somebody resumes it.

## 1.8.1

- The client reads an answer of a newer factory that holds fields this version doesn't know, in every call. Earlier versions refuse the whole answer, except in `listInstanceProjects` and `requestProject`. You get the answer as it came, with those fields. Don't show or use them. What this version knows is checked as before, and what you send stays strict.
- The error for a refused answer names its operation, such as `Invalid API response to GetWorkPath`. The same holds for `Invalid problem response to …` and `Invalid response target of …`. If you compared the whole message, compare its beginning.
- When `watchRunActivity` ends with the reason `failed`, the event has the `error`, which names a refused answer in the same way. When an `ApiError` asks for an upgrade but has no `versions`, its `cause` says why.
- `takeOverWork` returns the receipt of a recorded takeover even if its details can't be read. `onTakeoverDetails` is then not called. Earlier versions refused the answer. An answer that mixes both forms, with a receipt inside a complete receipt, comes from no version of the factory and has no handling of its own.

## 1.8.0

- Owners can call `pauseWork` for an item that waits without an open run or is still starting. Check first that the project's capabilities list `PauseWork`. An item that is still starting shows the pause once its start is over, and `resumeWork` also lifts it before that. The call can now be refused with `quarantined` or `scan_timeout`.
- An item whose task was refused before its agent began has the reason `task_text_unsafe` or `task_text_unusable`. It gets one new attempt with the ticket's current text. If the same refusal follows, it is `paused` with that reason. While the ticket can't be read, the reason is `ticket_unread`, and the factory asks again by itself. The shared words explain all three.

## 1.7.0

1.6.0 was never released. This section says what is new since 1.5.0.

**Changed order of the work lists.** This comes with the version of the factory, not of the client, so older clients see it too. The first page of `listWork` and `listWorkWithTicketUrls` starts with the items that are open for admission. Then come ended ones, and later pages hold only those. Within each group the newest start stands first. Until now the newest start stood first in the whole list. The first page can hold more rows than `limit`, up to 100.
If you relied on the newest start first, sort the rows by `startedAt` yourself. The first page as a whole always holds the single newest start. For the newest N, follow `next` until you have N ended items or no page is left, then sort all rows together. If `onWorkListOpenCount` gives fewer shown than total, that is certain only for an N up to the number shown. An open item that ends between two requests can appear again on a later page, so keep each `status.itemId` once.

**Take this version for `getWorkPath`.** Client 1.5.0 refuses the whole answer of this draft as soon as it holds one of the new fields `failedCheck` or `providerReason`.

- Pass `onWorkListOpenCount` to either list to learn how many rows at the start of the first page are open, and how many items are open in all. If the first number is smaller, some open items are missing and no later page has them. Keep the numbers of the first page: later pages give 0 and 0. An older server doesn't call it.
- A project in the list that is `down` can have `downReason`: why its programs ended, and whether the factory starts them again by itself. Only the owner's own login gets it. Show it as untrusted plain text in place of the general sentence for `down`.
- Installation owners can read the draft `getNewVersion()` and choose `now`, `once-idle` or `cancel` with `chooseNewVersion({ requestId, choice })`.
  `once-idle` pauses new starts, which then give `update_waiting`. `now` interrupts running agents. `cancel` works only while the state is `waiting` or `due`.
  Show the returned sentence, also while the state is `due` or `updating`. `running` is the commit that the factory runs, or `unknown`.
- The draft `getWorkPath(id)` can give `failedCheck` while the last finished commit of an agent failed the factory's check: its `command`, and `output` unless that was withheld. The output names the failed tests with their messages where they could be found. Show it as untrusted plain text with controls escaped, or use `failedCheckText`, which handles both cases.
- The draft `getWorkPath(id)` can give `providerReason`: one line that says why the latest writer was chosen and what each provider that may write had left of its plan then.
- The list of projects can say `found.approvedHosts`: the network addresses that the owner approved for an addition. They count only once it is set up. `found.allowedHosts` stays empty. `projectText` names them unless the row has a problem. `words/Words.swift` has the same sentences under the facts `hosts` (the list has an entry) and `noHosts` (the list is there and empty), with `{hosts}` for the addresses, separated by a comma and a space.
- Owners can use the draft `getRunCommand(id)` to read the latest scanned command and output lines of the live turn. Check first that the project's capabilities list `GetRunCommand`.
  Only a view with the variant `visible` has text. Show it as untrusted plain text. `withheld` and `unavailable` have none.
  A null snapshot means there is no current one, and a null end means the command was running at the last observation.
  `idleMs` counts consecutive observed idle milliseconds, with zero for activity and no field when activity is unknown.
  The end reason `idle` means the factory stopped the command after five idle minutes.
- Pass `onTrackerStatuses` to `getWorkStatus`, `listWork` or `listWorkWithTicketUrls` to learn where a taken-over ticket stands in the tracker: `open`, `done` or `cancelled`, and `readAt`. The entries follow the rows of the answer. An empty list or a missing entry means that the state is unknown.
- The shared status sentence of work that went back begins with its stage and repair round, when they are recorded. The reason code can be `returned:repair-<number>-<kind>` besides `returned:<kind>`. An agent's percentage is now said to be of its turn.
- In `getWriterTalk` and `getWriterConversation` a pending remark can go to the next writer of the item. The `runId` of a received remark names the run that received it, and that of an answer the run that asked.
- The list of projects can hold `environment` (the project's own environment as JSON text, `"null"` when unset) and `proposedDevcontainer` (a file that the owner can choose). In `changeProject`, `environment` replaces the whole environment, and the JSON text `null` removes it. It counts after the project restarts.
- A start whose environment can't be prepared ends as `cancelled` with the reason `environment_refused`. Pass `onEnvironmentFailure` to `getWorkReason` to receive the last lines of the failed build. Only verified owners and their chats get them, and the callback isn't called when there are none to show. Show them as untrusted plain text.
- The answer of `requestProject` can say `internet`: `open` when the new project may reach any public address, `listed` when only named hosts. A new request from the owner's own verified login gets `open` when it leaves out `allowedHosts`, and `listed` when it has the field, even with an empty list. The owner's chats have to leave it out and get `listed`. Show `OPEN_INTERNET_NOTICE` for `open`, unless the request was refused. A missing field says nothing.
- `onKeptFolder` of `takeOverWork` gets a third value for a folder with a saved conversation of its writer: `{ program, id }`, with `claude` or `codex` as the program. Without it, that conversation can't be continued from the folder.
- A change that holds text like a secret isn't pushed. The reason code is `secret_detected:<rule>`, also inside `returned:round:` and `round_retry:<Unix milliseconds>:`. Only the owner's own login can get the file as a further part, with `~` for `/`. The shared words name the rule and, when the answer has it, the file, never the text that was found.
- `waitsFor` in the progress of an item can have the kind `standstill`: what the item waited for can't come any more, or nobody can tell. Its reason is `answer`, `restart`, `review`, `lost` or `unknown`. The shared status sentence says what the factory does about it or who has to act.
- An outside agent with a takeover login of its own can use `takeOverWork`. Pass `onTakeoverDetails` to receive who took the item over and when, its branch, pull request, last review and kept folders, with a command to go on where there is a saved conversation.
  Taking over running work cancels it. The answer is then `accepted` first and has no details. Wait with `awaitDisposition(commandId)`. `declined` is an end, too. On `applied`, send `takeOverWork` again with the same command ID to get the details.
  Over plain HTTP an applied answer to such a login is `{ receipt, handoff }` instead of the bare receipt, which the HTTP document doesn't say yet. The SDK takes it apart.
  The problem `POLICY_STORE_UNAVAILABLE` means that the item is taken over, but its details can't be shown, if its title equals the constant `TAKEOVER_DETAILS_UNAVAILABLE` of `/words`: "Taken over, but the handoff could not be returned. Ask the owner to inspect the item."
  With the ordinary login only the owner of the installation gets `onKeptFolder`.
- As an end reason `in_merge_queue` now says that the pull request was taken out of the queue. In `waitsFor` it still means that the change waits there. `merge_queue_unconfirmed` is new: nobody knows, so somebody has to check the pull request and remove it if it still waits. `protected_path` and `review_objection` are new, too. The shared words have a sentence for each.
- Pass `onTakeoverActors` to `getWorkStatus` or either list to learn who first took each item over: the owner, or an agent by its name. The entries follow the rows of the answer. A missing entry says nothing.
- `CONVERSATION_REPORTS` and its type `ConversationReport` have a new sentence, `CONVERSATION_REPORTS.work_unread`: a new agent started from the last finished change because the output of the one before couldn't be read in full. Compare a report with that constant, not with its name.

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
