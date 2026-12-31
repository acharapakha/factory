---
kind: connector
name: tickets-folder
purpose: Reads tickets from a folder of Markdown files.
owner: core
implements_port: work-source
imports: [ports/work-source]
external:
  - { name: marked, verdict: direct, reason: "CommonMark lexer that finds a ticket's first heading" }
  - { name: yaml, verdict: direct, reason: "YAML parser for the head of a ticket file" }
---

# connector-tickets-folder (connector)

Reads a project's tickets from a folder, for a user without a tracker. The user or their agent changes the files. The connector only reads them, anew on each call.

## Boundary

- **Owns:** the format of a ticket file, the check that nothing outside the folder is read, and the port's read shapes.
- **Does not own:** writing tickets or their state, comments, or which folder a project has.
- **May import:** `ports/work-source`, `marked`, `yaml` and Node's built-in modules.

## Interface

- `ticketsFolderWorkSource({ folder, name, report })` gives the part of `WorkSource` and `QueueReader` that reading tickets needs: `instanceId`, `health`, `listQueue`, `getIssue` and `getIssueFacts`.
  - `folder` is an absolute path without `..`.
    `name` has at most 16 letters and digits and begins with a letter.
    The connection is `folder:<name>` and its only team is `<name>`.
  - `report` gets one sentence for each file that `listQueue` can't read as a ticket, and one if the folder has more ready tickets than a queue holds. The queue and its backlog count then say that they are not complete. They say so too when a ticket file was added, removed or written while they were read.
  - Requested observations use the same file scan, including files in backlog or done.
- Each file whose name is a number is a ticket: `12.md` is `<NAME>-12`, with `<name>` in capitals.
  The number has at most nine digits and no zero in front.
  Every other `*.md` file is reported; hidden files and other files are ignored.
  Subfolders are not read.
- The first heading is the title and the rest is the description.
- A file may start with a head between two `---` lines, with these fields only:
  - `state`: `backlog`, `ready` (default) or `done`.
  - `priority`: `urgent`, `high`, `medium` or `low`.
  - `blocked_by`: a ticket number or a list of them. A number without a readable file is an `unknown` dependency.
- A ticket's revision is the digest of its file. Its age is that of the file.
- Its relations are only those of `blocked_by`. Nobody is named as its author.
- Its link is `https://folder.invalid/<name>/12.md`. The port wants a web address, and this one leads nowhere.

## Limit

Symbolic links and files with a second name (hard links) are refused, also when they stay inside the folder. A file over 64 KiB is refused, and so is one with more than 100 tickets in `blocked_by`. A queue holds at most 500 ready tickets. With more it says that it is not complete.

A `folder` that is itself a symbolic link is refused. Links above it are followed. A process that can change these folders can swap one between two steps of a call: Node has no calls that work relative to an open folder, so the connector does not claim to stop it.

## State

none (the user's files)
