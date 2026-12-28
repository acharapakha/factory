---
kind: connector
name: runtime-claude
purpose: Runs the installed Claude program on the host with its own tools off, after a check has proven that they are.
owner: core
implements_port: worker-runtime
imports: [contracts, platform-host-program, ports/worker-runtime]
external: []
---

# connector-runtime-claude (module)

Runs the Claude program that is installed and logged in on this machine, one process per turn. The program's own tools are off, so it can act only through the two tool servers of the run. It may start only after a check has shown this for exactly this program file and these start settings.

## Boundary

- **Owns** the start arguments and environment, the files in the private folder of a turn, the meaning of the program's output, and the check. The process, the turn, the folder itself and what the checks of the connectors have in common are of `platform-host-program`. Its watcher ends the program's group if the runner dies, also during a short question.
- **Does not own** the tools behind the two servers, the run token, retries, a session's place in a run, or the program's login. It never reads a login: the program uses its own.
- **May import** its own port, the contracts, `platform-host-program` and Node built-ins.

## Interface

- `CLAUDE_RECOMMENDED` is the model and effort for a new project when nobody chose others. The check refuses a model that doesn't work.
- `claudeRuntime(options)` implements `WorkerRuntime` for one model, one effort and one list of tools. The host gives the program's path, a private folder for checks and `runToken(fence)`, which is asked for the run's token when a turn starts. It may also give `providerAccountRef` (default `host-login`), which names the account on quota observations folded from the stream. A session can name fewer `tools` than were checked. The program must then report exactly those.
- `probe(request)` checks the installed program. The request must name what `pins()` returns: versions, the digest of the program file, the digest of the start settings and the tools. The check makes two short live turns, each eligible for one retry. Checks run one after another. A new request takes the earlier pass away at once, and only the newest result counts.
- `start(spec)` and `resume(ref, spec)` give a handle for one turn. `sessionRef(nativeSessionId)` gives the reference for a resume. Resume refuses a session that this runtime didn't see start, and another project, assignment, prompt, program file or settings.
- `spec.runDir` must not exist yet, in a folder of this user that others can't write to. It is removed when the turn ends. The token file goes first, by itself.
- The tool servers are `factory` (`spec.gatewayUrl`) and `sandbox` (`spec.workspaceToolsUrl`). Both addresses must be `127.0.0.1` or `[::1]`, because they get the run token. The program skips a server named `workspace` without an error, as it keeps that name for itself.
- `readClaudeAccount(path)` asks the program at `path` once whose login it uses: `signed_in` with the address and, if the program names them, the kinds of login and subscription, `signed_out`, or `unreadable` with a fixed code. The address is in no other answer and no error. It throws only when a process of the program stays behind.
- `askClaude(path, { rules, text }, timeoutMs, signal)` gives a small model one short turn, with every tool, setting, server and stored session off, and returns what it said. A failure or a timeout gives nothing. It throws only when a process of the program stays behind.
- One tool call may take two hours, also without a sign of life. The program waits for its answer: moving a long call to the background is switched off.

## The run token

It is written to `servers.json` (mode 0600) in the turn's folder (mode 0700), and the program gets the path of that file. It is not in the arguments, the environment, the prompt or the program's session record. The folder is removed at the end, also after a stop. If this process itself is killed, the folder stays: the host must remove what it finds in the parent folder before it starts new runs.

## The check

1. An open start, with the program's own tools on, must find harmless files made for this check. If it misses one, the check can't tell open from closed, and the result is `inconclusive`.
2. The closed settings then get the same attempts, on a start and on a resume. A stand-in for the model on this machine forces a call of every tool the open start listed. Each answer must be the program's known refusal, and the same for a file that exists and one that doesn't.
3. An open attachment control and a closed turn with the real model and the installed login check whether naming a file in the prompt can expose it. Each turn gets one more try if it proves nothing, exposes nothing unexpected and identifies no cause. The retry uses fresh files and servers under the same deadline.

The stand-in starts use an empty settings folder and a placeholder key, so no login is found or sent. Unexpected exposure ends the check with a failed verdict. Otherwise a named cause ends it with a fixed code such as `login_missing`, `login_refused`, `account_kind_unsupported`, `provider_limit`, `provider_unavailable` or `host_tool_answered`. Without a network the program gives no status of its own, so that ends in `timeout` or `inconclusive`. Anything not proven closed, and any answer that is missing, is not a pass. Each start has to name the exact tools. A passed check is kept in memory: after a restart, a changed program file or changed settings, a new one is needed. The folder for checks must be absolute and closed to others. It should be under the user's temporary folder. In some other places the program doesn't load the open bait, and the check is then `inconclusive`.

## State

`host_session` of `platform-host-program` is the life of one turn. Only a result, no open tool call and exit code 0 together complete it. The program has five seconds to end after its result; an exit that had to be forced is a failure. A stop first interrupts, then kills the whole process group, and is reported as an interruption whatever the exit code.

If the program answers a call of a tool outside the list with anything but "no such tool", the turn fails with `host_tool_answered` and the pass is taken back. The same happens to the pass when such a call never gets its refusal. Both cases notify the host through the optional `onHostTool` callback.

During an open turn, `thinking_tokens`, thinking and redacted thinking blocks, and known compaction status and boundary lines yield `working` without content. A provider retry gives no activity.

## Tokens

The tokens of a turn come from its result. They are the sum of all calls of the model in that turn, and of no earlier turn, also after a resume. Each call sends the whole conversation again, so the same text counts once per call, mostly as cached input. The calls that shorten a long conversation are not in the result, so their tokens are missing. `pnpm run live-claude-usage` proves all this with the installed program, without a login or a real model. Run it for every new version.

A failed turn's zeros count only when the provider refused the first request (no login, a refused login, a limit) and no line shows work or another try. Otherwise the turn reports no tokens: after a stop the program was seen to give zeros for an answer that had begun.

## Limits of time

The time before a start, with the wait for the token, is one minute. A turn may take a day, the whole check three minutes, and reading the version ten seconds. A stop also ends the wait before a start and the question for the version. A process or a private folder that stays is told as `process_left_behind` or `run_folder_left_behind`, also after a stop or when the check's time is over.

## Left out

- A swap of the program file by another process of the same user, in the moment between the last comparison of its digest and the start. Such a process could do anything the program can. An update by the program itself is noticed: it is compared before each start and again before a pass is kept.
- A resume after this process was restarted: `session_unknown`. The sessions that started here are kept in memory, like the pass.
- Another account kind, such as an API key: `account_kind_unsupported`.
- A fixed answer shape: `output_schema_unsupported`.
- A stop reason other than a finished answer: `stop_reason_unsupported`.
- A frame this connector doesn't know: `unknown_frame_<type>_<subtype>`, or `unknown_frame` when the line has no usable name. Only letters, digits and `_` are taken over, never anything else of the line. A new program version may need a new adapter version. The check refuses such a frame with the same code, but it makes no long call: lines that come only then are met by `pnpm run live-claude`, which should run for every new version.
- Per-account quota storage is deferred until provider selection uses those readings.
- Polling quota outside a turn: `pollQuota` is absent, because the program reports quota only on a turn's stream. A reset time or utilization that the program omits, writes in an invalid form or contradicts with the window's status stays unknown.
- A child process that leaves the process group on purpose. It is noticed only when it keeps the output open (`process_left_behind`), and it isn't ended. The program's own tools, which could start one, are off.

The program itself writes a session record and logs to its own folders in the user's home. They stay after a turn, because a resume needs the record.
