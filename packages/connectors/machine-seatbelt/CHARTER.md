---
kind: connector
name: machine-seatbelt
purpose: Runs commands on macOS under a Seatbelt profile and ends processes left by the run.
owner: core
implements_port: container-runtime
imports: [ports/container-runtime]
external: []
---

# connector-machine-seatbelt (module)

Runs an agent's commands directly on a Mac so they can use the installed toolchains.

## Boundary

The host supplies absolute real paths, an existing marker file unique to this run in a private folder outside the grants, and the local ports a command may connect to.
It keeps the marker and its folder in place until cleanup succeeds.
The connector imports the container-runtime port and Node built-ins.

## Interface

`machineProfile` renders the rules from the specification and, for Apple tools, the two resolved user folders.
`checkMachine` returns a reason for unavailability or null after testing process discovery and termination.
`machineCommands` implements only exec and stop for one run, regardless of the supplied container identifiers.
The caller runs one command at a time and calls `endAll` to kill survivors before the next command.
Cancellation kills the run's processes immediately and stop also permanently closes the run.
A command that needs an output scanner is refused.

## Threat model

Commands can read the arguments and environment variables of other processes owned by the same user because Seatbelt does not gate that access.
They can see that files exist through metadata.
Outgoing connections go only to the named local TCP ports, so the internet is reached through a proxy on one of them.
A test server on any other port can listen but not be reached.
Rules that open all local ports and deny some were tried: Seatbelt then leaves some denied ports open.
Apple tools also share the user's temporary and cache folders with other programs.

## State

The connector tracks direct children and finds detached descendants by testing access to the run marker and a second file beside it.
