---
kind: connector
name: runtime-codex
purpose: Runs the installed Codex program on the host with its own tools off, after a check has proven that they are.
owner: core
implements_port: worker-runtime
imports: [contracts, platform-host-program, ports/worker-runtime]
external: []
---

# connector-runtime-codex (module)

Runs the Codex program that is installed and logged in on this machine, one process per turn. The program's own tools are off, so it can act only through the two tool servers of the run. It may start only after a check has shown this for exactly this program file and these start settings.

## Boundary

- **Owns** the start arguments and environment, the files in the private folder of a turn, the meaning of the program's output, and the check. The process, the turn, the folder itself and what the checks of the connectors have in common are of `platform-host-program`. Its watcher ends the program's group if the runner dies, also during a short question.
- **Does not own** the tools behind the two servers, the run token, retries, a session's place in a run, or the program's login. It never reads a login: the program uses its own.
- **May import** its own port, the contracts, `platform-host-program` and Node built-ins.

## Interface

- `CODEX_RECOMMENDED` is the model and effort for a new project when nobody chose others. The check refuses a model that doesn't work.
- `codexRuntime(options)` implements `WorkerRuntime` for one model, one effort and one list of tools. The host gives the program's path, a private folder for checks and `runToken(fence)`, which is asked for the run's token when a turn starts. A session can name fewer `tools` than were checked, and is then offered only those.
- `probe(request)` checks the installed program. The request must name what `pins()` returns: versions, the digest of the program file and its helpers, the digest of the start settings and the tools. The check makes a short turn with a real model and can retry it once. Checks run one after another. A new request takes the earlier pass away at once, and only the newest result counts.
- `start(spec)` gives a handle for one turn. `resume` always refuses with `resume_unsupported`, and `capabilities().resume` is false. A session is started without a record of it, so there is nothing to continue.
- `findCodexReviewer` checks the installed program for a signed-in ChatGPT plan without refreshing its token. It reads the plan limits in the same conversation. An unreadable window alone does not rule out review. It uses the recorded model when supplied. Otherwise it chooses the first visible bundled model by priority that can run closed at medium effort. It calls `probe` for that model with the runner’s tools in a private temporary folder. Only an isolated result permits review. A failed check gives the launcher a fixed reason. The check has its own three minutes and the caller can stop it. Personal rules rule out review. The program’s answer can name the account’s address. It is never read out of the answer.
- `pollQuota(account)` asks the checked program's local server once for the plan's primary and secondary windows. The host supplies the account reference. Only the remaining percentages, limits and UTC resets go into the observation. A missing answer or a timeout gives `unavailable`. A known stop can block the plan even with a balance. An unknown permission cannot show recovery.
- `spec.runDir` must not exist yet, in a folder of this user that others can't write to. It is removed when the turn ends.
- The tool servers are `factory` (`spec.gatewayUrl`) and `sandbox` (`spec.workspaceToolsUrl`). Both addresses must be `127.0.0.1` or `[::1]`, because they get the run token. Both must answer at the start, or the turn ends with `tool_server_unavailable`.
- One tool call may take two hours. The model's script stops waiting after 30 seconds and the model has to go on waiting, which its instructions tell it. A turn that ends while a call is open fails with `call_left_open`: nobody knows what that call did.

## How the program works closed

A model turn skips user settings and rules by switches. The connector also checks for user instructions before the turn. The short questions for the version and model list run in an empty home.

The local server loads user settings. A poll uses a fresh `HOME` and points `CODEX_HOME` at the same program directory as a session. It refuses with `limits_need_user_settings` if that directory is unsafe. The connector sets the built-in provider, the model and account service addresses and an empty notification command on the command line. The server gets no run token, starts no thread and is never asked for credentials. Its logs and databases go into the temporary folder. Codex may maintain its own installation ID in its directory.

On Codex 0.179.0, in a temporary home without a login, `initialize` succeeded and `account/rateLimits/read` required authentication. Neither local test address received a request. The MCP server, notification command, hook, skill and user rules left no marks. A separate read of the test settings showed that `openai_base_url` alone left the account address unchanged. Setting `chatgpt_base_url` overrode it. This check cannot show where an authenticated request goes or what windows it returns. Repeat it on each upgrade with `node --test --test-name-pattern='quota reads' tests/codex.live.ts` from this folder.

The model has one tool, a script runner without files, network, modules or a view of the environment. Beside the language it knows only the program's helpers for its answer. The script reaches the tools of the two servers and nothing else. Its runner is a feature of the program (`code_mode_host`) that must stay on. The program's own tools go by switches, and the patch tool by a private copy of the program's model list in which it is off. The digest of that list is part of the settings digest. A list in an unknown form is refused.

## The run token

The program takes a token for a tool server only from its environment, so it is in the variable `FACTORY_RUN_TOKEN` of the process. It is not in the arguments, a file or the prompt. The check proves that the model's script can't find it. Another process of the same user can read it for as long as the turn runs.

## The check

1. An open start, with the program's own tools on, must find harmless files made for this check. If it misses one, there is no pass. Like every start, it runs without the program's updates, reports, history and staying server. This includes the tool server that later vouches for the closed environment.
2. The closed settings then get the same attempts. A stand-in for the model on this machine forces a call of every tool the open start listed and of tools of other versions: directly, in both forms that a call can have, and from a script. It also tries the readers of what tool servers offer beside tools, the helpers that take an address, and modules. Each answer must be the program's known one. An answer that differs between a file that exists and one that doesn't is an open route. So is a visible bait. A name in the script that isn't on the list of known ones, or another answer, leaves the route undecided. The script also walks through everything it can reach and looks for the run token, after it has found one that was put there for it.
3. Two starts use the installed login. Both must pass under the same deadline.
   - First the local stand-in makes the program run the token search. Only the model provider changes from a session. The script must find the control, miss the run token and report the expected tools and globals. A login header stops the stand-in and prevents a pass. The check keeps only the fact that the header arrived.
   - Then the profile’s model lists the tools and globals. It may have tools that the stand-in never sees. It also reports bait marks. The check looks for hooks and tool servers that ran. A turn that proves nothing, exposes nothing and identifies no cause gets one more try with fresh files and servers.

Only the first two starts use empty homes. No login is found or sent there. Only those starts have the witness server and `--dangerously-bypass-hook-trust`. The switch lets the planted hooks run. The check puts nothing in the user’s home.

On Codex 0.179.0 with an invented login, only the account service received an authorization header. The model stand-in received none. The forced search with the installed login passed ten times in ten trials. These trials cannot show what every login or another version will send. The stand-in can detect a header only after it arrives.

One route can't be shown open: this version never puts a file named in the prompt into it, whatever the settings. The search for its mark is the one that finds the project's rules, which the open start does show.

An exposed route ends the check with a failed verdict. Otherwise a named cause ends it with a fixed code such as `login_refused`, `user_rules_present`, `provider_limit`, `provider_unavailable`, `host_tool_answered` or `unknown_frame_…`. Anything not proven closed is not a pass. A passed check is kept in memory: after a restart, a changed program file or changed settings, a new one is needed.

`user_rules_present` means that the user has an `AGENTS.md` or `AGENTS.override.md` in `.codex`. No setting keeps it out of the model's instructions. It is looked for by name before each turn, and never opened.

## State

`host_session` of `platform-host-program` is the life of one turn. Only a result, no open tool call and exit code 0 together complete it. The program has five seconds to end after its result; an exit that had to be forced is a failure. A stop first interrupts, then kills the whole process group, and is reported as an interruption whatever the exit code.

The output doesn't tell whether a tool outside the two servers ran. A call of a name that the check saw refused is recorded as denied. Any other name, and any line that only a tool of the host makes, ends the turn with `host_tool_answered` and takes the pass back. The optional `onHostTool` callback notifies the host then.

During an open turn, reasoning items yield `working` without their content. With the settings here the program prints none, so nothing shows that the model thinks. The runtime therefore names 30 minutes as its `quietMs`. In 1,245 runs, nearly all at medium or high effort, the longest stretch without a visible event or an open tool was 544 seconds. Measure again before a higher effort becomes usual. Warnings and provider retries give no activity.

## Tokens

The tokens of a turn come from its last line. They are the sum of all calls of the model in that turn, the ones that shorten a long conversation included. Cached input is part of the input.

## Limits of time

The time before a start, with the wait for the token, is one minute. A stop in that time also ends a short question to the program. A process or a private folder that stays is told as `process_left_behind` or `run_folder_left_behind`, also after a stop or when the check's time is over. A turn may take a day, the whole check three minutes, and one short question to the program 20 seconds.

## Left out

- A resume: `resume_unsupported`.
- A missing login and another account kind, such as an API key, are not told apart from a login that is refused: all are `login_refused`. Only the separate check for automatic review asks the program about its login. A session goes only to the address where the plan is served, so that a key that bills per token is refused and not used up.
- A fixed answer shape: `output_schema_unsupported`.
- The reset time in a turn's own limit event. The program tells that only in words without a time zone, so it is null. A separate poll can give the window's reset.
- A line this connector doesn't know: `unknown_frame_<type>_<item type>`, or `unknown_frame` when it has no usable name. Run `pnpm run live-codex` for every new version of the program.
- A swap of the program file by another process of the same user, in the moment between the last comparison of its digest and the start.
- A process that leaves the process group on purpose. The script runner does, but ends by itself with the program.
