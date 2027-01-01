---
kind: platform
name: host-program
purpose: Runs one installed agent program on the host for one turn, and leaves nothing behind.
imports: [contracts]
entries: [".", "./check"]
external: []
machines: [host_session]
---

# platform-host-program (platform)

What every connector needs that starts an installed agent program on this machine. It knows no provider.

## Boundary

- **Owns** the process group, its watcher, the life of one turn, the private folder, the environment allowlist, the cutting of output into lines, and the comparison of a program's files.
- **Does not own** a program's arguments, the meaning of its lines, how a check tries and judges its tools, or what stands in for its model. The connector supplies these.
- **May import** the contracts and Node built-ins. It can't import ports, so its errors are `HostProblem(errorClass, reason)`. A connector turns them into the port's fault with `faultsOf`.

## Interface

- `launch(command)` and `runBriefly(command, timeoutMs, stop)`: a stop reaches every process of the group. With `input: null`, `launch` keeps standard input open for `send(text)` until `send(null)` closes it. A process that left the group is reported when it keeps the output open, and isn't ended. What the program writes to standard error is only for comparison with fixed phrases: it can hold account details.
- `runBounded(command, timeoutMs, maxBytes, stop)` gives the exit code and output even on failure. A timeout, oversized answer or cancellation gives the stop reason and no output. `runBriefly` uses it and keeps only successful answers. With `killOnStop` the group is killed immediately instead of getting an interrupt first.
- `openTurn(plan)`: a handle for one turn.
  The plan gives `prepare(signal, keep)`, the form of the task and `read(reading, program)`.
  In `prepare`, work that starts a process goes through `stoppable`, which waits for its end, and a wait for somebody else through `within`, which doesn't.
  The handle reports the child ID, its launch time and whether that child has exited.
  A requested pause signals an open invocation and lets its adapter read and validate every remaining frame.
  The handle's `unsent()` is true only while no start of the program was tried.
  Its `unread()` is true once the program ran and its output was not read to the end, because of a stop or because its reader left, or a line of it was not understood.
  A plan can supply the function that launches the command, which defaults to `launch`.
- `readLines`, `parseLine`, `readNamed`, `OutputProblem`: whole UTF-8 lines within fixed sizes. A reason is a fixed code or the names of a line's types, never output.
- `readRecord(path, offset)` reads native JSONL records starting at a byte offset and passes over interrupted rows.
- `chatSession` checks a stored continuation against the program and settings and matches the returned session ID.
- `programReader(launcher, kind)`, `confirmProgram`: the program's real file, version and digest. Unchanged files are read once.
- `programEnvironment`, `privateFolder`, `createRunFolder`, `checkUrls`, `checkToken`, `fixSettings`: they refuse anything that isn't exactly what was meant. `removeFolder` removes the file with the run token first, by itself.
- `./check` supports the manual release tests. `plantFiles` and `exposures`: harmless files with a mark for each route, and which marks were seen. `openCheckServer(plan)`: two tool servers, a web address and the place of the model, which the connector plays. `runToEnd` watches one start, `liveTurn` makes one real turn and closes its session and server, `retryLive` repeats an unproven turn in a fresh folder under the original deadline, `inCheckFolder` removes what a check made, and `outcomeOf` gives the verdict: what is neither proven closed nor proven open is no pass.
- `isLeftBehind(error)`: a process or a folder stayed. No stop and no time limit may hide that.

## When the runner dies

Every start waits behind a gate until a watcher in a separate session knows the group. Only the runner holds the other end of the watcher's pipe. Once the group is empty the runner dismisses the watcher. If the pipe closes without that message, the watcher kills the group, repeating for up to five seconds to catch children being started. If the watcher goes first, the runner kills the group and reports `watcher_lost` (transient).

This doesn't cover a runner that hangs, the loss of both runner and watcher together, or a child that leaves the group. Private folders stay until the host removes them.

## State

`host_session`: only a result and exit code 0 together complete a turn. The program has five seconds to end after its result. No turn ends before its processes and its folder are gone, or it says what stayed.
