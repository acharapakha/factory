---
id: ADR-0039
feature: container-runtime
version: 1
status: proposed
date: 2026-12-23
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0004, ADR-0008, ADR-0015]
knowledge_links: []
---

# ADR-0039: Containers through the local Docker Engine API, checked on a real engine in CI

## Context

Agents run on the host with their own tools off, and act only in a container, through workspace tools (ADR-0008 v2). No login enters the container. So the container is the boundary around everything an agent runs, and what the engine really applied matters more than what it was asked for.

Two of its protections exist only on Linux: AppArmor, and file permissions between the runner's user and the sandbox's. A developer's Mac skips both checks. Until now no CI job ran the suite that holds them.

## Decision

- **The Engine API over a local Unix socket, with Node built-ins.** No Docker client library and no `docker` command. Engine 28.0.0 (API 1.48) is the oldest that can make a bridge without a gateway.
- **Separate calls for a sandbox and a resource container.** The connector derives the mounts, limits and profile of a sandbox itself, so no caller can leave one out.
- **Nothing the engine says is taken on trust.** Every container is compared with its request after create, before start and after start. One that differs is removed after its create, refused before its start and stopped after it. A refused one stays until the caller removes it.
- **A cancelled command in a sandbox ends the sandbox.** The engine can't end a single command, and closing its stream leaves it running. A resource container serves more than one command, so its caller chooses: stop the container too, or only learn that the command may still run.
- **On Linux, a named access rule for the sandbox's user** on folders that only the runner owns. No root is needed, and no other user of the host can read them.
- **A CI job of its own, `container-runtime`,** builds the image and runs both suites on the runner's own engine. It runs when the image, the connector, its port or their toolchain change, and `ci-ok` waits for it. A runner without AppArmor fails, so the coverage can't vanish unnoticed. Unit tests of the connector need no Docker and stay with their package.

## Alternatives considered

- **The `docker` command.** Rejected: it can only drop all masks under `/proc` and `/sys` together, and it reads the user's own Docker configuration.
- **A client library.** Rejected: more dependencies, for a dozen requests.
- **A remote engine over TCP.** Rejected: mounts are resolved on the engine's host, so the runner couldn't check them.
- **World-readable folders, or the runner's user in the sandbox.** Rejected: the first shows a run's files to every user of the host, the second gives an escaped process the runner's rights.
- **These suites as more steps of the `images` job.** Rejected: that job is already the longest one, and a change to the proxy or the workspace tools would run them for nothing.

## Consequences

- The job took about 3 minutes in its first run, with four images: 81 seconds for the images, 54 for the conformance suite and 33 for the protections. A change to the connector or the image builds the image twice, once in each job. That is the price of running them side by side.
- The port has no way to put a login into a container, and `sandbox-base` is the only image (ADR-0015 v3). So the suites cover one image, and the profile that AppArmor enforces is the daemon's own, `docker-default`.

## Seam or foundational

Seam: `container-runtime` is a port, and another connector must pass the same conformance suite. That an agent acts only in a container is foundational and belongs to ADR-0008.

## How it's enforced and tested

- `pnpm run conformance` in `packages/connectors` runs the port's suite on a real engine.
- `pnpm run sandbox` looks at a sandbox from inside and from the host: no packet leaves, AppArmor confines it, no login of the runner's process is in it, the engine's settings are read back, two runs share nothing, and only the runner and the sandbox can use a home.
- Unit tests replace the transport and need no Docker.
