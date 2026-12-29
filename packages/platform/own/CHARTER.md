---
kind: platform
name: own
purpose: Store, list, undo and read the user's own entries, with a Git history, and know which connectors the user accepted.
imports: [contracts]
external:
  - { name: yaml, verdict: direct, reason: Parse own work type files }
---

# platform-own (platform)

One place to read and change what the user of this factory keeps in the own folder, with a Git history.

## Boundary

- **Owns:** where each own entry (`instruction`, `skill`, `work-type`, `tool`, `connector`) lies below `root`, its name, path and size limits, reading instructions for a run, validating work type files, recording, listing and undoing changes in `root`'s Git repository, and which connectors the user accepted.
- **Does not own:** where the folder is, the check of a connector and the question to the user (the launcher), how instructions stand in the rules (`feature-session`), or how work types run or how skills, tools and connectors are loaded by their units.
- **May import:** Node's built-in modules, contracts and YAML.
  It runs `git` as a child process with fixed arguments, its own author identity, no hooks and no user or system configuration.

## Interface

- `readOwnText(root, { roleId, stageId })` reads `instructions/all.md`, then the file of the role (`lead`, `validator`, `researcher`), then that of the stage (`implement`, `review`, `investigate`) below `root`. Files with another name are not used. It returns their trimmed texts, separated by an empty line, or `undefined` if there are none, also without the folder.
- A file that can't be read, is larger than 64 KiB or isn't UTF-8 throws an error with one sentence that names the instruction and no path. At most one byte more than the limit is read.
- `addOwn(root, { kind, name, files, why })` writes the files of the entry (`instructions/<name>.md`, `work-types/<name>.yaml`, or one folder in `skills/`, `tools/` or `connectors/`), replaces any earlier version and makes one commit with `why` as its message, returning the commit ID or `undefined` when the content is unchanged. Its first write creates `root` closed to other users (mode `0700`) and initializes its Git repository. Names may contain only lowercase letters, digits and hyphens; instructions share the allowed names, 64 KiB limit and UTF-8 check of `readOwnText`; and a path leaving the entry, a symbolic link, a nested Git repository, more than 64 files or more than 1 MiB is refused in one sentence.
- `listOwn(root)` returns each entry with its `kind`, `name`, `digest` (SHA-256 over `<sha256> <x|-> <path>\n` in byte order of paths) and last change (`commit`, `time`, `why`), or `[]` when `root` has no entries.
- `undoOwn(root, commit)` reverts one commit with a new commit and returns the new commit ID, or changes nothing and throws one sentence when later changes stand in the way.
  It leaves `accepted.yaml` untouched even when absent and refuses in one sentence if the commit changed only that file.
- `acceptedOwn(root, kind)` returns the connectors whose `connector.yaml` has the line `kind: <kind>` (`work-source` or `worker-runtime`): `accepted`, as `listOwn` gives them, and `waiting`, only their names.
  It reads the files' digests, connector kinds and stored approvals under the own repository lock.
  A connector is accepted only while its digest is the one in `accepted.yaml`, so any change of its files makes it wait again.
  A connector without a known kind is in neither list.
  Everything that runs own code with the user's logins takes it only from `accepted`.
- `findOwnConnector(root, name, copyTo?)` returns one connector as `listOwn` gives it, with its `connectorKind`, for the question to the user.
  When given a destination inside the launcher's private temporary folder, it copies the connector there and measures the digest and kind from that copy.
- `acceptOwn(root, name, digest)` stores the user's yes in `accepted.yaml`, or returns `false` and stores nothing when the files have another digest.
  Only `factory.ts own accept` calls it, after the user's yes in a terminal.
  It waits briefly for the own repository lock, then reads the stored approvals, checks the live digest and replaces `accepted.yaml` atomically under that lock.
  It makes no commit; the next call that lists or changes entries commits the file as `Changed by hand`.
- Files changed on disk by hand are committed first as `Changed by hand` before `addOwn`, `listOwn` or `undoOwn` acts (initializing `root`'s Git repository when `root` already holds files), and an overlapping call or Git lock collision leaves no uncommitted changes from the refused call and is reported as `Try again.`
- `loadOwnWorkTypes(root, packs, checkRunnable, report?)` reads named YAML files in `work-types` and checks each against the shipped roles, tools and work types.
  The app supplies the check of whether the runtime can carry the entry.
  It returns the usable entries and the refusal sentences keyed by name, and reports those sentences at startup.
  A file using a shipped name is reported without adding a refusal for that name.

## State

A private folder (mode `0700`) with a Git repository on disk at `root`.
Its file `accepted.yaml` has one line `<name>: <digest>` for each connector that the user accepted.
