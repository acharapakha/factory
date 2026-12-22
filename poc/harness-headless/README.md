# PoC: headless agent CLIs and a shared MCP channel

Throwaway proof of concept (work type PoC). It lives on a `poc/*` branch and never merges to main.

**Question.** Can the factory drive Claude Code, Codex and agy headlessly, and can agents from different CLIs talk through one shared tool?

**Answer.** Yes, on the host:

- All three run non-interactively, with JSON output, a session id, and resume after a kill.
- One stdio MCP server, attached to each CLI with session-scoped config, carried a question from Claude to Codex. Codex answered it, and agy read both.

## Files

- `channel/server.ts`: a stdio MCP server with no dependencies (Node 26, `node:sqlite`). Its tools are `post_message(to, type, body)` and `read_messages(for)`.
- `acp/agy-acp-run.ts`: a minimal ACP client for `agy acp`. It passes the MCP server per session and approves only that server's tools.
- `demo.sh`: runs the three-agent exchange end to end. Set `NODE` (Node 26 or later) and `WORK` (a git directory).

## How each CLI gets the server for one session only

| CLI    | Session-scoped MCP                                                                                                    | Approval in headless mode                                                                         |
| ------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| claude | `--mcp-config '<json>' --strict-mcp-config`                                                                           | `--permission-mode dontAsk --allowedTools mcp__channel__post_message`                             |
| codex  | `-c mcp_servers.channel.command=...` (and `.args`, `.env`)                                                            | `-c mcp_servers.channel.default_tools_approval_mode="approve"`; without it, exec cancels the call |
| agy    | not possible with `agy -p` (`--settings` rejects `mcpServers`); use `agy acp`, where `session/new` takes `mcpServers` | the ACP client answers `session/request_permission`                                               |

Findings, commands and outputs are in the private findings note.
