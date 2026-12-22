---
kind: connector
name: artifacts-fs
purpose: Stores content-addressed project artifacts on the local file system.
owner: core
implements_port: artifact-store
imports: [ports/artifact-store]
external: []
---

# connector-artifacts-fs (connector)

Stores content-addressed project artifacts under `<root>/projects/<uuid>/artifacts/sha256/<hex>` with strict containment, private staging, and digest verification on both write and read.

## Boundary

- **Owns:** the local directory layout, permission and containment checks, private staging, atomic publish, and digest verification on write and read.
- **Does not own:** artifact retention or deletion, metadata tables, or sandbox mount orchestration.
- **May import:** `ports/artifact-store` and Node's built-in modules.

## Interface

- `fsArtifactStore({ root, forbiddenRoots?, fs? }): ArtifactStore`.
  - `root` must be an absolute, canonical path (no links) to an existing `0700` directory owned by the effective service user, outside any `forbiddenRoots` (such as sandbox-writable paths) and with safe ancestor permissions. A relative `root` throws.
  - `forbiddenRoots` lists absolute directory roots that may never contain or equal `root` (such as sandbox-writable folders).
  - `fs` is a test seam (`ArtifactFileSystem`, default `nodeArtifactFileSystem`) for fault and swap injection.
- `put(projectId, bytes, expectedDigest?)` writes privately to a `0600` exclusive non-followed temporary file in the project's `sha256` folder, verifies the written bytes' SHA-256 digest and `nlink === 1`, re-verifies every parent folder's device/inode/mode/owner, publishes atomically via `rename`, and syncs the parent directory.
- `get(projectId, digest)` opens without following links, verifies regular file, mode `0600`, `nlink === 1`, descriptor identity against `lstat`, unchanged parent chain, and SHA-256 digest before returning bytes.
- `has(projectId, digest)` verifies the full parent chain and target file safety without following links.
- Refuses traversal, absolute segments, sibling-prefix paths, symlinks, hard links, mid-call parent swaps, tampered bytes, and non-POSIX platforms.

## State

none (artifacts live on the file system)
