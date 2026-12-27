---
kind: app
name: runner
purpose: Start host-activity runner workers on a single host queue.
imports:
  [
    connector-artifacts-fs,
    connector-container-docker,
    connector-runtime-agy,
    connector-runtime-claude,
    connector-runtime-codex,
    connector-workspace-clone,
    contracts,
    feature-messaging,
    feature-session,
    kernel,
    platform-otel,
    platform-scan,
    platform-temporal,
    ports/test-runner,
  ]
external: []
---

# runner (app)

Purpose: Start host-activity runner workers on a single host queue.

## Boundary

Owns host-runner process startup, the check of its environment, and binding host activities onto `run.<hostId>` per project. It composes the session host with the connectors of this machine. Never imports or configures a database, NATS, the secret store or a Temporal client.

## Interface

`node src/main.ts` reads `FACTORY_HOST_ID`, `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `FACTORY_PROJECTS` (comma-separated, distinct project IDs) and optional `FACTORY_NAMESPACE_MODE` (default `per_project`; `shared` is refused at start). The process stops its workers on `SIGINT` and `SIGTERM`, and stops all of them when one fails.

- **Environment:** the runner starts only when every variable is on its allowlist: the settings above and what a plain login shell sets. Any other name is refused and named, never its value. Start it with a clean environment (`env -i`). A package-manager script adds variables of its own, so there is no `start` script.
- **Activities:** each project has its own session host and registers its activities only in that project's namespace. A host that cannot recover is named and left out. The ready line lists only the projects being served. The runner refuses to start when an activity that the contracts place on a host has no answer.
- **One process per project folder.** A runner takes a lock on `<project>/host` before it recovers the last run, and holds it until its process ends. The system gives it back at any death. If it is held, the runner waits for up to 75 seconds. Then it names the holder and leaves the project out.
- **Clean-up:** `node src/main.ts clean-up [<project ID>...]` removes what a killed runner left of projects that get no runner now. The named projects have one and are skipped. It needs only `FACTORY_HOST_ID`, `FACTORY_DATA_ROOT`, `FACTORY_DOCKER_SOCKET`, `FACTORY_SANDBOX_IMAGE` and, together, `FACTORY_PROXY_ID_FILE` and `FACTORY_PROXY_SETTINGS`. No agent program, account, database or Temporal server.
  - It does what a runner does at its start: container, network and run folders go, then the marker. Journals, Git mirrors, outputs and usage stay, so a later start goes on with the ticket.
  - It takes one project at a time under the same lock and never waits for one. It ends with code 1 if a project takes longer than a minute. The marker stays for the next try.
  - It removes a container only if a marker in this data folder names its run and it carries this host's label. A marker of another host ID stays, and a line names that host. For a container with the label but without a marker, a line gives its name, its age and the command that removes it. Another factory on the same machine can use the same label.
- **Project settings.** For separate hosts, `FACTORY_PROJECT_HOSTS` is a JSON object with exactly the UUIDs in `FACTORY_PROJECTS`. Each entry supplies `profileId`, `model`, `effort`, `extraProfiles` and `allowedHosts` in place of the shared profile and host variables. With several projects, hosts in the shared `FACTORY_ALLOWED_HOSTS` are refused. If every profile of one project fails its check, other projects can still register.
- **Program checks** run at each start, before work is taken. They run one after the other, so the local launcher gives a start two minutes and three more for each check. The host checks each Claude, Codex and Antigravity profile separately and keeps each pass in memory. A failed check rules out only that profile. If no profile passes across the projects or no host recovers, the runner asks about open work in every configured project. It exits with 1 only when all say no. An open ticket or three unanswered attempts for a project give exit code 75, so the factory stays up without the runner. Without a pass, the last line says what the owner can do.
- **Checks for new tickets.** Before probing, the runner sends an empty report for every project. Only connected workers report passes. A withdrawn pass triggers an immediate replacement. The runner retries an unanswered report every five seconds and refreshes confirmed passes every minute in case the API restarted. On shutdown it cancels pending reports and sends one final empty report with a one-second limit.
- **Program updates.** The host compares the installed program and settings with the check and the project's release directly before each launch. A difference refuses the launch and says to start the factory again. The runner does not poll while idle, so a ticket can be admitted before the host detects a self-update.
- If the runner dies, a separate watcher ends each host program's process group, including those started during the check.
- **Live questions:** the runner names the host's project in every request, including when it recovers pending usage. It asks the API whether a run is still the live one, what a lost attempt was told to run, what a push must respect, which messages a turn staged, which runs belong to ended items, and whether a ticket is open. Before a turn it compares the whole execution with the stored one. Without an answer the host doesn't go on. Everything else it reads from the project's file store, where it also puts a change's summary and diff.
- **Observation.** Each project has a separate worker that sends mapped activity to the API at most four times a second and a heartbeat every two seconds in silence. It keeps up to 200 unsent rows and sends final timing separately. A slow or unreachable API loses observations after one second. The turn never waits for them.
- **Tracing.** Tracing is off by default. Set `FACTORY_TELEMETRY=true` at local launch to give the runner `FACTORY_WORKFLOW_BUILD` and `FACTORY_OTLP_TRACES_URL` (the loopback HTTP endpoint of the trace gate). A separate worker sends only turn identities, provider and known model aliases. It uses the pinned scanner and holds the protected values for exact matching. Invalid settings, a failed worker or a full queue disable tracing. Shutdown allows a short flush.
- **Values no output may contain:** the run's token and its digest, the runner's key and every provider account address. A sandbox gets no secret, so there is none to read or to look for. The general scanner looks for the rest.
- When every worker is connected, the process prints `Runner ready for <project IDs> on host <host ID>`. Open work can proceed immediately. The runner reports confirmation separately for each project.

| Setting                                                                    | Meaning                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FACTORY_DATA_ROOT`                                                        | Private folder of all runs. The host's own files are in `<project>/host` in it, the file store in `artifacts`, the repositories in `sources/<project>/<repository>`.                                                                |
| `FACTORY_ACCOUNT_FILE`                                                     | File (mode 0600) with one Claude address or one `provider: address` line per provider. The owner fills it in.                                                                                                                       |
| `FACTORY_RUNNER_URL`, `FACTORY_RUNNER_KEY_FILE`                            | Where the API answers, and the file (mode 0600) with the key for it.                                                                                                                                                                |
| `FACTORY_MCP_URL`                                                          | The factory's tools for the agents.                                                                                                                                                                                                 |
| `FACTORY_CLAUDE_MODEL`, `FACTORY_CLAUDE_EFFORT`, `FACTORY_PROFILE_ID`      | The primary profile. The program is `claude` in `PATH`. `FACTORY_CLAUDE_PROGRAM` names another only together with `FACTORY_TEST_STAND_INS=allowed`, which is for tests.                                                             |
| `FACTORY_PROFILES`                                                         | Optional JSON map of additional profiles by ID, including the generated reviewer. Each entry has provider (claude, codex or agy), model, effort and modelClass. The primary ID is reserved.                                         |
| `FACTORY_CODEX_PROGRAM`                                                    | Absolute program path from project setup, required for Codex profiles. Each configured provider needs an account address.                                                                                                           |
| `FACTORY_AGY_PROGRAM`                                                      | The same for `agy` profiles, which run Antigravity.                                                                                                                                                                                 |
| `FACTORY_SANDBOX_IMAGE`, `FACTORY_DOCKER_SOCKET`                           | The image by digest, and the engine. Containers carry the name `factory-<host ID>`, so a restarted runner finds those of the one before.                                                                                            |
| `FACTORY_SCANNER`                                                          | The pinned scanner.                                                                                                                                                                                                                 |
| `FACTORY_ALLOWED_HOSTS`, `FACTORY_PROXY_ID_FILE`, `FACTORY_PROXY_SETTINGS` | The hosts a sandbox may reach, and the proxy that lets it. Without hosts a sandbox reaches nothing. The other two belong together and count without hosts, too: a run that a crash left behind may still be connected to the proxy. |

The host can bind one local repository and a pinned sandbox image to `openTestRunner`. It runs a single Node test in a fresh read-only clone with no outgoing access and a 16 MiB temporary home. The caller supplies the protected values for scanning and keeps the reports. The unreleased bug route calls it through the session host. Run `node --test scripts/runner-reproduction.live.ts` with the local sandbox image.

- A report comes from untrusted code that can fabricate a pass or failure. Red may let the writer begin. Neither report replaces review of the whole diff or approval.
- Only the test is sealed. A changed helper can change the expected value. Green lists every other changed path below the nearest package.json on the base, or in the repository if there is none. A helper outside that package can still affect the test. The host scans these untrusted paths and withholds unsafe text. A list too large to read in full (64 KiB) stops the run.
- A reproduction has no session. Before cloning, the host records each run ID under `host/reproductions-<host ID>`. On startup it uses the same Docker instance and these IDs to remove leftover sandboxes, networks and clones. A failed cleanup leaves its marker for the next start.

`scripts/runner-session.live.ts` runs one turn on real containers.

- **Limits:** nothing records masked paths, contract tests, amended tests or exploratory branches yet, so the check of a push gets empty lists for them. The protected paths are always checked.
- **Limit:** activities get no Temporal client, which guards against mistakes and is no security boundary. The runner's process holds a connection to Temporal. A Temporal server without authorization, such as the local one, lets any process that reaches it use every namespace. Only authorization at the server can close that.

## State

The session host's files include `outputs` (clean transcripts) and `usage` (tokens per turn). The host reports the reason for withholding output and discards the bytes. When a runtime stream ends, the runner sends the API the measured token counts, including cache writes when known, with the run's ID and the numbers of the attempt and turn. The activity waits for the bounded request after sealing and cleanup. An unavailable store leaves the checkpoint for retry. The runner reports failed sends, and a later start can recover pending checkpoints. Only this user can read them. At its start and then every hour the runner removes the Git mirrors of ended items. A stopping item keeps its mirrors. **Limit:** nothing removes the journals or `outputs` yet.
