---
kind: connector
name: workspace-clone
purpose: Prepares the private folders of a run on the host, with an isolated Git clone of its repository.
owner: core
implements_port: workspace
imports: [ports/workspace]
external: []
---

# connector-workspace-clone (module)

Gives every run its own copy of the repository, an empty home and an empty skills folder, and removes them after the run.

## Boundary

- **Owns:** the folders `workspace`, `home` and `skills` under `<dataRoot>/projects/<projectId>/runs/<runId>`, the one Git run on the host that fills the first, and the search in what a run would copy.
- **Does not own:** the container and its mounts (container-docker), how the source repository got onto the host, what goes into the skills folder, pushes (the session feature), or other data of the run, such as its journal.
- **May import:** its own port and Node's built-in modules.
  It runs the host's `git`, `setfacl` on Linux, and `mdls` and `open` on macOS.

## Interface

- `workspaceClone({ dataRoot }, execute?)` returns the port's `Workspace`.
  `dataRoot` is the folder the container connector mounts from.
  The optional command runner handles Git and the Linux ACL setup.
- `cloneAtRevision` fills an existing empty private folder from an authorized local Git repository at an exact revision, using the same isolated checkout as a run.
- `matchesCheckout` checks the commit ID and optionally the original blob bytes before the sandbox starts. Checkout attributes can change file contents. `changedPackageFiles` compares the base and head in the fresh clone before mounting it. It lists both sides of renames under the nearest base package manifest, excluding the sealed file. Git accepts cancellation during preparation and both checks.
- `showsText(repository, branch, values)` checks the branch’s files and commit history for each private address, ignoring ASCII case. Git receives the search terms on stdin.
- `workspaceEditor(dataRoot)` checks the same workspace path and opens it on macOS at the owner's request.
  It looks in the system and user Applications folders for Visual Studio Code (`code` or `vscode`) and Cursor.
  Without a choice it uses the most recently used known editor, the first installed one when dates are unavailable, or Finder when none is installed.
- `remove` also deletes the run's own folder once nothing else is in it.

## Threat model

- The repository is untrusted. Git runs with no hooks, no login helper, no system or user configuration, and only the local transport. It checks every object it receives. No filter runs, so a repository that needs one for large files is refused. So is one whose files this host can't hold as committed.
- The objects are packed anew, so the copy shares no file with its source or with another run. It keeps no remote and doesn't name its source.
- After the container has started, the agent controls these folders.
  The connector never follows links inside them or runs Git there.
  For an explicit open it checks that the workspace itself is a real directory at its canonical location and passes only that directory to the chosen application.
  The editor runs with the owner's permissions and can change the agent's files or run untrusted code.
  Keep it in restricted mode.
- On Linux the agent's private folders are closed to the host. `remove` then answers `not_emptied`, until they are emptied as the sandbox user.

## State

The folders of each run. Nothing in memory.
