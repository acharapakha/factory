---
kind: app
name: cli
purpose: "The factory command: a registry of verbs with safe terminal output."
imports: []
external: []
entries: ["."]
bin: [factory]
---

# cli (app)

Purpose: The factory command: a registry of verbs with safe terminal output.

## Boundary

The command-line client. It owns startup, command registration, terminal input and output and exit codes, never business rules or server state. Of the workspace it may import only the generated client, `contracts/sdk`; otherwise Node built-ins and declared packages for terminal output.

A token is never read from the command line. Text reaches the terminal only through the registry, which escapes control codes.

## Interface

- `factory [--project <id>] <command> [--json]`, `factory --help`. Exit 0 for a read or an applied change, 1 for a refusal or error, 2 for wrong usage, 3 for pending or unknown, with the command ID.
- `.`: `createRegistry()`, where each feature of the app adds its verbs, and the types a verb uses. A verb gets its input and the named project from the registry and returns its outcome; it never writes to a stream.

## State

none
