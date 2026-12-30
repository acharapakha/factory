---
kind: app
name: viewer
purpose: Show one live run in a local read-only terminal.
imports: [contracts/sdk, connector-attach-tmux]
external: []
---

# viewer (app)

Show one live run in a local read-only terminal.

## Boundary

Binds the owner SDK to the read-only tmux connector.
The SDK follows one attempt.
The connector owns the renderer, sockets, clients and detach key.
Activity rows carry only known display names, counts and times.
Only the owner read `GetRunCommand` supplies command text and output, and only its visible variant may show text.
The viewer never requests agent text from `GetRunOutput`.
No worker input, remote attach or transferable grant.

## Interface

The CLI starts `node src/main.ts <project> <run>` from this checkout with a read/write terminal on standard input and `TERM`.
It sends the API address, login, private directory and availability of the command read once over parent IPC.
The viewer checks access to the run on open and renewal.
Losing the parent, access, renderer or attempt ends the view.

Each activity snapshot refreshes the command for that turn when the server offers the read.
A missing or failed read replaces command text with a notice and leaves activity running.

## State

An ephemeral private directory and the connector's bounded display. No saved login or activity.
