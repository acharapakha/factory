# PoC: how a session's MCP server and skills reach each CLI (ACH-133)

Throwaway. It checks, inside the sandbox images and without any login, how Claude Code 2.1.354,
Codex 0.179.0 and agy 1.6.1 reach a Streamable HTTP MCP server, where they find skills on a
read-only mount, and what keeps skills planted in the repository out, on a fresh start and on a
native resume.

No CLI is logged in. Each one talks to a stub through its documented base-URL setting, with fake
keys. The stub is the MCP server, the model endpoint and the forward proxy, and it logs each
request; what a CLI loaded is read from the model requests it sent. The Docker network is internal.

| File | What it is |
|---|---|
| `stub/` | The stub server and its image; `stub/up.sh` starts it, `stub/up.sh down` removes it |
| `lib.ts` | Starts a container with the sandbox profile, plants the skills, reads the stub's log |
| `claude.ts`, `codex.ts`, `agy.ts` | The cases per CLI; `node <file> [case]` prints one JSON line per run |

It needs the images `ach133-base`, `ach133-claude`, `ach133-codex` and `ach133-agy`, tag `poc`, built
from `images/`. The agy image and its profile exceptions are on the branch `feat/sandbox-agy-profile`:
point `SANDBOX_IMAGES` at that branch's `images/`.

Two things differ from the agy image, both by mount: the settings file selects agy's Gemini API key
mode, and the wrapper passes the two environment names that mode needs. In every agy case but
`guard-git`, git is also made unrunnable, because the image's guard stops agy when it runs git
outside its sandbox on the first turn of a new session.

## Results

| | Claude Code | Codex | agy (ACP) |
|---|---|---|---|
| HTTP MCP with a Bearer header | yes, no bridge | yes, no bridge | yes, no bridge |
| Skills from a read-only mount | `/etc/claude-code/.claude/skills`; not `$HOME` under `--setting-sources ""` | `$HOME/.agents/skills` or `/etc/codex/skills` | an absolute path in a custom agent's `skills`, or `~/.gemini/antigravity-cli/skills` |
| Keeps planted skills out | `--setting-sources ""` | an empty read-only tmpfs over the workspace's `.agents/skills` | an empty tmpfs over each customization folder, plus `--agent` with `inheritScopes: none` |

- A mask hides tracked files too: `git status` in the container then lists them as deleted.
- agy has no flag for web tools. A custom agent's `tools` list without `search_web` removes the tool;
  a `search_web(*)` deny rule does not.
- A custom agent in the repository with the same name replaces the one in the home, so the mask is
  needed as well.
