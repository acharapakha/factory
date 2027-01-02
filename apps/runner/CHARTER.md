---
kind: app
name: runner
purpose: Start host-activity runner workers on a single host queue.
imports:
  [
    connector-artifacts-fs,
    connector-container-docker,
    connector-machine-seatbelt,
    connector-providers,
    connector-runtime-agy,
    connector-runtime-claude,
    connector-runtime-codex,
    connector-workspace-clone,
    contracts,
    feature-messaging,
    feature-projects,
    feature-session,
    kernel,
    platform-otel,
    platform-scan,
    platform-skills,
    platform-temporal,
    ports/test-runner,
    ports/worker-runtime,
  ]
external:
  - { name: yaml, verdict: direct, reason: "Read the owner's project network policy without loading the setup service" }
---

# runner (app)

Purpose: Start host-activity runner workers on a single host queue.

## Boundary

Owns host-runner process startup, the check of its environment, and binding host activities onto `run.<hostId>` per project. It composes the session host with the connectors of this machine. Never imports or configures a database, NATS, the secret store or a Temporal client.

## Interface

`node src/main.ts` reads `FACTORY_HOST_ID`, `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated, distinct project IDs) and optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start). The process stops its workers on `SIGINT` and `SIGTERM`, and stops all of them when one fails.

- **Environment:** the runner starts only when every variable is on its allowlist: the settings above and what a plain login shell sets. Any other name is refused and named, never its value. Start it with a clean environment (`env -i`). A package-manager script adds variables of its own, so there is no `start` script.
- **Activities:** each project has its own session host and registers its activities only in that project's namespace. A host that cannot recover is named and left out. The ready line lists only the projects being served. The runner refuses to start when an activity that the contracts place on a host has no answer.
- **Project settings.** For separate hosts, `FACTORY_PROJECT_HOSTS` is a JSON object with exactly the UUIDs in `FACTORY_PROJECTS`. Each entry supplies `profiles` and `allowedHosts` in place of the shared profile and host variables. It refuses `FACTORY_HELPERS`, which counts for one project. With several projects, hosts in the shared `FACTORY_ALLOWED_HOSTS` are refused. If one project has no available profile, other projects can still register.
- **Project environment.** The runner reads `FACTORY_ENVIRONMENT` for one project or `environment` in each project host.
  It uses the projects host entry for validation and proposals.
  Before admission it builds from the fetched target and keeps a private image pin by item for every session and reproduction.
  For a failed build it checks the step, last lines and any advice about unlisted hosts before logging or keeping them for the ticket.
  For a saved project environment, the runner checks the target commit fetched by the worker.
  A new ticket can share that check for the same commit, and a failed commit blocks admission without changing existing pins.
  With `environment.tools` and no matching approval, the runner asks a host model without tools, builds the proposed instructions and requires approval before admitting new tickets.
  The build uses `command -v` for names supplied by the model and for project commands, including absolute paths but skipping checkout-relative paths.
  The proposal lists the programs found and asks the owner to read the lines before approving because the lookup checks neither versions nor completeness.
  Each of up to three attempts uses the same isolated build network and scans model inputs and outputs.
  The private project file `host/setup.dockerfile` holds the successful proposal until approval, replacement or removal.
  See [setup from a description](../../packages/features/projects/setup.md).
  See [the admission paths](../../packages/features/session/environment.md).
- **Machine commands.** `environment.run: machine` in the project file is where a project begins.
  Before each ticket starts, the runner asks the API for the owner's confirmed choice that counts for it, which holds over the file without a restart.
  A ticket that can't work on this computer as chosen is refused with `machine_unavailable`, and the log says why.
  A sandbox project can move only if the runner got `FACTORY_HOME` and `FACTORY_PROXY_PORT_FILE`, which the launcher gives to every project on a Mac.
  Each start says what such commands can read, that they have no logins and what their servers and tests can reach.
  For a machine host the runner checks Seatbelt and process cleanup, then reads the local proxy port from the absolute path in `FACTORY_PROXY_PORT_FILE`.
  It passes the session host a machine sandbox with a filtered tool search path and a private folder under each attempt's scratch folder.
  Beside the system folders of the connector, commands read only Homebrew under `/opt/homebrew` and `/usr/local` without its `etc` and `var`, and what `environment.readable` names.
  Homebrew's parts are a fixed list and a part that is a link stays closed.
  No named path may hold Homebrew's `etc` or `var`.
  A named path is refused, for the file's at start and for a confirmed choice at the next ticket, when it is missing, holds the home folder, or overlaps the factory's folders or the user's `.ssh`, `.claude`, `.codex`, `.gemini` or `.factory`.
  `environment.readable` comes from the project file, which only the owner writes, or from the choice that the owner confirmed.
  A folder of the file that is gone is reported at the start and stops only the tickets that work on this computer by the file's word.
  Any other change through the factory keeps it and can't alter it.
  A ticket of such a project gets no pinned image: the start is answered without one, and one from before is not used.
  The build and test commands also go to the session host, which runs them on a finished change, for a container too.
  Until they have passed the secret check, every launch is refused with `project_commands_unchecked`.
  A confirmed choice for this computer brings its own commands, which take the place of the file's.
  The commands reach its writers and reviewers as they do in a container, after the same secret check.
  The factory's whole folder is closed to commands wherever it lies, and the start is refused if it lies in a folder that every command reads.
  A path that holds logins in the user's home, and every hidden file directly in it, is refused until the owner decides about logins.
  A link to the real Git stands before Apple's stub on the command `PATH`, so Git's answers carry none of the stub's warnings.
  The command `PATH` keeps the readable entries of the runner's `PATH`.
  For each program in another entry a stand-in at the end of `PATH` fails with a sentence that says what to name.
  A recovery reader requires the parked workspace itself to be a directory and refuses a symbolic link in its place.
  Test reproduction runs there too: the checkout is read-only, the run writes only its temporary folder and has no way out.
  Each kind of run has its own switch for the ports of test servers, on for test reproduction and off for writers, reviews, research and recovery readers.
  A run with the switch says at its start that programs listening on a port from 49152 up can be reached.
  One command before the test measures the start-up of the sandbox, which is added to the test's time limit, and names the node that both runs must share.
  The launcher refuses a machine project when a port of the factory, set or published by a running stack, is that high or not fixed.
  The writer and each recovery reader have separate process markers so a restarted runner can end them before removing their files.
- **Live network policy.** For a single local project, `FACTORY_PROJECT_FILE` points to the owner file.
  A new sandbox reads its `internet` mode and `allowedHosts`, or uses the legacy environment fallback if `allowedHosts` is absent.
  It reads the optional `npmRegistry` grant for container runs and builds from the same owner file.
  It publishes only the registry settings and the credential reference to the proxy.
  An unreadable policy fails sandbox preparation with a fixed message.
  Each existing sandbox keeps its own grants.
- **Skills.** A session gets the files of its skills from `platform-skills`, by name and pinned digest.
  The runner looks among the shipped ones first and then in `skills/` of the user's own folder.
  So a shipped name that is taken there later doesn't stop a run that has begun.
  An unknown skill, or an own one whose files changed since the assembly, fails the preparation with `skill_unreadable`.
  The log doesn't name the skill.
- **Agent places.** The launcher passes the installed number of places in `FACTORY_AGENT_PLACES`. Each project host in the process gets that many sessions. The default is two. An invalid count stops startup before readiness.
- **Available profiles.** At startup the runner reads each installed program. An unreadable program rules out that profile. So does Antigravity while its user has hooks or tool servers. If no profile is available across the projects or no host recovers, the runner asks about open work in every configured project. It exits with 1 only when all say no. An open ticket or three unanswered attempts for a project give exit code 75, so the factory stays up without the runner. The last line says what the owner can do.
- **Own providers.** At startup the runner loads accepted worker-runtime connectors from `FACTORY_OWN_ROOT` and reports why any are refused.
  It looks for their models and opens a profile with the connector whose ID the profile names.
  An own provider whose installed program offers no models is left out with its reason.
  The runner supplies only the named provider's program and the inputs for that profile.
- **New tickets.** Before reading programs, the runner sends an empty report for every project. Only connected workers report available profiles. Withdrawing a profile triggers an immediate replacement. The runner retries an unanswered report every five seconds and refreshes confirmed reports every minute in case the API restarted. On shutdown it cancels pending reports and sends one final empty report with a one-second limit.
- **Program updates.** Before launch the host checks the CLI, model, effort and current isolation evidence.
  If the adapter version matches the release, its configuration digest must match too.
  With a different shipped adapter version, the host uses the freshly checked configuration for the same model and effort.
  The runner does not poll while idle, so a ticket can be admitted before the host detects a CLI self-update.
- **Round design.** The host sends scanned scope decisions and split follow-ups to the API through the runner's private loopback connection.
  The host checks whether a split is confirmed before starting a writer or reviewer.
- **Short questions.** The session host draws one provider from the project's checked profiles with a configured program and short-question support.
  A failure can be retried once within the same deadline, with a different checked provider when one is available.
  Unconfirmed cleanup ends the question immediately.
- If the runner dies, a separate watcher ends each host program's process group, including those that only answer a question.
- **Live questions:** the runner names the host's project in every request, including when it recovers pending usage. It asks the API whether a run is still the live one, what a lost attempt was told to run, what a push must respect, which messages a turn staged, which runs belong to ended items, and whether a ticket is open. Before a turn it compares the whole execution with the stored one. Without an answer the host doesn't go on. Everything else it reads from the project's file store, where it also puts a change's summary and diff.
- **Agent inventory.** The session host periodically publishes its child handles, recent activity and managed container IDs in the project's private host directory.
  The runner applies comparison orders only to that inventory's runner instance.
  A live turn enters ordinary loss recovery, and a closed workflow's host cleanup uses the same workspace preservation as teardown.
- **Observation.** Each project has a separate worker that sends mapped activity to the API at most four times a second and a heartbeat every two seconds in silence. Only after the host checks the full text so far with both scanners does the worker receive a separate live message for the owner. It keeps up to 200 unsent rows and sends final timing separately. A slow or unreachable API loses observations after one second. The turn never waits for them.
- The observer also receives the latest workspace command and output lines after both host scans.
  It sends these replaceable snapshots on the private output channel.
  The runner keeps no command history.
- **Tracing.** Tracing is off by default. Set `FACTORY_TELEMETRY=true` at local launch to give the runner `FACTORY_WORKFLOW_BUILD` and `FACTORY_OTLP_TRACES_URL` (the loopback HTTP endpoint of the trace gate). A separate worker sends only turn identities, provider and known model aliases. It uses the pinned scanner and holds the protected values for exact matching. Invalid settings, a failed worker or a full queue disable tracing. Shutdown allows a short flush.
- **Values no output may contain:** the run's token and its digest, the runner's key and every known provider account address. A sandbox gets no secret, so there is none to read or to look for. The general scanner looks for the rest.
- When every worker is connected, the process prints `Runner ready for <project IDs> on host <host ID>`. Open work can proceed immediately. The runner reports confirmation separately for each project.

| Setting                                                                    | Meaning                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FACTORY_DATA_ROOT`                                                        | Private folder of all runs. The host's own files are in `<project>/host` in it, the file store in `artifacts`, the repositories in `sources/<project>/<repository>`.                                                                |
| `FACTORY_ACCOUNT_FILE`                                                     | Place of the known account addresses, one `provider: address` line each. The file may be missing.                                                                                                                                   |
| `FACTORY_RUNNER_URL`, `FACTORY_RUNNER_KEY_FILE`                            | Where the API answers, and the file (mode 0600) with the key for it.                                                                                                                                                                |
| `FACTORY_MCP_URL`                                                          | The factory's tools for the agents.                                                                                                                                                                                                 |
| `FACTORY_CLAUDE_PROGRAM`                                                   | The program of Claude profiles is `claude` in `PATH`. This names another only together with `FACTORY_TEST_STAND_INS=allowed`, which is for tests.                                                                                   |
| `FACTORY_PROFILES`                                                         | JSON map of all profiles by ID, including the generated reviewer. Each entry has provider (claude, codex or agy), model, effort and modelClass.                                                                                     |
| `FACTORY_CODEX_PROGRAM`                                                    | Absolute program path from project setup, required for Codex profiles.                                                                                                                                                              |
| `FACTORY_AGY_PROGRAM`                                                      | The same for `agy` profiles, which run Antigravity.                                                                                                                                                                                 |
| `FACTORY_SANDBOX_IMAGE`, `FACTORY_DOCKER_SOCKET`                           | The image by digest, and the engine. Containers carry the name `factory-<host ID>`, so a restarted runner finds those of the one before.                                                                                            |
| `FACTORY_HELPERS`                                                          | Optional. `on` serves the `delegate` tool. The launcher sets it from `helpers` in the project file.                                                                                                                                 |
| `FACTORY_OWN_ROOT`                                                         | Optional. The user's own folder, where the own skills of a run are read. The launcher sets it to `own` in its home.                                                                                                                 |
| `FACTORY_SCANNER`                                                          | The pinned scanner.                                                                                                                                                                                                                 |
| `FACTORY_ALLOWED_HOSTS`, `FACTORY_PROXY_ID_FILE`, `FACTORY_PROXY_SETTINGS` | The hosts a sandbox may reach, and the proxy that lets it. Without hosts a sandbox reaches nothing. The other two belong together and count without hosts, too: a run that a crash left behind may still be connected to the proxy. |

The host can bind one local repository and a pinned sandbox image to `openTestRunner`.
It runs a single Node test in a fresh read-only clone with no outgoing access and a 16 MiB temporary home.
The caller supplies the protected values for scanning and keeps the reports.
The unreleased bug route calls it through the session host.
Run `pnpm exec bun test ./scripts/runner-reproduction.test.ts` to check reproduction cleanup with stand-ins.

- A report comes from untrusted code that can fabricate a pass or failure. Red may let the writer begin. Neither report replaces review of the whole diff or approval.
- Only the test is sealed. A changed helper can change the expected value. Green lists every other changed path below the nearest package.json on the base, or in the repository if there is none. A helper outside that package can still affect the test. The host scans these untrusted paths and withholds unsafe text. A list too large to read in full (64 KiB) stops the run.
- A reproduction has no session. Before cloning, the host records each run ID under `host/reproductions-<host ID>`. On startup it uses the same Docker instance and these IDs to remove leftover sandboxes, networks and clones. A failed cleanup leaves its marker for the next start.

`scripts/runner-session.test.ts` exercises runner turns with stand-ins for the host programs.

- **Limits:** nothing records masked paths, contract tests, amended tests or exploratory branches yet, so the check of a push gets empty lists for them. The protected paths are always checked.
- **Limit:** activities get no Temporal client, which guards against mistakes and is no security boundary. The runner's process holds a connection to Temporal. A Temporal server without authorization, such as the local one, lets any process that reaches it use every namespace. Only authorization at the server can close that.

## State

The session host's files include `outputs` (clean transcripts) and `usage` (tokens per turn). The host reports the reason for withholding output and discards the bytes. When a runtime stream ends, the runner sends the API the measured token counts, including cache writes when known, with the run's ID and the numbers of the attempt and turn. The activity waits for the bounded request after sealing and cleanup. An unavailable store leaves the checkpoint for retry. The runner reports failed sends, and a later start can recover pending checkpoints. Only this user can read them. At its start and then every hour the runner removes the Git mirrors of ended items. A stopping item keeps its mirrors. **Limit:** nothing removes the journals or `outputs` yet.
