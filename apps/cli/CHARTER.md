---
kind: app
name: cli
purpose: "The factory command: a registry of verbs with safe terminal output."
imports: [contracts/sdk]
external: []
entries: ["."]
bin: [factory]
---

# cli (app)

Purpose: The factory command: a registry of verbs with safe terminal output.

## Boundary

The command-line client. It owns startup, command registration, terminal input and output and exit codes, never business rules or server state. Of the workspace it may import only the generated client, `contracts/sdk`; otherwise Node built-ins and declared packages for terminal output.

A token is never read from the command line. Text reaches the terminal only through the registry, which escapes control codes.

## Interface

- `factory [--project <id>] <command> [--json]`, `factory --help`. Command outcomes are `applied` (exit 0), `declined` (exit 1), `pending` (exit 3 after a server confirmation), and `unknown` (exit 3 when no answer is available). Both exit 3 outcomes include the command ID. Reads exit 0, refusals and errors exit 1, and wrong usage exits 2.
- Below, `factory` stands for the program. Its own texts name it as it runs from the repository's folder, `node apps/cli/src/main.ts`, so a printed command can be copied.
- `factory queue` shows the tickets to do in the tracker, by priority and then by age: which are ready, and what the others wait for. It says how old the answer is and whether the list is cut. A cancelled ticket still holds up the others, and the text says that somebody should look. `--refresh` asks the tracker now, at most once a minute for everybody. It starts nothing and doesn't say what is started next.
- `factory start <ticket>` starts a ticket, or names the item that already works on it. At a terminal it shows the full ticket and asks for a typed yes when the server offers `GetTicket`. A changed ticket needs another confirmation under a new command ID. With `--seen <digest>` it sends that revision without asking and refuses a server without `GetTicket`. Without a terminal or a preview on the server, a start without `--seen` keeps the original unguarded behaviour.
- `factory spend [--month YYYY-MM]` shows the owner estimated costs by UTC month, ticket and start. For one month it lists only that month's totals and leaves out limits and warnings for whole starts. Usage and gaps with no known month appear separately, outside the selected total, under `undated` in `--json`.
- `status <item>` says in its first line what happens now, or how the item ended and why, and in its second what comes next and whether somebody has to act. Below stand an open approval with the commands that decide it, the time of the last change, the agents' time, the tokens (new and cached input apart, and how many turns are not counted), the pull request and the merge commit. What a reviewing agent said about the change is shown in quotes, with unseen characters written out. It names the commit that was read and says that later work, if any, was not reviewed. An open approval names its own commit, so the two can be compared. The text calls a value unknown only when it should be there and can't be read. What the factory doesn't record is no line of its own. Stages, tasks, runs, steers and spend are in `--json`. In text, the owner also sees the estimated cost and limit warnings for this start and the estimated cost of the whole ticket when linked. If the report or start is unavailable, the text says `Cost unavailable.` `stop <item> [<run>]` stops a run. The item then waits until `resume <item> [<run>]` lets it go on, or it is cancelled. Without a stopped run, `resume` is refused. `cancel <item> ["<reason>"] [--revision <id>]` ends the item. The cancel command in `status` names the revision shown. If it changed, the terminal shows the new status and sends nothing more. Without the option, `cancel` reads the latest revision before sending. Until its runs and what it sent are over, its status is `stopping`, and no other ticket starts. An unknown reason code is shown as it is.
- When `cancel` returns `workflow_missing`, check the original server and namespace. Missing history can hide work that is still running. The refusal and the status at that revision give a complete command naming the project, item and revision. Run it only if you accept that risk. It still waits for known open workflows.
- `factory list [--after <cursor>]` tells each open item in the words of `status`, without its time, its tokens and the approvals already given, under the key and the quoted title of its ticket. Ended ones follow in a line each. When there are older items, the last line names the command that shows them.
- `factory approve <approval>` and `factory reject <approval> "<reason>"` print the text of a change first and what would be done last, right above the digest. Long text is cut and says so; `--full` prints all of it. An approval then asks for a code or for a typed yes, whichever the server wants. With `--digest <digest>` it asks only while the request has that digest, and is refused otherwise; the board's command names it. Without a terminal `approve --yes <digest>` answers yes for exactly the change with that digest. Where a code is needed it is refused. With `--unless-critical` it also refuses a change that is critical or where nobody can say so, also when the answer is not the mark that the approval's evidence names, and asks the server for nothing more. With `--json` the card comes with `critical`: its `state` and `hits`. After the decision they say what happens now and how to follow it.
- `factory diff <approval>` prints the exact change the approval is bound to, before anything is pushed. It names the commit, the digest of the change and the digest of the card, and first compares the bytes with the digest that the card names for them. Control, direction and unseen characters and bytes that are no UTF-8 are written out, in lines that start with `!` and double their own backslashes. Every other line is printed as it is. A binary file is named and its content is not shown. A change that can't be read or doesn't match is refused, and no part of it is shown. The last lines say that the change ends there. `--json` gives the bytes in Base64. The card of `approve` and `reject` and the `status` of an item with an open approval name this command when the server offers the read.
- `factory send-back <approval> "<note>"` closes a request and has the agent go on from its change with the owner's words. It shows the card and asks no question, since nothing ships by it. `status` offers it when the server says that the change can go back, and says how often it did.
- `factory withdraw <approval>` takes an approval back as long as nothing was sent under it. It asks no question. With `--command-id` the server is always asked, so a withdrawal whose answer got lost gives the same answer again. `status` lists what was approved for an item and says who approved it if it wasn't the owner.
- For a program with a login of its own the server names no challenge. `approve` then sends the answer without one.
- `factory command <id> [--json]` finds a stored command and rechecks access with the current login. The executable takes the binding from `FACTORY_API_URL` and `FACTORY_TOKEN`. Set `FACTORY_STATE_DIR` to an owner-only directory for the login when using more than one principal at an API. The default is `~/.factory`.
- `.`: `createRegistry()`, where each feature of the app adds its verbs, and the types a verb uses. A verb gets its input and the named project from the registry and returns its outcome; it never writes to a stream.

## State

Owner-only local command intents for receipt recovery, scoped to the API binding. Each record holds the command ID, operation, project and input digest. A start bound to a preview also keeps the ticket key, optional work type and revision so an unknown outcome can give the exact command to repeat. The ticket text stays out of the record. The CLI writes the intent after the SDK validates the request and before dispatch. Locally invalid input returns `invalid_request` and leaves the ID available for corrected input.
