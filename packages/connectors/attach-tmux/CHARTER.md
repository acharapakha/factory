---
kind: connector
name: attach-tmux
purpose: Shows a run's activity and latest command in an isolated, read-only tmux viewer.
owner: core
implements_port: attach-view
imports: [ports/attach-view]
external:
  - { name: "@xterm/headless", verdict: direct, dev: true, reason: "read the real terminal screen in viewer tests" }
---

# connector-attach-tmux (module)

Shows a run's activity and latest command on a private tmux server.
The only pane runs the fixed renderer directly.
No worker terminal is involved.

## Boundary

- **Owns** the viewer process, its private directory and sockets, client lifecycle and bounded display.
- **Does not own** grant decisions, audit, filtering provider output, steering or remote transport.
  The host supplies approved display identifiers, the checked command snapshot or a notice, and a grant check.
- **May import** its own port and Node built-ins.

## Interface

- `tmuxAttachView({ root, authority })` implements `AttachView`. The process runs as the viewer user. Supply an existing, canonical 0700 root owned by that user with room for a Unix socket path.
  A relative path throws.
  Tests can supply the optional `spawnServer` and `runCommand` to replace the foreground tmux process and session commands.
- `health()` checks root permissions and tmux availability. `start(target)` creates an isolated server with no user config and waits for the renderer. The host supplies plain, cloneable targets and grants.
- `append` queues activity metadata without waiting on the terminal.
  Display identifiers are ASCII letters and digits followed by letters, digits or `_.:-`, up to 96 characters total.
  Counts and times are nonnegative safe integers.
  A row may have up to 16 counters.
- A command update to `append` replaces a single block independently of the activity queue.
  Only visible command and output text can enter the feed, with a fixed prefix on every line and characters outside printable ASCII written as escapes.
  The connector supplies the status and notices itself.
- `pane()` consumes the connector’s private display feed and lays out activity and the latest command at the current terminal size.
  It shows the last lines that fit and marks omitted output.
- `open` requires a live grant and a read/write terminal of type xterm, screen or tmux, optionally with `-256color`. The caller retains the descriptor. The client has two seconds to attach. Grant checks repeat every half second from the start of the client, once more before `open` succeeds, and time out after one second. A failed check ends the viewer.
- `close` ends one viewer. `stop` ends all viewers and closes the renderer feed. Loss of the renderer requires a new view.

## State

One private directory per view, a 0600 tmux socket and a single connection for display rows. tmux adds owner execute permission on attach. The connector restores 0600 before returning the viewer. The directory and socket identities are checked on open and renewal. The viewer user and superuser are trusted, as either can already access the socket. Handles and the row buffer are process-local.
