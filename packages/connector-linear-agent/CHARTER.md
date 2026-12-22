---
kind: connector
name: linear-agent
purpose: Reads and updates Linear tickets through a short-lived headless agent that already has the owner's Linear integration.
owner: core
implements_port: work-source
imports: [ports/work-source]
external: []
---

# connector-linear-agent (module)

Implements the `work-source` port without a Linear app or key. Each call starts Claude Code (`claude -p`), which makes one Linear tool call with the owner's existing login and ends. `connector-linear` talks to Linear directly behind the same port and can replace this connector by configuration.

## Boundary

- **Owns:** the agent's command line and environment, the check of its event stream, strict decoding of Linear's tool results, the limits to one workspace and its teams, and the confirmation of writes.
- **Does not own:** any login. It never reads, stores or passes a token. The agent finds its own login through the home folder.
- **May import:** its own port and Node's built-in modules.

## Interface

- `linearAgentWorkSource(options)` returns a `WorkSource` with `dispose()`, which kills running agents and waits for them.
  - `organization` is the workspace ID and its name in Linear's web addresses. Every ticket must carry that name in its address. `health()` also checks the ID.
  - `agent` names the Claude Code executable and the plugin that carries the Linear integration: its folder, its name and the name of the server in it. A Linear integration that is not in a plugin is not supported yet.
  - `run` is the test seam for the process. The default uses `execFile` without a shell.

## What the agent can do

- It starts in a new empty folder, with a fixed environment and without settings files, hooks, skills, project instructions or other integrations. Its only built-in tool loads tool descriptions.
- Each process may use exactly one Linear tool. Everything else is denied without a prompt. A write process has one write tool and no read tool. The process that confirms the write has one read tool.
- The task is fixed text and one line of JSON on stdin.
- The connector uses the tool's own result from the event stream, never the model's words. It fails if the agent called another tool, called twice, changed the arguments, or if the result has a wrong, extra, missing or cut field.
- This check runs after the call. A write tool can change any ticket the login can change, so an agent misled by the text it writes could change another ticket. The result is then `ambiguous_uncertain`, never a success.

## Writes

Look, write once, look again in a separate process. If the wanted state is already there, nothing is sent. Anything unclear after the write is `ambiguous_uncertain`, and the write is not repeated. `probe` finds out what happened.

- A new ticket or comment needs a marker, or a lost one could not be found again.
- Texts are compared after removing the differences Linear makes in Markdown: escapes, list signs and empty lines.
- No real write has been made yet. Whether Linear keeps the hidden Markdown marker is unknown. If it does not, creating with it stays ambiguous; the `plain` format uses a visible marker.

## What it cannot give

- **No webhooks.** Polling reads the tickets changed in the window and the comment times of every ticket in the allowed teams, because nothing shows that a comment changes its ticket's time. A ticket deleted while pages are read can push another one out of that poll.
- **No proof of who wrote something.** Everything is `unattributed`, so ticket text stays untrusted. A comment whose change time is after its creation counts as edited.
- **Unknown integrations and limits.** `liveFacts()` reports integrations as `unknown`. `health()` reports no rate limit.
- **A person's login.** Linear shows the factory's changes as the owner's. `health()` reports `service`, because the port has no word for a person.
- **No relation IDs.** The ID is made from the two tickets and the type.

Three cases of the port's conformance suite need these facts and cannot pass: live facts, authorship and polling. The tests name them and the check each stops at.

## Cost

Measured on 2026-12-22 with Claude Code 2.1.356 and the `haiku` model. Each number is for one process:

| Call            | Time | Tokens in (cached) | Tokens out | List price |
| --------------- | ---- | ------------------ | ---------- | ---------- |
| Read one ticket | 5 s  | 29,000 (18,000)    | 620        | $0.003     |
| List 10 tickets | 5 s  | 39,000 (19,000)    | 750        | $0.005     |

A write takes three processes, about 15 s. Its text is also written out by the model, so a long text costs that many more output tokens. A process stops at 60 s, 4 MB of output or $0.25.

## State

None between calls. Running processes are held until they end. If the host is killed, a running agent finishes its one call on its own.
