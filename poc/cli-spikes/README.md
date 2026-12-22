# PoC: CLI spikes for continuation, per-assignment homes and credential isolation

Throwaway proof of concept (work type PoC). It lives on a `poc/*` branch and never merges to main.

**Questions.**

1. After a kill mid-turn, does a natively resumed session re-issue the tool call it was making?
2. Can each CLI run with its own config/state home per assignment, keep the existing login, and resume a session from a copied home?
3. From inside each CLI's sandbox, can the agent read its provider login material?

**Answers (claude 2.1.354, codex 0.179.0, agy 1.6.1, macOS host).**

| | claude | codex | agy |
|---|---|---|---|
| 1. Re-issues the interrupted MCP call on resume | yes | yes | yes |
| 2. Home per assignment with shared login | no: `CLAUDE_CONFIG_DIR` is not logged in | yes: `CODEX_HOME` + symlinked `auth.json` | yes: `agy acp --gemini-dir` |
| 2. Resume from a copied home | session found, blocked by login | yes | yes |
| 3. Login readable from the sandbox | yes (Keychain, both modes) | yes (`auth.json`, both modes) | no under `--sandbox` |

## Files

- `ask/server.ts`: stdio MCP server with one tool, `ask_owner`, that logs every call and blocks while a hold file exists.
- `acp/agy-acp.ts`: minimal ACP client for `agy acp` (new or `session/load`, session MCP server, allow-list permission policy).
- `continuation.sh <cli>`: kill during a held `ask_owner` call, resume, count asks. `SIG=KILL` for a hard kill.
- `home.sh <cli>`: relocated home, copied home, resume from the copy and from the default home.
- `cred-probe.sh`: run by the agent; reports only readable yes/no and byte counts, never content.
- `cred-run.sh <mode>`: runs the probe in `claude-dontask`, `claude-sandbox`, `codex-read-only`, `codex-workspace-write`, `agy-sandbox`, `agy-nosandbox`.

Set `NODE` to Node 26 or later. Findings, commands and outputs are in the private findings note.
