---
kind: connector
name: runtime-codex
purpose: Runs the installed Codex program on the host with its own tools off.
owner: core
implements_port: worker-runtime
imports: [contracts, platform-host-program, ports/worker-runtime]
external: []
---

# connector-runtime-codex (module)

Runs the Codex program that is installed and logged in on this machine, one process per turn. The program's own tools are off, so it can act only through the two tool servers of the run.

## Boundary

- **Owns** the start arguments and environment, the files in the private folder of a turn, and the meaning of the program’s output. `platform-host-program` owns the process, the turn and the folder itself. Its watcher ends the program's group if the runner dies, also during a short question.
- **Does not own** the tools behind the two servers, the run token, retries, a session's place in a run, or the program's login. It never reads a login: the program uses its own.
- **May import** its own port, the contracts, `platform-host-program` and Node built-ins.

## Interface

- `codexRuntime(options)` implements `WorkerRuntime` for one model, one effort and one list of tools. The host gives the program's path and `runToken(fence)`, which is asked for the run's token when a turn starts. A session can name fewer `tools` than were configured, and is then offered only those.
- `pins()` reads the installed program and returns the versions, program digest, start settings digest and configured tools. `health()` is ready when that reading succeeds.
- `start(spec)` and `resume(ref, spec)` give a handle for one turn.
  `sessionRef(nativeSessionId)` gives the reference for a resume.
  Resume refuses a thread that this runtime didn't see start with `session_unknown`, and another project, assignment, prompt, program file or settings with `session_changed`.
  `restore(ref, spec)` accepts a runner checkpoint across process restarts, checking the same binding and restoring the saved cumulative token counters.
  A resumed turn has its own folder, token, addresses and tools.
  If the program answers with another thread, the turn fails with `session_changed`.
  After a thread mismatch, `conversation_too_long`, or when the program can't open the thread, the next resume is refused with `session_unknown`, so that the host starts a new one.
- `pollQuota(account)` asks the installed program's local server once for the plan's primary and secondary windows. The host supplies the account reference. Only the remaining percentages, limits and UTC resets go into the observation. A missing answer or a timeout gives `unavailable`. A known stop can block the plan even with a balance. An unknown permission cannot show recovery.
- `codexProvider.prices` supplies the published prices for its models.
- `codexProvider.chat` keeps the closed settings of a question and retains the native conversation for later turns.
  Without a model it takes the one of `ask`.
  A changed program or configuration invalidates the saved continuation.
- `codexProvider.ask` picks the fast model from the installed program's bundled list and runs one ephemeral turn with its closed catalogue, script runner disabled and no tool servers or run token.
  The rules go in a private file and the question goes on standard input.
  A failed or timed-out turn gives nothing.
- `spec.runDir` must not exist yet, in a folder of this user that others can't write to. It is removed when the turn ends.
- The tool servers are `factory` (`spec.gatewayUrl`) and `sandbox` (`spec.workspaceToolsUrl`). Both addresses must be `127.0.0.1` or `[::1]`, because they get the run token. Both must answer at the start, or the turn ends with `tool_server_unavailable`.
- One tool call may take two hours. The model's script stops waiting after 30 seconds and the model has to go on waiting, which its instructions tell it. A turn that ends while a call is open fails with `call_left_open`: nobody knows what that call did.

## Prices

The list uses standard-speed rates in USD per million tokens from [OpenAI pricing](https://developers.openai.com/api/docs/pricing).
Both cache-write fields use the 30-minute rate because usage reports omit the cache lifetime.
The higher rate for a single request above 272,000 input tokens is omitted because turn usage sums multiple requests.

## How the program works closed

A model turn skips user settings and rules by switches. No switch keeps the user's own `AGENTS.md` or `AGENTS.override.md` in `.codex` out of the model's instructions, so a run follows them, too. They change neither the sandbox nor the allowed tools. The short questions for the version and model list run in an empty home.

The local server loads user settings. A poll uses a fresh `HOME` and points `CODEX_HOME` at the same program directory as a session. It refuses with `limits_need_user_settings` if that directory is unsafe. The connector sets the built-in provider, the model and account service addresses and an empty notification command on the command line. The server gets no run token, starts no thread and is never asked for credentials. Its logs and databases go into the temporary folder. Codex may maintain its own installation ID in its directory.

On Codex 0.179.0, in a temporary home without a login, `initialize` succeeded and `account/rateLimits/read` required authentication.
Neither local test address received a request.
The MCP server, notification command, hook, skill and user rules left no marks.
A separate read of the test settings showed that `openai_base_url` alone left the account address unchanged.
Setting `chatgpt_base_url` overrode it.
This check cannot show where an authenticated request goes or what windows it returns.
The quota cases in `tests/codex.test.ts` check the request and isolation settings with a stand-in.

The model has one tool, a script runner without files, network, modules or a view of the environment. Beside the language it knows only the program's helpers for its answer. The script reaches the tools of the two servers and nothing else. Its runner is a feature of the program (`code_mode_host`) that must stay on. The program's own tools go by switches, and the patch tool by a private copy of the program's model list in which it is off. The digest of that list is part of the settings digest. A list in an unknown form is refused.

## The run token

The program takes a token for a tool server only from its environment, so it is in the variable `FACTORY_RUN_TOKEN` of the process. It is not in the arguments, a file or the prompt. Another process of the same user can read it for as long as the turn runs.

Run `node scripts/start-options.ts codex <absolute-program-path> <model>` from the repository root once for each new version, before a release.
It uses the installed login for one turn.

## State

`host_session` of `platform-host-program` is the life of one turn. Only a result, no open tool call and exit code 0 together complete it. The program has five seconds to end after its result; an exit that had to be forced is a failure. A stop first interrupts, then kills the whole process group, and is reported as an interruption whatever the exit code.

A tool call outside the tools of the two servers ends the turn with `host_tool_answered`. Codex’s own readers of what these servers offer (`list_mcp_resources` and two more) are allowed. The program’s `exec` and `wait` run the model’s script and wait for its result.

During an open turn, reasoning items yield `working` without their content. With the settings here the program prints none, so nothing shows that the model thinks. The runtime therefore names 30 minutes as its `quietMs`. In 1,245 runs, nearly all at medium or high effort, the longest stretch without a visible event or an open tool was 544 seconds. Measure again before a higher effort becomes usual. Warnings and provider retries give no activity.

An agent message that the program gives the phase `commentary` becomes an `assistant.text` with `commentary`.
An empty agent message gives an `assistant.text` with an empty text, so the host sees a last message that says nothing.

## Tokens

The JSON stream gives counts with its terminal line only.
After an interruption the host can read the last reported counts from the program's native rollout.
For a resumed thread the connector takes the native file position and cumulative counts before the invocation so later counts belong to this turn.
The terminal measurement supersedes the running counts.
Cached input is part of the input.

## Limits of time

The time before a start, with the wait for the token, is one minute. A stop in that time also ends a short question to the program. A process or a private folder that stays is told as `process_left_behind` or `run_folder_left_behind`, also after a stop. A turn may take a day and one short question to the program 20 seconds.

## Left out

- Cleaning up old threads.
  The program keeps the record of each turn's thread in `sessions` of its own directory, because a resume needs it.
  The run token is not in it.
  A short question leaves no record, unless it is asked with `chat` to go on later.
- A missing login and another account kind, such as an API key, are not told apart from a login that is refused: all are `login_refused`. Only reviewer discovery asks the program about its login. A session goes only to the address where the plan is served, so that a key that bills per token is refused and not used up.
- A fixed answer shape: `output_schema_unsupported`.
- The reset time in a turn's own limit event. The program tells that only in words without a time zone, so it is null. A separate poll can give the window's reset.
- A line this connector doesn't know: `unknown_frame_<type>_<item type>`, or `unknown_frame` when its type isn't on the connector's own list.
  Only names on that list are taken over.
  `tests/codex.test.ts` checks the connector’s stream handling with a stand-in.
- A swap of the program file by another process of the same user, in the moment between the last comparison of its digest and the start.
- A process that leaves the process group on purpose. The script runner does, but ends by itself with the program.
