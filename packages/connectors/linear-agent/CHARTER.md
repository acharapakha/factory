---
kind: connector
name: linear-agent
purpose: Reads and updates Linear tickets through a short-lived headless agent that already has the owner's Linear integration.
owner: core
implements_port: work-source
imports: [contracts, platform-host-program, ports/work-source]
external:
  - {
      name: marked,
      verdict: direct,
      reason: "Markdown parser that decides what a ticket text holds and whether two texts say the same",
    }
---

# connector-linear-agent (module)

Implements the `work-source` port without a Linear app or key. Each call starts Claude Code (`claude -p`), which makes one Linear tool call with the owner's existing login and ends. `connector-linear` talks to Linear directly behind the same port and can replace this connector by configuration.

## Boundary

- **Owns:** the agent's command line and environment, the gate in front of its calls, the check of its event stream, strict decoding of Linear's tool results, the limits to one workspace and its teams, and the confirmation of writes.
- **Does not own:** any login. It never reads, stores or passes a token. The agent finds its own login through the home folder.
- **May import:** its own port, the quota reset bound and project identifier validator from `contracts`, `platform-host-program`, `marked` and Node's built-in modules.

## Interface

- `findLinearTeam(query, options)` checks the login's workspace with `GetCurrentUser` and searches it with up to five `ListTeams` calls before a team allowlist exists. A complete search must identify exactly one team by key or name for setup. A search that is still incomplete after five calls is ambiguous. Suggestions are teams it saw whose key or name contains the text.
- `listLinearTeams(options)` makes the same calls without a search word and returns the workspace, its `connectorInstanceId` and its teams with ID, key and name. `complete` is false if Linear still has more after five calls. An empty page after the first one, or two different totals in one answer, is `linear_login`.
- `publishPlan(input)` reads the ticket list in the text of a finished plan (see `PLAN.md`), creates its tickets in the backlog, each blocker before what it blocks, and links them. With `todo` they move to the to-do state after every link is confirmed. A ticket whose title or text somebody changed since its creation stays in the backlog, and `changed` in the answer names it; what Linear itself rewrote at the creation does not count. The journal remembers a digest of each first text for that. If it has none for a ticket that is not as planned, the ticket moves, or stays with `keepUnknown`. `journalFile` and the marker in each description keep a second call from creating a ticket twice. A missing or wrong list writes nothing and returns the problems. With `projectId`, a ticket of the plan that is found in another project or in none stops the call before it creates, links or moves anything more, and the answer says where it is.
- `readTicketList`, `describeTicket`, `previewTicketList`, `createTickets` and `orderTickets` are the steps of `publishPlan`, for the script that shows a list before it is published and for tests.
- `linearAgentWorkSource(options)` returns a `WorkSource` with `dispose()`, which kills running agents and waits for them.
  - `organization` is the workspace ID and its name in Linear's web addresses. Every ticket must carry that name in its address. `health()` also checks the ID. For another workspace its reason is `other_organization:<ID>:<name>` of the login's own one, because Linear shows that ID nowhere.
  - `agent` names the Claude Code executable and the plugin that carries the Linear integration: its folder, its name and the name of the server in it. A Linear integration that is not in a plugin is not supported yet.
  - `linearAgentCalls(quota?)` supplies the optional `calls` queue. Readers sharing it start one program at a time. A waiting background status read gives the owner up to six turns to queue more calls, even if a board refresh is still under way. A claimed status write and its read-back each take their place immediately in arrival order. Each launch checks the account's limit and outage deadlines. A rejection records the reset before the next launch. A quota read or save has five seconds. A failed read prevents launch. A failed save keeps the longest pause locally. Closing a reader cancels its queued calls and quota reads immediately. A missing, elapsed or implausible reset pauses calls for 30 seconds.
  - `run` is the test seam for the process. The default uses `platform-host-program` to start a watched process group and ends the whole group on a deadline, too much output or `dispose()`.

  - `getIssueFacts(ids)` reads identity, team, state, revision and relations in one tracker call without text or comments. Missing or out-of-team tickets refuse the batch.
  - `getBlockerStates(ids)` checks the workspace of each readable blocker and returns only its identity and whether Linear marks it completed.
    Missing and trashed blockers give no completion evidence.
    The lookup is read-only and can confirm blockers in other teams of the same workspace.
  - With observation IDs, queue reads alternate refreshing the backlog count and looking up the requested tickets by ID, up to 50 at a time.
    The lookup uses the last backlog count and can return a state for a ticket outside the open queue.
    A new reader counts the backlog first.
  - `listQueue()` reads up to 500 tickets that are to do or in progress, 20 per call. It counts up to 50 in triage and backlog in one separate call. Linear gives no total, so each page after the first repeats the last ticket of the previous page. If the overlap shows that the list moved, the reader immediately discards the pages and starts again once, keeping the backlog count. If the list moves again, the reader finishes the second read and marks it incomplete. A list cut short by the limit alone is incomplete and is not read again. Reading 250 tickets takes 13 calls plus the count. A full list that moves can take up to 51 calls including the count.

    Linear gives the state of a related ticket in the same answer.
    Only a completed one is closed.
    The original of a duplicate is not in that answer, so its state is unknown.
    A ticket of the list is open whatever a relation says, a relation counts when only one of the two tickets names it, and one with an unknown name makes its ticket wait for something unknown.
    The names of a ticket's labels come in the same answer too.
    If Linear cut that list at 50, the ticket has no `labels`.

## What the agent can do

- It starts in a new empty folder, with a fixed environment and without settings files, skills, project instructions or other integrations. Its only built-in tool loads tool descriptions.
- Each process may use exactly one Linear tool. Everything else is denied without a prompt. A write process is for one write tool and no read tool. The process that confirms the write is for one read tool.
- **The gate** (`src/gate.ts`) checks every call before it runs.
  It is a Claude Code hook that is passed only to this process.
  It knows the tool's name and a digest of the exact arguments.
  An exact call claims a file in the call's own folder and is allowed.
  For ticket creation, a call with changed arguments claims the same file with a refusal, so a later exact call in that process is also blocked.
  Other tools and any call that cannot claim the file are refused.
- Only the gate allows a Linear call; no permission rule does. If the gate is skipped or fails, the call is denied. A read goes before every write, so where the gate does not work, no write is even tried. It needs Claude Code 2.1.295 or later.
- The task is fixed text and one line of JSON on stdin.
- The connector uses the tool's own result from the event stream, never the model's words. The stream must hold one start, one exact call, its result and one successful end, in that order. A result with a wrong, extra, missing or cut field, or a page that does not match its own counts, is a failure.
- Hooks inside the named plugin cannot be switched off. If one starts during a session, the call fails; another `PreToolUse` hook is not noticed. Name only a plugin that you trust.

## Writes

`syncIssueStatus(issueId, claim, writeFailed?)` holds the ticket's turn while it reads the current state and asks the caller for a committed claim. Only a returned state ID permits a write. It sends just the issue and state IDs, then reads the state again even if the answer was lost. It passes the write error to `writeFailed` and returns the read-back for reconciliation, without fetching ticket text or comments. During service shutdown, `stopReads()` cancels ordinary calls and leaves claimed status writes and their read-backs running. Wait for those before calling `dispose()`. Linear offers no conditional write. A person can still change the state between the read and the write.

Look, write once, look again in a separate process. If the wanted state is already there, nothing is sent. Anything unclear after the write is `ambiguous_uncertain`, and the write is not repeated. `probe` finds out what happened.

- Writes to the same ticket, or with the same target and marker, wait for each other inside one connector. Two processes do not see each other: there the factory's own effect record prevents a second dispatch. Equal requests that are under way at the same time share one run and its outcome, also an unclear one.
- A new ticket or comment needs a marker, or a lost one could not be found again.
- Linear's answer to the write must name the ID of the object that the second look finds. Answers in which Linear contradicts itself are not searched for: the two tickets of a relation that disagree about it, or a wrong title or key beside the right ID.
- Texts are compared as parsed Markdown, so escapes, list signs and empty lines do not count, and code does.
- Linear keeps the hidden marker of a comment and of a ticket description unchanged, on its own last line. The `plain` format uses a visible marker.
- This connector has not made a real write yet.
- Text that is both untrusted and sensitive is refused if it holds HTML, an image, a link outside the allowed hosts, or anything that the parser and Linear might read differently. With the plain fallback only its words are kept.
- A search for a marker stops when a ticket comes twice or a given total changes. Linear's lists give no total today, so a ticket that Linear leaves out of a list is not noticed.

## What it cannot give

- **No webhooks.** Polling reads the tickets changed in the window and the comment times of every ticket in the allowed teams, because nothing shows that a comment changes its ticket's time. A ticket deleted while pages are read can push another one out of that poll.
- **No proof of who wrote something.** Everything is `unattributed`, so ticket text stays untrusted. A comment whose change time is after its creation counts as edited.
- **Unknown integrations and limits.** `liveFacts()` reports integrations as `unknown`. `health()` reports no rate limit.
- **A person's login.** Linear shows the factory's changes as the owner's.
  `health()` reports `service` for the agent binding.
- **No relation IDs.** The ID is made from the two tickets and the type.

### Known limits in the port's conformance suite

The product check runs with the agent's real read and write shapes and declares unavailable revision authorship.
Three cases in the full protocol suite need facts that Linear's agent tools do not return:

| Case                | Missing fact                            |
| ------------------- | --------------------------------------- |
| Live facts          | The webhooks and integrations of a team |
| Authorship evidence | A separate edit timestamp for comments  |
| Polling windows     | A separate edit timestamp for comments  |

The tests pin the check where each case stops.
They also run each case with only these facts filled in, so everything else in it is checked.

## Cost

Measured on 2026-12-22 with Claude Code 2.1.356 and the `haiku` model. Each number is for one process:

| Call            | Time | Tokens in (cached) | Tokens out | List price |
| --------------- | ---- | ------------------ | ---------- | ---------- |
| Read one ticket | 7 s  | 30,000 (19,000)    | 620        | $0.003     |
| List 10 tickets | 7 s  | 39,000 (19,000)    | 750        | $0.004     |

The queue was measured on 2026-12-23 with Claude Code 2.1.357. 26 tickets and the count took three processes, 11 s, 110,000 tokens and $0.012. No queue larger than 26 tickets was measured live. A page of 25 tickets had 30 KB. One of up to 50 had 63 KB, which Claude Code doesn't return.

A write takes three processes, about 20 s. Its text is also written out by the model, so a long text costs that many more output tokens. A process stops at 60 s, 4 MB of output or $0.25.

- A plan describes what is wrong today and what is true afterwards.
  The reader accepts old plans with file lists or check commands and omits those fields when it describes tickets.

## State

The queue holds a local deadline without storage or after a failed save. Writes to the same target wait for each other. Running processes are held until they end. If the host is killed, the watcher ends the agent's group. The call's temporary folder may remain.
