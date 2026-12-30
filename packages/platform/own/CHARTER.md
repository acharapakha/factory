---
kind: platform
name: own
purpose: Store, list, undo and read the user's own entries, with a Git history, track connector and tool approvals and run approved tools.
imports: [contracts]
external:
  - { name: yaml, verdict: direct, reason: Parse own work type files and tool manifests }
  - { name: ajv, verdict: direct, reason: Check calls against the approved tool's JSON Schema }
---

# platform-own (platform)

One place to read and change what the user of this factory keeps in the own folder, with a Git history.

## Boundary

- **Owns:** where each own entry (`instruction`, `skill`, `work-type`, `tool`, `connector`) lies below `root`, its name, path and size limits, reading instructions for a run, validating work type files, recording, listing and undoing changes in `root`'s Git repository, which connectors and tools the user accepted, loading accepted connectors and executing approved tools.
- **Does not own:** where the folder is, the check of a connector and the question to the user (the launcher), how instructions stand in the rules (`feature-session`), how work types run, how skills are loaded or how applications use a connector.
- **May import:** Node's built-in modules, contracts, YAML for work type files and tool manifests and Ajv for their input schemas.
  It runs `git` as a child process with fixed arguments, its own author identity, no hooks and no user or system configuration.

## Interface

- `readOwnText(root, { roleId, stageId })` reads `instructions/all.md`, then the file of the role (`lead`, `validator`, `researcher`), then that of the stage (`implement`, `review`, `investigate`) below `root`. Files with another name are not used. It returns their trimmed texts, separated by an empty line, or `undefined` if there are none, also without the folder.
- A file that can't be read, is larger than 64 KiB or isn't UTF-8 throws an error with one sentence that names the instruction and no path. At most one byte more than the limit is read.
- `addOwn(root, { kind, name, files, why })` writes the files of the entry (`instructions/<name>.md`, `work-types/<name>.yaml`, or one folder in `skills/`, `tools/` or `connectors/`), replaces any earlier version and makes one commit with `why` as its message, returning the commit ID or `undefined` when the content is unchanged. Its first write creates `root` closed to other users (mode `0700`) and initializes its Git repository. Names may contain only lowercase letters, digits and hyphens; instructions share the allowed names, 64 KiB limit and UTF-8 check of `readOwnText`; and a path leaving the entry, a symbolic link, a nested Git repository, more than 64 files or more than 1 MiB is refused in one sentence.
- `listOwn(root)` returns each entry with its `kind`, `name`, `digest` (SHA-256 over `<sha256> <x|-> <path>\n` in byte order of paths) and last change (`commit`, `time`, `why`), or `[]` when `root` has no entries.
- `ownSnapshot(root)` waits briefly for the own repository lock and returns the listed entries, the usable own instructions with their trimmed text, and the commit log in newest-first order, or empty lists when `root` has no entries.
- `ownSuggestionFile(own)` maps a single-file own suggestion (`instruction`, `skill` or `work-type`) to its path inside the entry and its expected digest, and `addOwn` with `singleFile: true` refuses in one sentence when an existing entry folder holds any other file.
- `undoOwn(root, commit)` reverts one commit with a new commit and returns the new commit ID, or changes nothing and throws one sentence when later changes stand in the way.
  It leaves `accepted.yaml` untouched even when absent and refuses in one sentence if the commit changed only that file.
- `acceptedOwn(root, kind)` returns the connectors whose `connector.yaml` has the line `kind: <kind>` (`work-source`, `worker-runtime` or `code-host`): `accepted`, with their names, digests and files, and `waiting`, only their names.
  It reads the stored approvals and checks the connector files without acquiring the Git lock or inspecting other kinds of own entry.
  Unreadable or invalid connector folders are returned by name in `refused`.
  With kind `tool`, it waits briefly for the own repository lock and checks digests and approvals under it, returning accepted tools as `listOwn` gives them and the names of waiting tools.
  The tool check reads only `accepted.yaml` and `tools/`.
  A connector is accepted only while its digest is the one in `accepted.yaml`, so any change of its files makes it wait again.
  A connector without a known kind is in neither list.
  Everything that runs own code with the user's logins takes it only from `accepted`.
- `findOwnConnector(root, name, copyTo?)` returns one connector as `listOwn` gives it, with its `connectorKind`, for the question to the user.
  When given a destination inside the launcher's private temporary folder, it copies the connector there and measures the digest and kind from that copy.
- `acceptOwn(root, name, digest, kind?)` stores the user's yes in `accepted.yaml`, or returns `false` and stores nothing when the files have another digest.
  Only `factory.ts own accept` calls it, after the user's yes in a terminal.
  It waits briefly for the own repository lock, then reads the stored approvals, checks the live digest and replaces `accepted.yaml` atomically under that lock.
  It makes no commit; the next call that lists or changes entries commits the file as `Changed by hand`.
- `findOwnTool(root, name)` gives the description, command and file names that match the digest shown for approval.
- `readOwnToolText(root)` gives the name, description and input schema of each currently approved tool for the run's rules.
- `runOwnTool(root, { name, input }, signal?, spawn?, git?)` checks the current approval on every call.
  The optional spawn function receives the command, private working directory and minimal environment, and supplies the process streams and lifecycle.
  The optional Git function defaults to the real Git runner and can be supplied for repository operations in tests.
  An own tool's `tool.yaml` contains its description, command as an array of program and arguments, and input JSON Schema.
  The command runs without a shell in a private copy of the approved folder, with only `PATH` and `HOME` in its environment.
  It reads validated JSON on standard input and returns standard output as text.
  More than 256 KiB across standard output and error, 60 seconds elapsed, or cancellation stops the process group.
  The caller scans arguments and results before dispatch and delivery.
- Files changed on disk by hand are committed first as `Changed by hand` before `addOwn`, `listOwn` or `undoOwn` acts (initializing `root`'s Git repository when `root` already holds files), and an overlapping call or Git lock collision leaves no uncommitted changes from the refused call and is reported as `Try again.`
- `loadOwnWorkTypes(root, packs, checkRunnable, report?)` reads named YAML files in `work-types` and checks each against the shipped roles, tools and work types.
  The app supplies the check of whether the runtime can carry the entry.
  It returns the usable entries and the refusal sentences keyed by name, and reports those sentences at startup.
  A file using a shipped name is reported without adding a refusal for that name.

- `loadOwnConnectors(root, kind, builtInIds, parse, loadedIds?)` imports the named `connector` export from `index.ts` of each accepted connector of the requested kind from a private copy of the exact bytes that matched its approved digest.
  The caller may supply IDs it already loaded to skip importing those connectors again.
  It keeps the copy available for relative imports until process exit.
  The caller checks the export's shape with `parse` and supplies the reserved built-in IDs.
  The loader returns usable entries and one sentence per waiting or refused connector, without repeating errors from imported code.
  When the connector folder itself cannot be read, it returns a single diagnostic.

## State

A private folder (mode `0700`) with a Git repository on disk at `root`.
Its file `accepted.yaml` has one line `<name>: <digest>` for each connector that the user accepted, or `tool/<name>: <digest>` for each tool.
