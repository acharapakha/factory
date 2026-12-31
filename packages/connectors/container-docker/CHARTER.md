---
kind: connector
name: container-docker
purpose: Builds sandbox images and creates, runs, inspects, stops and removes sandboxes and resource containers through the local Docker Engine API.
owner: core
implements_port: container-runtime
imports: [ports/container-runtime]
external: []
---

# connector-container-docker (module)

Runs sandboxes and resource containers on a local Docker Engine behind the container-runtime port.

## Boundary

The connector owns socket selection, daemon health probes, response mapping, exec framing and output scanning.
It owns the Docker form of every request, its read-back, ownership labels, readiness and confirmed termination.
It imports its own port and Node built-ins. The host supplies trusted configuration and the scanner, prepares the private directories that are mounted, and decides which managed objects are orphans.
The host also removes those directories; the connector never does. On Linux the agent can make a folder with mode 0700, which the runner's inherited access does not open. The host must empty a sandbox's directories as the sandbox user (uid 10001) before it removes them as itself.

## Interface

- `findDevcontainer(repository)` offers a conventional devcontainer path without selecting it.
- `buildEnvironment(input, docker?)` builds an immutable export through the classic Docker CLI and caches a checked local repository digest in a host-owned folder outside the export.
  The host supplies a pinned factory base, a dedicated isolated network with only its proxy, short-lived proxy settings and optionally a local socket URL and executable search path.
  Build output is untrusted project text.
  A failed Docker build retains the last classic step heading even when it precedes the last twenty lines.
  The host must retire the build token after use because project code can read it.
  See [the build lifecycle](environment.md).

- Every sandbox gets these mounts, derived from its scope below `<dataRoot>/projects/<projectId>/runs/<runId>`:
  - `workspace` at `/workspace`, read-only for `read_only_clone`, absent for `none`;
  - `home/<assignmentId>` at `/home/sandbox`, a new and empty folder for each run, replaced by a 16 MiB tmpfs with `temporaryHome: true`;
  - `skills` at `/etc/factory/skills`, read-only, when the specification lists skills. Each skill must match its digest and hold no writable file or link, before the create, before the start and after it. Anything else is refused with the rule `skills`.
- PID 1 collects every process that lost its parent, so ended commands don't fill the process limit.
- `runReproduction` runs one Node test with a fixed command in a new read-only sandbox on its own isolated network. The host checks the file and supplies a scanner. The assertion and outcome are a report by untrusted code. A red report may let the writer begin. Neither report replaces review of the whole diff or approval. The connector refuses excess output, uncertain memory kills and incomplete results. It reports failed cleanup separately.
- `runTest` runs the same command and reads the same report through the `exec` of a sandbox that the caller made and removes.
- `reproductionReporter(events, setExitCode?)` consumes Node test events and yields the sandbox report.
  The optional callback receives a refused reporter exit code.
- `dockerRuntime(options)` returns the port's `ContainerRuntime`, or an error if the sandbox profile or an option is invalid.
  The optional `sleep(ms)` clock controls readiness retries and the second check for a memory kill.
  - `proxyContainerId` names the only container outside this connector that may join a sandbox network.
  - `LogOptions.since` is in Unix seconds.
  - A read may take 10 seconds. Creating, starting, connecting, killing and removing may take 60, because a busy machine can be that slow and a failed preparation ends a run. `timeoutMs` replaces both. A new sandbox has 30 seconds to become ready.
  - `reconcileContainer` compares a container with the request this instance last sent. After a restart it answers `conflict` until the caller repeats its create.
  - `logs` returns a resource's own output unscanned, since the port gives it no scanner.
- `dockerProfile(options)` turns a checked specification into Docker request bodies. It creates nothing.
- `dockerEngine(options).health()` checks the engine version and live bridge isolation. It reports whether the daemon enforces AppArmor and seccomp.
- `dockerEngine(options).execStream` starts an already authorized exec once, delivers stdout and stderr to `onOutput` and returns the inspected exit code. The caller supplies `terminate` to confirm termination on abort or stream failure.
- `daemonAnswer` maps transport responses to port results. `httpTransport` is the default transport. Tests wrap or replace it, and substitute `fs` to run without Docker.

`pnpm run conformance` runs the port's conformance suite against a real engine. It needs the image from `images/build.sh`.

`pnpm run sandbox` checks the protections end to end on the same engine: a sandbox seen from inside and from the host, with a login in the environment of the process that starts it. It needs internet access, to show that the sandbox is what blocks it. The AppArmor checks need a host that enforces it and fail on a Linux CI runner without it. The file permission check needs Linux. Elsewhere both are skipped by name.

## Threat model

Only a local Unix socket is accepted. An explicit `socketPath` takes precedence over `env.DOCKER_HOST`, then local socket discovery. The connector does not consult the process environment or Docker configuration.
The daemon is not trusted to keep what it was sent. Every container is compared with its request and its image's own environment after create, before start and after start, and a sandbox network must read back without a gateway. A container that differs is removed or stopped.
Every operation on an existing object takes its full ID and first checks that it is exactly the object this connector made: the ID, the name derived from its owner and every creation label. An object that fails this check is left alone, even straight after a create. Removing a network never detaches a container that belongs to someone else.
An exec runs only in a container that this instance created and verified. After a restart, the new instance can inspect, stop and remove older containers but not run anything in them. Repeating the create and reconciling verifies one that never started.
Text from the daemon can quote a request. An error therefore carries a fixed reason and the status, and only this connector's own labels are returned. When the daemon refuses a change, the error also has its sentence, without the quoted parts and only up to the first word that could be a value: a path, a number, an ID or an assignment. A value of plain letters that the daemon doesn't quote would pass. Each output stream retains a separate overlap until scanned. The host must size that overlap to cover the longest encoded secret.

## State

An engine remembers the last verified daemon identity and version and the exec IDs it has started. A runtime also remembers the request behind each container it created. Probe networks are temporary. They carry a `factory.probe` label with the instance, and every health check removes those of its own instance that are older than five minutes. A probe is removed only by its ID, after its label and name were checked.
