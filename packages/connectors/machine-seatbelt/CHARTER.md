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
Commands can read the optional `skills` folder but not change it, and one that overlaps a writable folder is refused.
`checkMachine` returns a reason for unavailability or null after testing process discovery and termination.
`machineCommands` exposes a subset of the container-runtime port for one run per instance.
The first call to `exec` or `stop` binds the instance to a container ID and scope, and both operations refuse any other ID or scope.
The caller runs one command at a time and calls `endAll` to kill survivors before the next command.
`cancel`, abort and `stop` permanently close the run and request immediate termination without a grace period.
`wait` waits for the child to exit and both output streams to end, and reports a failed input source as `exec_failed`.
A command that needs an output scanner is refused.

`usage` runs on the host and reads the processes found by the same marker check as cleanup.
It sums user and system CPU time including reaped children and converts Mach time to hundredths of a second.
The `writes` counter includes both logical and physical writes so buffered writes count as activity before they reach disk.
macOS omits reaped children's disk writes from the parent's usage, so reaping a child counts as activity even if it wrote nothing.
On macOS a loop of short commands therefore runs until its time limit without being cut off as idle.
It skips processes that disappear before the read and returns `undefined` if none remain or the measurement fails.

## Threat model

Commands can read the arguments and environment variables of other processes owned by the same user because Seatbelt does not gate that access.
They can see that files exist through metadata.
Outgoing connections go only to the named local TCP ports, so the internet is reached through a proxy on one of them.
A test server on any other port can listen but not be reached.
Rules that open all local ports and deny some were tried: Seatbelt then leaves some denied ports open.
Apple tools also share the user's temporary and cache folders with other programs.

## State

The connector tracks direct children and finds detached descendants by testing access to the run marker and a second file beside it.
In theory, a process ID could be reused between the check and the signal, and macOS provides no way to close that gap.
