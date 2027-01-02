---
kind: app
name: cli
purpose: "The factory command: a registry of verbs with safe terminal output."
imports: [contracts/sdk, contracts/operations, contracts/words]
external:
  - { name: "@modelcontextprotocol/server", verdict: direct, reason: "MCP over standard input and output" }
  - { name: "@modelcontextprotocol/client", verdict: direct, dev: true, reason: "drives the tool server in its test" }
entries: ["."]
bin: [factory, factory-mcp]
---

# cli (app)

Purpose: The factory command: a registry of verbs with safe terminal output.

## Boundary

The command-line client.
It owns startup, command registration, terminal input and output and exit codes, never business rules or server state.
Of the workspace it may import the generated client (`contracts/sdk`), the HTTP operation metadata (`contracts/operations`) and shared text (`contracts/words`).
Its tests may also import the process testkit.
It can also use Node built-ins and declared packages.

A token is never read from the command line.
The registry escapes control codes in all command output.
The separate read-only viewer draws activity and the latest command on the terminal during attach.

## Interface

`ticket status <item>` and `ticket start <ticket>` also accept the shorter forms `status` and `start`.
With `--wait <seconds>`, an applied start shows its receipt and then follows the returned item as status does.
On a refused environment build, status quotes the untrusted build output and includes the lines as `untrustedBuildOutput` in JSON when available.

- `factory [--project <id>] <command> [--json]`, `factory --help`. Command outcomes are `applied` (exit 0), `declined` (exit 1), `pending` (exit 3 after a server confirmation), and `unknown` (exit 3 when no answer is available). Both exit 3 outcomes include the command ID. Reads exit 0, refusals and errors exit 1, and wrong usage exits 2.
- Below, `factory` stands for the program. Its own texts name it as it runs from the repository's folder, `node apps/cli/src/main.ts`, so a printed command can be copied.
- `factory admission status` (or `factory admission`) shows whether starts are closed, the mode, the limit and every open item. `--json` includes the revision. The owner closes new starts in one project with `factory --project <id> admission drain` and reopens them with `factory --project <id> admission abort`. Both commands accept `--command-id` for retries. Neither stops work or changes the mode or limit. The update script must drain each project in `FACTORY_PROJECTS` separately and reopen each with the owner's login after startup succeeds. An empty list alone cannot certify shutdown.
- `factory suggestions` lists open retro suggestions, and `factory suggestions --all` includes answered ones.
  It quotes the agent's text, including the full content of a proposed factory file, and prints the `own undo <commit>` command next to measured own-layer outcomes.
  `factory suggestions accept <id>` and `factory suggestions decline <id>` bind the answer to the listed report digest, print any own-layer refusal sentence, and state when an accepted factory entry takes effect or can be built by the user's own agent.
- `factory handoffs [<item|ticket>]` shows what the agents left at the end of their runs, the newest first, with their text quoted and the facts of the factory on a line of their own.
  `--words`, `--work`, `--result`, `--smooth`, `--role` and `--author` find them, and `--after` gives the next page.
  `factory handoffs remove <item> <handoff>` removes the text of one for good.
- `factory result <item>` checks the brief or report against its digest before showing it to the owner with its source revision. It quotes each agent text on one line and numbers the directions in order. `factory direction <item> <number|decline>` binds the choice to the current visit, digest and item revision.
- `FACTORY_HOME` names the factory's folder by absolute path and defaults to `~/.factory`.
- `factory connector guide <kind>` shows how to build a `work-source`, `worker-runtime` or `code-host` connector with the skill `build-connector` and the interface types.
  It shows an example for `work-source` and `code-host` and both conformance suites and their stand-in types for `worker-runtime`.
  The code-host guide also shows the stand-in types and `judgeChecks` source.
  `factory connector check <id>` runs `packages/ports/scripts/check-connector.ts` on `own/connectors/<id>` in the factory's folder with the kind from the line `kind:` of its `connector.yaml`.
  For trackers and code hosts it names the tool gaps declared by the stand-in, including when the check passes.
  For worker runtimes it names the provider cases that the locked process leaves unchecked.
  A failed check prints the failed cases and exits 1.
  A check over 2 minutes is stopped.
  Both commands only read repository files by path and start that one script.
  They need no login and call no API.
  The MCP tools `factory_connector_guide` and `factory_connector_check` give long text in pages.
  The MCP server keeps the last failed report of each ID, so that its pages come from one run.
  Another check of the same ID replaces it.
  A check keeps only the last million characters of its output.
- `factory own list` shows what the owner keeps for the whole factory: kind, name, whether it is `on` or `waiting` for the owner's yes, when and why it changed, and the commit.
  `factory own add <kind> <file or folder> --why <text>` adds an entry with the name of the file or folder, or replaces the one of that name.
  It sends the text of the files, never a path outside the entry, and refuses a link, a file that isn't UTF-8 text, more than 64 files and more than 1 MiB.
  With `--files <JSON>` the content comes from the option and the argument is only the name; the MCP tool uses this.
  `factory own undo <commit>` takes one change back.
  A refusal of the own layer is printed unchanged.
  Only the owner's login may use these.
- `factory guide` prints what an agent has to know: the flow, the commands, the exit codes, what only the owner does and what a program's own login may do.
- `factory project list` names the projects that the login opens and the requests that it may see, and says for each what happens now.
  `factory project add <owner>/<repository> --team <team> [--name <name>]` asks for one more and looks for up to 20 seconds what comes of it.
  A refused request and a project whose programs do not run exit 1.
  A request still under way exits 0 and says so.
  `factory project change <name>` with `--team` (once for each team), `--model`, `--effort` or `--work-type` asks for other settings, for the owner only.
  What isn't named stays, and `--team` names all teams of the project from then on.
  The receipt says only that the factory has the change, so the command looks for up to 20 seconds what comes of it, and exits 3 if that isn't clear by then.
  An open ticket refuses it and is named.
  If another project has the same profile name, this one gets a profile of its own, `p-` and the first eight characters of its ID.
  When the factory reports `internet: open` on an addition or retry, `project add` warns that the sandbox can send code to any public internet address and explains how to limit access.
  The owner can repeat `--allowed-host <host>` to limit the project to named hosts.
  A refusal for missing package hosts tells the owner which flags to add.
  When an addition records a list, `project add` and `project list` name the hosts allowed at setup or say the list was empty.
  While setup is under way they name the hosts that will be allowed after it, and with a problem they name none.
  For a running project whose policy is known, `project list` shows the active internet mode, the allowed hosts when the login may see the project's settings, and any pending difference in the project's file.
  The owner edits the project's file to change its hosts for the next project start or its passthrough setting for the next factory start.
- `factory project list` shows the current and pending team names when the API knows them, and IDs for the other teams.
  It shows the saved environment's build state, time and checked failure details, when available.
  `factory project change <name> --tools "Java 25, Maven, gh, Postgres client"` requests a setup build when the runner starts.
  Read the proposed instructions in `factory project list`, then run `factory project change <name> --approve-setup <digest>` before starting a ticket.
  The command refuses a proposal whose digest differs from the one shown.
  Edit the lines below the setup comment in `environment.instructions` if needed, or repeat `--tools` after approval to request a fresh setup.
- In `project add`, `--team` accepts a key or full name, or `"Tracker: Team"` to search within one tracker.
  Use `"The folder of tickets: Notes"` for a folder named `Notes` in the factory’s tickets directory.
  Repeat `--provider` to restrict the new project to the named installed providers.
  In `project change`, `--team` accepts a key or full name on the project's current tracker.
- `factory ask <ticket> "<question>"` asks the owner’s question and shows the answer, verified sources and cost.
  Claude and Codex support ticket chat.
  The ticket’s spend report lists chat separately.
- `factory ticket <ticket>` shows a ticket as a start would use it, with the digest for `start --seen`.
- `factory list`, `factory status` and `factory waiting` mark open tickets with no active agent and no stored move for 30 minutes, with the time and the visible wait.
- `factory list`, `factory status` and `factory waiting` say when a ticket waits in vain and why.
  When the wait is over or can't be judged, `status` and `waiting` give the command that cancels the item at the revision shown.
- `factory list`, `factory status` and `factory waiting` show the next try time and reason as soon as a round retry is scheduled.
  `factory resume <item>` can start that try immediately.
  A scheduled retry also ends the polling of `status --wait` and `waiting --wait`.
- `factory waiting` shows what waits for the owner: approvals with the commands that decide them, open questions of an agent, and steps for a person. It names each of the three that the login can't read. It decides nothing. The option `--wait <seconds>` (1 to 86400) repeats the look at 10-second intervals until an entry is pending, a part is unreadable or the time runs out. Once a look was answered, a dropped connection is tried again.
- `factory open <item|ticket> [<run>] [--editor <name>]` opens the working agent's own folder on the local Mac.
  A ticket selects its newest item.
  When several agents are working, name one of the listed runs.
  Without a run ID and with no agent working, the command tries only the newest run that has not ended.
  A folder can open only after preparation and before the run ends.
  The agent can see and overwrite edits, so keep the editor in restricted mode.
- `factory attach <run>` opens the checkout’s local read-only tmux viewer on the terminal connected to standard input.
  Leave with Ctrl-B d.
  It takes no `--json`.
  The CLI sends the client binding and whether the project offers `GetRunCommand` over private IPC.
  The viewer draws the activity and command, and the registry prints the outcome.
- `factory take-over <item>` records who took over a cancelled or failed item.
  An agent with a takeover login can use the command without a terminal, and its `--json` answer includes the handoff.
  A takeover login can take over running work through the same command, which first ends the item.
  Before cancelling open work at the revision it read, the owner path asks for a typed yes at a terminal.
  If cancellation is applied, pending or already underway (`stopping`), it waits up to a minute for the item to end without cancelling again.
  If it cannot confirm the end, it says the takeover was not recorded and prints the command to repeat.
  For an owner it sends the takeover after the item ends, and for an agent it waits up to a minute for the takeover receipt to settle.
  It repeats the same command ID to retrieve the handoff after receipt polling or while waiting for the folder.
  If the agent's receipt is still pending, text and JSON give the exact takeover command to repeat to retrieve the handoff.
  It shows each kept folder and how long it stays, with a command to continue the writer's conversation only in its matching folder.
  Status and list show who took over and when, and the reported tracker state with its read time, or that it is unknown.
  The queue marks a taken-over last try as “Taken over”.
  If the local API is unreachable, the same command asks for a typed yes and calls the local launcher with the owner's terminal login.
  The launcher checks the stopped installation and returns the locations of private copies of saved work and the available resume commands.
  For cancelled or failed work, the CLI also shows which finished changes have no saved mirror.
- `factory queue` shows the tickets to do in the tracker, by priority and then by age: which are ready, and what the others wait for. It says how old the answer is and whether the list is cut. A cancelled ticket still holds up the others, and the text says that somebody should look. `--refresh` asks the tracker now, at most once a minute for everybody. It starts nothing and doesn't say what is started next.
- The queue gives one reason beside each ticket whose labels prevent an automatic start.
- A ticket whose earlier try has ended is listed under “Cannot start automatically” with how that try ended and the command that starts it.
  If the past tries can't be read, the line about the order says so.
- `factory start <ticket>` starts a ticket, or names the item that already works on it. At a terminal it shows the full ticket and asks for a typed yes when the server offers `GetTicket`. A changed ticket needs another confirmation under a new command ID. With `--seen <digest>` it sends that revision without asking and refuses a server without `GetTicket`. Without a terminal or a preview on the server, a start without `--seen` keeps the original unguarded behaviour.
- `factory spend [--month YYYY-MM]` shows the owner estimated costs by UTC month, ticket and start. For one month it lists only that month's totals and leaves out limits and warnings for whole starts. Usage and gaps with no known month appear separately, outside the selected total, under `undated` in `--json`.
- `factory spend <item>` lists the runs of every start of the ticket, or just that item when unlinked.
  Each row shows the try, UTC start, duration, role, purpose, program, model, result, token counts and estimated price.
  The conversation column shows why the conversation continued or was replaced when that decision was recorded.
  It marks missing counts and uses the server’s ticket total, rounded after adding the reports.
  The month option applies to the project report alone.
- `status <item>` says in its first line what happens now, or how the item ended and why, and in its second what comes next and whether somebody has to act. Below stand an open approval with the commands that decide it, the time of the last change, the agents' time, the tokens (new and cached input apart, and how many turns are not counted), the pull request and the merge commit. What a reviewing agent said about the change is shown in quotes, with unseen characters written out. It names the commit that was read and says that later work, if any, was not reviewed. If the ticket reaches shipping without its reviewer starting, status says so. An open approval names its own commit, so the two can be compared. The text calls a value unknown only when it should be there and can't be read. What the factory doesn't record is no line of its own. If the server offers `GetWorkTiming`, the lines below the agents' time and tokens say how the item's elapsed time divides, and `--json` has the answer as `timing`, or null when there is none. A time that wasn't measured is named, never shown as none. If the server offers `GetDeliveryOrder`, one line names the project's delivery turn and what follows, and `--json` has it as `deliveryOrder`, or null. Stages, tasks, runs, steers and spend are in `--json`. The cost is recorded nowhere. `stop <item> [<run>]` stops a run. For a paused item, `status` offers `resume <item>`. This resumes the item even if a run was stopped separately. Otherwise it resumes the one stopped or stopping run. `resume <item> <run>` targets only that run, including the predecessor of a replacement held by a pause. Both forms send the revision just read and refuse when there is no matching target. `cancel <item> ["<reason>"] [--revision <id>]` ends the item. The cancel command in `status` names the revision shown. If it changed, the terminal shows the new status and sends nothing more. Without the option, `cancel` reads the latest revision before sending. Until its runs and what it sent are over, its status is `stopping`, and no other ticket starts. An unknown reason code is shown as it is. The option `--wait <seconds>` (1 to 86400) repeats the look at 10-second intervals and prints the same answer once the item is no longer received, running or stopping, an approval or a question waits, a step for a person is shown, the approvals or the question can't be read, or the time runs out. The exit code is 0 then. Once a look was answered, a dropped connection is tried again.
- `stop <item>` pauses a starting or running item that has no open run, at the revision just read.
  An item that is still starting shows the pause once its start is over, and `resume <item>` also lifts it before that.
  It needs a server that offers `PauseWork`.
  A named run is never replaced by the item.
- A missing workflow or history warns that work may still be running and that the factory checks again automatically.
  When `cancel` returns `workflow_missing`, the refusal gives a complete command naming the project, item and revision.
  Check the original server and namespace before accepting that risk.
  The command still waits for known open workflows.
- `factory steps list` shows the open step for this project. `factory steps show <step>` shows the latest check and, while waiting, the GitHub guide. Text `status <item>` includes that guide. The factory checks again without a reply. `factory steps report <step> done|failed|unsure` records an outcome. Only the access check can confirm success. Use `steps show <step> --after <cursor>` for older reports.
- The first line of `list` and `status` for a working item includes the agents’ own estimates and how long ago they spoke, when available.
  After ten minutes it gives only the time without a report for that agent.
  A recent conversation recovery report gives the decision and its reason.
  The same notes appear in `now` in the list JSON and the MCP answers.
  They change no action or wait.
- `factory list [--after <cursor>]` tells each open item in the words of `status`, without its time, its tokens and the approvals already given, under the key and the quoted title of its ticket.
  The first page shows the open items and gives the total when they exceed the default page size.
  At the response limit it also says how many open items are omitted.
  Ended ones follow in a line each.
  When there are older ended items, the last line names the command that shows them.
  JSON adds `now` and `next` to each row and gives `openCount` and any `openOmitted` count when the service supplies them.
- `factory approve <approval>` and `factory reject <approval> "<reason>"` print the text of a change first and what would be done last, right above the digest. Long text is cut and says so; `--full` prints all of it. An approval then asks for a code or for a typed yes, whichever the server wants. With `--digest <digest>` it asks only while the request has that digest, and is refused otherwise; the board's command names it. Without a terminal `approve --yes <digest>` answers yes for exactly the change with that digest. Where a code is needed it is refused. With `--unless-critical` it also refuses a change that is critical or where nobody can say so, also when the answer is not the mark that the approval's evidence names, and asks the server for nothing more. With `--json` the card comes with `critical`: its `state` and `hits`. After the decision they say what happens now and how to follow it.
- `factory diff <approval>` prints the exact change the approval is bound to, before anything is pushed. It names the commit, the digest of the change and the digest of the card, and first compares the bytes with the digest that the card names for them. Control, direction and unseen characters and bytes that are no UTF-8 are written out, in lines that start with `!` and double their own backslashes. Every other line is printed as it is. A binary file is named and its content is not shown. A change that can't be read or doesn't match is refused, and no part of it is shown. The last lines say that the change ends there. `--json` gives the bytes in Base64. The card of `approve` and `reject` and the `status` of an item with an open approval name this command when the server offers the read.
- `factory answer <item> <question> [<number>]` shows an agent's question with its numbered options and sends the chosen one. Without a number it asks at a terminal and only shows the question on a pipe. An answer approves nothing. `waiting` and `talk` print the command for each open question.
- `factory send-back <approval> "<note>"` closes a request and has the agent go on from its change with the owner's words.
  With `--show-next` the next version waits for the owner whatever its review says.
  It shows the card and asks no question, since nothing ships by it.
  `status` offers it when the server says that the change can go back, and says how often it did.
- With `GetWorkReviewHistory`, `status <item>` lists the review runs in start order and names the run that settled an objection when the API gives one.
  `status --json` includes the response as `reviewHistory`.
- `factory withdraw <approval>` takes an approval back as long as nothing was sent under it. It asks no question. With `--command-id` the server is always asked, so a withdrawal whose answer got lost gives the same answer again. `status` lists what was approved for an item and names the approver, using the title from the API. It distinguishes the publication rule from an independent review and a program.
- For a program with a login of its own the server names no challenge. `approve` then sends the answer without one.
- `factory command <id> [--json]` finds a stored command and rechecks access with the current login.
  The executable takes the binding from `FACTORY_API_URL` and `FACTORY_TOKEN`.
  If both and `FACTORY_TOKEN_FILE` are unset, it takes the address and login from `client.json` (`{"url", "token"}`), which the launcher writes in the factory's folder at each start.
  The command refuses the file with `unauthenticated` unless the user owns it, it is closed to others, it has no links and it holds at most 4096 bytes.
  A missing file, another form or an address outside `http` or `https` gives `client_unconfigured`.
  Receipts default to the factory's folder.
  Set `FACTORY_STATE_DIR` to an owner-only directory for the login when using more than one principal at an API.
- `FACTORY_TOKEN_FILE` names a file with a login, for an agent. It wins over `FACTORY_TOKEN`. The file must belong to the user and be closed to others. The receipts of such a login are kept beside it, in `<file>.state`, unless `FACTORY_STATE_DIR` is set.
- The local launcher runs a ticket-only MCP server over standard input and output with `factory mcp`.
  It uses the registry for project discovery, the queue, ticket and work reads, and takeovers.
  The launcher uses the `createTicketToolServer` entry and supplies the local return operation.
  The credential comes only from `FACTORY_TOKEN_FILE` and goes only to the loopback API configured by the launcher or to its local return operation.
  Tool answers put ticket and review content in `untrustedData`.
- `factory-mcp` (`src/mcp.ts`) offers the verbs as MCP tools over standard input and output, for an agent without a shell.
  Each tool runs a verb through the registry and shortens the answer.
  It takes its login only from `FACTORY_TOKEN_FILE`, since it inherits the owner's environment, and never reads `client.json`.
  Before its first other request with a credential, it checks the server's capabilities for the instance and its visible projects.
  It accepts known reads, ticket starts and project requests.
  The server authorizes each operation.
  The tools `factory_own_list`, `factory_own_add` and `factory_own_undo` are the exception to the check for a chat's login: the server takes only the owner's login for them, so they send whatever login the file holds.
  Every other tool still refuses the owner's login.
- `.` exports `createRegistry(env?)`, where each feature of the app adds its verbs, and the types a verb uses.
  The registry and the login bindings use the process environment unless the caller supplies one.
  A verb gets its input and the named project from the registry and returns its outcome without writing to a stream.

## State

Owner-only local command intents for receipt recovery, scoped to the API binding. Each record holds the command ID, operation, project and input digest. A start bound to a preview also keeps the ticket key, optional work type and revision so an unknown outcome can give the exact command to repeat. The ticket text stays out of the record. The CLI writes the intent after the SDK validates the request and before dispatch. Locally invalid input returns `invalid_request` and leaves the ID available for corrected input.
