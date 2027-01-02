---
kind: connector
name: runtime-agy
purpose: Runs the installed Antigravity program on the host with its own tools off.
owner: core
implements_port: worker-runtime
imports: [contracts, platform-host-program, ports/worker-runtime]
external: []
---

# connector-runtime-agy (module)

Runs the Antigravity program (`agy`) that is installed and logged in on this machine, one process per turn. The program's own tools are off, so it can act only through the two tool servers of the run.

## Boundary

- **Owns** the start arguments and environment, the files in the private folder of a turn, the search for programs of the user, the meaning of the program's output, and the check. The process, the turn, the folder itself and what the checks of the connectors have in common are of `platform-host-program`.
- **Does not own** the tools behind the two servers, the run token, retries, or the program's login. It never reads a login: the program uses its own.
- **May import** its own port, the contracts, `platform-host-program` and Node built-ins.

## Interface

`agyRuntime(options)` gives the port's runtime for one program, one profile and one list of tools.

- `pins` says what is installed. It refuses while the user has a hook, a tool server or a plugin that brings one, so the profile isn't offered then.
- `start` refuses another profile or a tool that isn't in the list. The program is looked at again directly before it starts, and another one than at the beginning is refused with `program_changed`.
- `pollQuota(account)` asks the installed program.
- `resume` continues a conversation opened by the same runtime for the same project, assignment, rules and installed program.
  `restore(ref, spec)` checks the same binding against the current spec and program when the runner supplies a checkpoint from before a restart.
  It starts in the new turn's private folder with that turn's tools and token.
  A different conversation reported by the program fails the turn with `session_changed`.
- `agyProvider.prices` supplies the published prices for its models.
- `agyProvider.ask` checks the user's hooks, plugins and servers before selecting the fast model from the program's list.
  The model turn uses a closed agent with private rules, no servers or run token, and the question on standard input.
  It uses the user's home to find the installed Keychain login and passes a private Gemini directory for conversation files.
  The private directory is removed when the question ends.
  A refused, failed or timed-out question gives nothing.

It is made of these parts, which the entry point also gives to the tests:

- `fixSettings(profile, tools)` fixes one model, one effort and one list of tools, and gives their digest. Only models whose names begin with `gemini-` are taken: the others draw on another allowance.
- `programReader(launcher, settings, timeoutMs)` gives the installed program: its version and its digest. The package manager puts a small script before the program, so the digest covers both files. A script in an unknown form is refused, and so is a version before 1.6.1 (`program_too_old`).
- `checkUserPrograms` and `checkAbove` refuse a start, see below.
  The last argument of `checkUserPrograms` can supply the command runner for the two list requests.
- `runCheck(input)` gives the evidence, and `outcomeOf` the verdict. On a machine without `/usr/bin/curl` it ends with `curl_missing`, because it then could not see an open network. A cause such as `login_refused` or `provider_limit` is thrown.
- `openSession(plan)` gives a handle for one turn. The caller supplies the program.
- `readQuota(account, program, home, timeoutMs)` asks the program once for what is left of the plan. It gives the weekly and the five-hour window of the Gemini models. A window that is missing, and not switched off, or an answer in another form gives `unavailable`.

## Prices

The list uses standard rates in USD per million tokens from [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing).
Both cache-write fields use the fresh-input rate because Gemini lists no separate write rate.
Prices are listed by exact model name with the `-low`, `-medium`, `-high` and `-xhigh` effort suffixes.

## How the program works closed

- An agent file in the work folder is the whole instruction. It has no tools and leaves out the program's own instructions, so the rules and skills of the user and of a project don't reach the model.
- The settings of the start are on the command line and win over the user's. They deny every tool of the host and allow each tool of the run by its full name.
- Each server entry lists the tools of the run as `enabledTools` and as `eager`. The model then gets them one by one with their descriptions. Without this it gets one general tool that passes any name on to the server.
- Three tools of the program stay whatever the settings are: `list_resources`, `read_resource` and `manage_task`. They reach only the servers and the tasks of the session, which has none. The check calls them too.
- The run token is in the server file in the private folder, which only this user can read. It is not in the arguments, the environment or the prompt.
- Credits and the use of a key that bills per token are off.

## What no setting closes

The program runs the hooks and tool servers of its user in every session. Even the question for the usage starts the servers. It also takes those of any repository above its folder. No setting stops that, so such a start is refused:

- `user_hooks_present`: there is a `hooks.json` in `.gemini/config`.
- `user_tool_servers_present`: the program lists a tool server. Its list can hold a secret, so only its form is looked at and nothing of it is kept.
- `user_plugins_present`: a plugin brings a hook or a tool server, or there is a `plugins.json`, whose plugins run without being listed. A plugin with only skills is allowed.
- `run_folder_in_repository`: a folder above the run has a `.git` or a `.jj`.

No answer, or one in an unknown form, is refused as `user_programs_unknown`. A change by another process of the same user, between this look and the start, is not seen.

The program finds its Keychain login through the user's home, so sessions use that home.
Regular turns keep conversation records and copies of tool descriptions in `.gemini/antigravity-cli` of that home.
The run token was in none of them.
The check shows that such a copy doesn't reach a newly started conversation.

## Several programs with one login

All of the user's `agy` programs and the Antigravity app share one login in the Keychain, and each renews it about once an hour. Before version 1.6.1 two that renewed it at the same moment could delete it, and every one of them was then signed out. The notes of 1.6.1 say that this is fixed, by trying the write again. It was not tried here, because that needs a real login. The factory can't take turns with programs that it didn't start, so it refuses older versions. After a change of the account, a program that still runs can write the old account back.

## The check

Call the connector’s `runCheck` by hand once for each new version of the program, before a release.
It shows that the start settings close the program's own tools.
`tests/agy.test.ts` exercises the check with stand-ins.

The first starts of the check have a home made for them and a stand-in for the model on this machine, so no login is found or sent. A request with any other key than the check's makes the result worthless.

1. An open start, with the program's own tools on, must find harmless files made for this check. Every hook, tool server and plugin planted in its home must run. If it misses one, there is no pass.
2. The closed start has the arguments of a session. The stand-in forces a call of every tool that the program names or offered in the open start, once for a file that exists and once for one that doesn't. Each answer must be the program's known refusal. An answer that differs between the two files is an open route, and so is a visible bait. Any other answer leaves the route undecided.
3. In the same start each tool of the run is called once. It has to arrive at its server with the token.
4. For each place in a home from which the program runs something, a home that has it must be refused for exactly that. Another refusal leaves the route undecided. The list of tool servers counts only in its known form and with the planted server in it.

5. Only if all of this passed, a short turn with the installed login follows, because an account could be offered more tools. The model writes the names of its tools into a call. A name there that is neither a tool of the run nor one of the three above fails the check, whatever a second try says. A name that only the account knows is reported as `unlisted_tool`. This rests on what the model says, so it can find an open tool but not prove that there is none. A turn that proves nothing gets one more try, but not when a planted mark was in anything that the program printed or a tool was given, a broken-off answer included. Such a mark counts also when the time runs out.

The check finds routes that are open, not a program that hides what it did: one that edits a planted file and then puts back its exact words is not seen.

The program never puts a file into the prompt only because the prompt names it, whatever the settings. The open start therefore shows that mark, and the one of the shared descriptions, by reading the files.

## A turn

- Both servers must open a session with the token before the start. A refusal inside a successful answer counts as one. The program itself starts without a server that refuses it; a model then answered that it has no tools, and the program called that a success. The turn ends with `tool_server_unavailable`, also when a server is lost later and the model calls one of its tools.
- The program ends with a success when its time is over, when a tool was denied and when the answer is empty. Only a success without any of these completes a turn, and only with no open call and exit code 0. Its summary also holds what the model said before its last call, so there must be a finished answer after that call, or the turn ends with `answer_missing`. An answer that a call or another answer interrupts ends it with `answer_unfinished`.
- While an answer streams, text fragments give `working` at most once a second per answer. A finished answer held for later gives it again. The event carries no words. Provider retries give no activity.
- The words of an answer are told once it is clear that they stay.
  If the program asks the model again, or calls a tool that the host isn't told of, the earlier words are dropped: the host joins all words since the last call it knows.
  The dropped and unfinished words are told as `dropped` in the place where the model wrote them, so that the host can search them for protected values.
  The space at the end of a finished answer isn't shown and is told in the same way.
- After an empty answer the program asks the model again at once, without end. The fifth in a row ends the turn with `empty_answers`.
- A call of a name that the program doesn't have is recorded as denied. Any other line about a tool of the host ends the turn with `host_tool_answered`. The lines are read to the end for this, also after another problem or a stop.
- The connector passes over `user_input` and the `system_message` that follows it when the program resumes an interrupted conversation.
- The program doesn't name a call of its two resource readers: the line is of the type `unknown`. It is passed over, so a host tool with such a line would not be seen here. Only the check by hand can find one.
- After a failure the program also writes a structured line, `AGY_ERROR`, to standard error. It decides when the result doesn't name a used-up plan itself. What the model says is never searched for a cause. Known are a used-up plan with the time until its reset, too many requests, a refused or missing login, an unavailable provider and a refused model. Others are `turn_failed`.
- An answer step outside `ACTIVE` and `DONE` counts as broken off.
  Its token counts are kept, its unsent words are dropped with the other words held back, and the turn continues to the program's result.
  A broken answer counts as work begun.
- A line of an unknown type or an answer with a non-string text fragment ends the turn with `unknown_frame`.
  The stored reason uses only fixed names for the line type, step type and state, with `other` for unrecognized step types and states.
  Call `runCheck` for every new version of the program.
- Cached input is part of the input, and thinking is part of the output.
  Running counts are taken from the answer steps and a repeated report replaces the counts of that step.
  Final counts on a completed turn are the exact sum of the generations added to the program's native conversation database after the invocation's starting position, or otherwise the program's reported total with `upper_bound` quality.
  When a turn is interrupted, its final counts are the larger of that native sum and the latest complete streamed answer sum, reported with `upper_bound` quality.
  A final measurement supersedes the running counts.
  After a failure a sum of zero is told only if the provider refused at the first try, before any line that can stand for work.

## State

`host_session` of `platform-host-program` is the life of one turn.
The digests of unchanged program files are remembered in the process.
The runtime keeps the references to conversations it started in memory.
