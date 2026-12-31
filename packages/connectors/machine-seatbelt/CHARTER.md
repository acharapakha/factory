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

`machineProfile` renders the rules from the specification and, for Apple tools outside reader mode, the two resolved user folders.
In both modes, commands can read the optional `skills` folder but cannot change it.
The profile rejects a `skills` folder that overlaps a writable folder.
Neither readers nor writers can use `fcntl` commands 80 and 110 to change files through read-only descriptors.
With `reader`, commands can read the workspace, home, cache and optional `reader.kept` folder.
`systemFolders` lists what every command may read of the system.
Under `/usr` that is only `bin`, `sbin`, `lib`, `libexec` and `share`, so `/usr/local` stays private unless the host grants parts of it.
The run's temporary folder (`TMPDIR`) must be separate from those folders and is the only writable tree outside `/dev`.
Reader paths supplied by the host must be outside `/dev`.
Under `/dev`, readers can read `null`, `zero`, `random`, `urandom` and the `fd` tree and write only to `null`, `tty` and the `fd` tree.
The reader profile grants no device ioctls, POSIX shared memory or semaphores, or Mach service lookups.
Readers require an empty `localPorts` list and, without `testPorts`, cannot connect, bind or listen over TCP.
`testPorts` lets a run listen on this computer and connect to every local port from 49152 to 65535, where the system puts a server that asks for port 0.
It has no other way out, but every program that listens on such a port can be reached, not only the run's own.
Seatbelt has no ranges, so each port is a rule of its own and compiling them delays each command by about three seconds.
The host keeps its own services below 49152 or behind a secret.
`checkMachine` returns a reason for unavailability or null after testing process discovery and termination.
`machineCommands` exposes a subset of the container-runtime port for one run per instance.
The first call to `exec` or `stop` binds the instance to a container ID and scope, and both operations refuse any other ID or scope.
The caller runs one command at a time and calls `endAll` to kill survivors before the next command.
After a restart, `endMarked(marker)` ends processes identified by that marker and returns true only after two consecutive searches 25 ms apart find none.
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

In both modes, commands cannot use `KERN_PROCARGS2` to read the arguments or environment of processes outside their sandbox.
Writers can change the contents of the workspace, home, cache and temporary folders but cannot unlink or rename the folders themselves to replace them with symbolic links.
Writers can read and write pnpm's fixed folders under `/private/tmp` because pnpm ignores `TMPDIR` for its locks.
These folders hold lock files and are shared with the user's own pnpm.
Writers cannot unlink entries or create symbolic links in these folders.
Writers can still change the contents and permissions of pnpm's lock files and folders, which can block the user's other pnpm installs until the contents and permissions are restored.
In both modes, commands can see that files exist through metadata.
Outside reader mode, outgoing connections go only to the named local TCP ports, so the internet is reached through a proxy on one of them.
A test server on any other port can listen but not be reached.
Rules that open all local ports and deny some were tried: Seatbelt then leaves some denied ports open.
Outside reader mode, Apple tools also share the user's temporary and cache folders with other programs.
A command that keeps forking short-lived processes can slip between two process searches, so cleanup cannot prove that the chain has ended.

## State

The connector tracks direct children and finds detached descendants by testing access to the run marker and a second file beside it.
In theory, a process ID could be reused between the check and the signal, and macOS provides no way to close that gap.
