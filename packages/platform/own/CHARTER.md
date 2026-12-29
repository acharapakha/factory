---
kind: platform
name: own
purpose: Read the user's own instructions that are added to the rules of a run.
imports: []
---

# platform-own (platform)

One way to read what the user of this factory wrote for its agents.

## Boundary

- **Owns:** which files of the user's own folder count for a run, and reading them.
- **Does not own:** where the folder is (the launcher), or how the text stands in the rules (`feature-session`).
- **May import:** nothing. It only reads files.

## Interface

- `readOwnText(root, { roleId, stageId })` reads `instructions/all.md`, then the file of the role (`lead`, `validator`, `researcher`), then that of the stage (`implement`, `review`, `investigate`) below `root`. Files with another name are not used. It returns their trimmed texts, separated by an empty line, or `undefined` if there are none, also without the folder.
- A file that can't be read, is larger than 64 KiB or isn't UTF-8 throws an error with one sentence that names the instruction and no path. At most one byte more than the limit is read.

## State

none
