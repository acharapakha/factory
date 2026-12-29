---
kind: testkit
name: testkit-processes
purpose: "Test support: in-memory stand-ins for every program that a test would start."
imports: []
domains: []
external: []
entries: ["."]
---

# testkit-processes (testkit)

Replaces `node:child_process` for the test file that imports it, so no test starts a real program. It is a unit of its own because every other unit's tests may use it, and `testkit` depends on several of those.

## Boundary

- **Owns:** the stand-in for `node:child_process` and the list of programs that a test file answers for.
- **Does not own:** what a program answers. Each test file says that for its own programs.
- **May import:** nothing. Dev-only: never a runtime dependency of anything (C9).

## Interface

- `standInFor({ name: (call) => answer })` gives a program its answers. A call has the program, its arguments, folder, environment and input. An answer has the output, the exit status or a signal. A program without a stand-in is an error, so nothing real can start.
- Importing the unit is enough to replace the module. The suites that need real programs, databases or containers never import it.

## State

The stand-ins of one test file, in module memory. Each test file runs in a process of its own.
