---
kind: connector
name: runtime-claude
purpose: Runs the installed Claude program on the host with its own tools off.
owner: core
implements_port: worker-runtime
imports: [contracts, platform-host-program, ports/worker-runtime]
external: []
---

# connector-runtime-claude (module)

Runs the Claude program that is installed and logged in on this machine, one process per turn. The program's own tools are off, so it can act only through the two tool servers of the run.

## Boundary

- **Owns** the start arguments and environment, the files in the private folder of a turn, and the meaning of the program’s output. `platform-host-program` owns the process, the turn and the folder itself. Its watcher ends the program's group if the runner dies, also during a short question.
- **Does not own** the tools behind the two servers, the run token, retries, a session's place in a run, or the program's login. It never reads a login: the program uses its own.
- **May import** its own port, the contracts, `platform-host-program` and Node built-ins.

## Interface

- `claudeRuntime(options)` implements `WorkerRuntime` for one model, one effort and one list of tools. The host gives the program's path and `runToken(fence)`, which is asked for the run's token when a turn starts. It may also give `providerAccountRef` (default `host-login`), which names the account on quota observations folded from the stream. A session can name fewer `tools` than were configured. The program must then report exactly those.
- `pins()` reads the installed program and returns the versions, program digest, start settings digest and configured tools. `health()` is ready when that reading succeeds.
- `start(spec)` and `resume(ref, spec)` give a handle for one turn. `sessionRef(nativeSessionId)` gives the reference for a resume. Resume refuses a session that this runtime didn't see start, and another project, assignment, prompt, program file or settings.
  `restore(ref, spec)` checks the same binding against the current spec and program when the runner supplies a checkpoint from before a restart.
- `spec.runDir` must not exist yet, in a folder of this user that others can't write to. It is removed when the turn ends. The token file goes first, by itself.
- The tool servers are `factory` (`spec.gatewayUrl`) and `sandbox` (`spec.workspaceToolsUrl`). Both addresses must be `127.0.0.1` or `[::1]`, because they get the run token. The program skips a server named `workspace` without an error, as it keeps that name for itself.
- `readClaudeAccount(path)` asks the program at `path` once whether it is signed in: `signed_in` with the kinds of login and subscription if the program names them, `signed_out`, or `unreadable` with a fixed code. The address of the account is in no answer and no error. It throws only when a process of the program stays behind.
- `pollQuota(account)` asks the installed program for its structured usage limits to read what is left of the plan and when it resets.
  That takes no model turn.
  A plan with all-model time windows reports their remaining percentages and valid resets, while a plan billed by usage reports the remaining percentage of its tightest active spending limit or an unlimited `usage` reading when no limit is set.
  A reset that can't be read or can't belong to its window is left out.
  An answer that can't be read, a missing login or a timeout gives `unavailable`.
- `claudeProvider.prices` supplies the published prices for its models.
- `claudeProvider.chat` keeps the closed settings of a question and retains the native conversation for later turns.
  Without a model it takes the one of `ask`.
  A changed program or configuration invalidates the saved continuation.
- `claudeProvider.ask` uses `askClaude(path, { rules, text }, timeoutMs, signal)` for one short turn on Haiku, with tools, settings, servers and session persistence off.
  The text goes on standard input.
  A failure or a timeout gives nothing.
- One tool call may take two hours, also without a sign of life. The program waits for its answer: moving a long call to the background is switched off.

## Prices

Rates are USD per million tokens at standard speed and global routing.
The list was checked 2026-12-27. [Claude Platform pricing](https://platform.claude.com/docs/en/about-claude/pricing)

| Model                                          | Fresh input | 5-minute writes | 1-hour writes | Cache reads | Output |
| ---------------------------------------------- | ----------: | --------------: | ------------: | ----------: | -----: |
| `claude-fable-5-2`                             |           8 |              10 |            16 |        0.20 |     40 |
| `claude-opus-5-6`                              |           4 |               5 |             8 |        0.20 |     20 |
| `claude-sonnet-5-6`                            |           2 |            2.50 |             4 |        0.10 |     10 |
| `claude-haiku-5-5` up to 100,000 prompt tokens |        0.10 |           0.125 |          0.20 |        0.01 |   0.50 |
| `claude-haiku-5-5` above 100,000 prompt tokens |        0.50 |           0.625 |             1 |        0.05 |   2.50 |

Haiku 5.5 charges by total prompt input per request, including cache writes and reads.

## The run token

It is written to `servers.json` (mode 0600) in the turn's folder (mode 0700), and the program gets the path of that file. It is not in the arguments, the environment, the prompt or the program's session record. The folder is removed at the end, also after a stop. If this process itself is killed, the folder stays: the host must remove what it finds in the parent folder before it starts new runs.

Run `node scripts/start-options.ts claude <absolute-program-path> <model>` from the repository root once for each new version, before a release.
It uses the installed login for one turn.

## State

`host_session` of `platform-host-program` is the life of one turn. Only a result, no open tool call and exit code 0 together complete it. The program has five seconds to end after its result; an exit that had to be forced is a failure. A stop first interrupts, then kills the whole process group, and is reported as an interruption whatever the exit code.

If the program answers a call of a tool outside the list with anything but "no such tool", the turn fails with `host_tool_answered`. An unanswered foreign call also prevents resume.

During an open turn, `thinking_tokens`, thinking and redacted thinking blocks, and known compaction status and boundary lines yield `working` without content. A provider retry gives no activity.
The program prints each block of a message on a line of its own, so each `assistant.text` and `tool.requested` carries the message ID as `message`.
An empty text, a thinking block and a message without content give an `assistant.text` with an empty text, so the host sees a last message that says nothing.

## Tokens

Assistant messages report counts for the model calls so far, keyed by message ID so repeated frames update the same measurement.
The native transcript can supply the last counts after an interruption, starting at its position before a resumed invocation.
The result supersedes the running counts and applies to its own invocation, also after a resume.
Each call sends the whole conversation again, so the same text counts once per call, mostly as cached input.
The calls that shorten a long conversation are omitted from the result.
A failed result's zeros count only when the provider refused the first request and no line shows work or another try.
The connector keeps measured running counts when a failed result gives no usable total.

## Limits of time

The time before a start, with the wait for the token, is one minute. A turn may take a day and reading the version ten seconds. A stop also ends the wait before a start and the question for the version. A process or a private folder that stays is told as `process_left_behind` or `run_folder_left_behind`, also after a stop.

## Left out

- A swap of the program file by another process of the same user, in the moment between the last comparison of its digest and the start. Such a process could do anything the program can. An update by the program itself is noticed: it is compared before each start.
- Another account kind, such as an API key: `account_kind_unsupported`.
- A fixed answer shape: `output_schema_unsupported`.
- A stop reason other than a finished answer: `stop_reason_unsupported`.
- A frame this connector doesn't know: `unknown_frame_<type>_<subtype>`, or `unknown_frame` when its type isn't on the connector's own list.
  Only names on that list are taken over, never anything else of the line.
  A new program version may need a new adapter version.
  `tests/claude.test.ts` checks the connector’s stream handling with a stand-in.
- The weekly window of a single model, such as Fable, in the usage reading.
- A reset time or utilization that the program omits, writes in an invalid form or contradicts with the window's status stays unknown.
- A child process that leaves the process group on purpose. It is noticed only when it keeps the output open (`process_left_behind`), and it isn't ended. The program's own tools, which could start one, are off.

The program itself writes a session record and logs to its own folders in the user's home. They stay after a turn, because a resume needs the record.
