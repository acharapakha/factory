---
kind: connector
name: container-docker
purpose: Creates, runs, inspects, stops and removes sandboxes and resource containers through the local Docker Engine API.
owner: core
implements_port: container-runtime
imports: [ports/container-runtime]
external: []
---

# connector-container-docker (module)

Local Docker Engine client for the container-runtime port.

## Boundary

The connector owns socket selection, daemon health probes, response mapping, exec framing and output scanning.
It imports its own port and Node built-ins. The host supplies trusted configuration and the scanner.
The runtime owns scope checks, exec creation and confirmation of container termination.

## Interface

- `dockerEngine(options).health()` checks the engine version and live bridge isolation. It reports enforced AppArmor profiles or, if the policy folder is unreadable, tests `sandbox-agy` with a trusted local `probeImageId` containing `/bin/true`.
- `execStream` starts an already authorized exec once, delivers stdout and stderr to `onOutput` and returns the inspected exit code. The caller supplies `terminate` to confirm termination on abort or stream failure.
- `daemonAnswer` maps transport responses to port results. Tests substitute `transport` and `fs` to run without Docker.

## Threat model

Only a local Unix socket is accepted. An explicit `socketPath` takes precedence over `env.DOCKER_HOST`, then local socket discovery. The connector does not consult the process environment or Docker configuration.
Diagnostics redact `sensitiveValues` and HTTP credentials. Each output stream retains a separate overlap until scanned. The host must size that overlap to cover the longest encoded secret.

## State

An engine remembers the last verified daemon identity and version and the exec IDs it has started. Probe networks and containers are temporary.
