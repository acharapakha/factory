# Sandbox images

The containers agent CLIs run in, and the container profile they must meet. `images/` is not a pnpm workspace.

| Image            | Adds                                                                                                                          | CLI pin                                                                  | Auto-update off by                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `sandbox-base`   | Node 26 slim, git, the non-root user `sandbox` (uid 10001), no setuid or setgid file, the config rewrite hook `sandbox-entry` | —                                                                        | —                                                                    |
| `sandbox-agy`    | Antigravity CLI                                                                                                               | version and sha512 from the vendor's update manifest (`Dockerfile` args) | `AGY_CLI_DISABLE_AUTO_UPDATE=true`                                   |
| `sandbox-claude` | Claude Code                                                                                                                   | version and integrity in `package-lock.json` (`npm ci`)                  | `DISABLE_AUTOUPDATER=1`                                              |
| `sandbox-codex`  | Codex                                                                                                                         | version and integrity in `package-lock.json` (`npm ci`)                  | `check_for_update_on_startup = false` in the rewritten `config.toml` |

- `sandbox-base/profile.json` is the container profile every image runs with: read-only root, `/tmp` tmpfs, all capabilities dropped, `no-new-privileges`, default seccomp, limits, one internal network per run with an isolated gateway (no host address on it) and no resolver for outside names (Docker's embedded resolver still answers names on that network), the environment allowlist, the mount rule and the rewrite hook.
- `exceptions` in the profile loosen it for one image only, each with its reason; the test pins the list. Only `sandbox-agy` has any (ADR-0015 v2): agy's own terminal sandbox is that image's credential boundary, and it needs one `clone` with exactly the user, mount, PID and UTS namespace flags, `mount` (which still fails in the container's own namespaces, since every capability is dropped), and no masked or read-only system path (the kernel refuses a new `/proc` otherwise; the docker CLI drops the `/sys` masks with them). `unshare`, the network namespace and every other image keep the strict profile.
- `sandbox-agy` ships an `agy` wrapper that fails closed: agy itself logs "Terminal sandbox unavailable" and carries on, so the wrapper always passes `--sandbox`, owns agy's log file, and stops agy when that log reports the sandbox unavailable or when agy's sandbox server is not up within 5 s of agy enabling it. The adapter must not pass `--log-file`; the wrapper refuses it.
- No image contains a credential, a login or a session. The home, the workspace and the CA bundle are mounted per run.
- `sandbox-claude` ships, on the read-only root: an exclusive `/etc/claude-code/managed-mcp.json` (an MCP server an agent plants in `~/.claude.json` or a workspace `.mcp.json` never loads), `managed-settings.json` with every hook off, and a `claude` wrapper that loads no user, project or local settings file, so a planted hook, `apiKeyHelper` or `env` entry never runs. The adapter must not pass `--setting-sources`; the wrapper refuses it.
- `harness/` in each CLI image holds the config files `sandbox-entry` restores in `$HOME` before every process start.

```sh
images/build.sh                         # builds all four as <name>:local; pushes nothing
node --test images/test/sandbox.test.ts # starts each with the profile and checks it from inside, against a host-side observer
```

`sandbox-base/seccomp.json` is Docker's default profile (moby/profiles `seccomp/v0.3.0`, `seccomp/default.json`) plus one marker rule: `remap_file_pages` fails with EOPNOTSUPP. The runtime always loads this file, never a daemon default, and the test checks the marker. To bump it, take the new upstream file and apply the same `jq` edit (drop `remap_file_pages` from the first allow rule, append the marker rule).

Bumping a CLI: edit `package.json`, then `npm install --package-lock-only --ignore-scripts` in that folder (Dependabot does this weekly). For agy, update the version and both sha512 values in its `Dockerfile` from `manifests/linux_amd64.json` and `manifests/linux_arm64.json`.
